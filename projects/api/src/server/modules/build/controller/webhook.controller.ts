import {Body, Controller, Headers, Logger, Post, UnauthorizedException} from '@nestjs/common';
import {isValidWebhookToken, resolveWebhookTokenMode} from "../../../common/helpers/webhook-token.helper";
import {ContainerService} from '../../container/container.service';
import {BuildService} from '../build.service';
import {ContainerStatus} from "../../container/enums/container-status.enum";
import {ProjectService} from "../../project/project.service";
import {WebPushService} from "../../web-push/web-push.service";
import {DeploymentType} from "../../container/enums/deployment-type.enum";
import {TagMatchType} from "../../container/enums/tag-match-type.enum";

/** Text from a webhook for the log: on one line, and short enough that Docker does not split the line (16 KB). */
const quoted = (text: unknown) => JSON.stringify(text ?? '').slice(0, 2000);

@Controller('webhook')
export class WebhookController {
  constructor(
    protected buildService: BuildService,
    private containerService: ContainerService,
    private projectService: ProjectService,
    private webPushService: WebPushService,
  ) {}

  private readonly logger = new Logger(WebhookController.name);

  @Post()
  async triggerBuild(@Body() input: any, @Headers('x-gitlab-token') token?: string) {
    // check if release or push webhook
    const release = input?.object_kind === 'release';
    const push = input?.object_kind === 'push';

    // check if not push or release
    if (!push && !release) {
      return true;
    }

    // check if release is not create action
    if (release && input?.action !== 'create') {
      return true;
    }

    const source = push ? input.ref.split('/')[2] : input.tag;
    const id = input?.project?.id ?? input?.repository?.full_name;
    const found = await this.containerService.getContainerForWebhook(id, source);

    // check if no containers found
    if (!found?.length) {
      return true;
    }

    // DEV-4068: before anything else touches a container (the tag refresh below writes to the
    // database), keep only the containers whose source secret came with the request.
    const containers = this.filterByWebhookToken(found, token, { id, source });
    if (!containers.length) {
      throw new UnauthorizedException('Invalid webhook token');
    }

    const containersToProcess = [];

    // loop through containers and filter which ones should be processed
    for (const container of containers) {
      // check if container is auto deploy
      if (!container.autoDeploy) {
        continue;
      }

      // Refresh container tag if deployment type is TAG and tag match type is PATTERN
      if (container.deploymentType === DeploymentType.TAG && container.tagMatchType === TagMatchType.PATTERN) {
        await this.containerService.update(container.id, {
          tag: input.tag,
        }, {force: true});
        container.tag = input.tag;
      }

      // check if container is draft, stopped or stopped by system and skip
      if (container.status === ContainerStatus.STOPPED ||
        container.status === ContainerStatus.DRAFT ||
        container.status === ContainerStatus.STOPPED_BY_SYSTEM) {
        continue;
      }

      // Check for skip CI per container
      if (this.shouldSkipCIForContainer(input, push, release, container)) {
        console.debug('Skipping CI for container', container.id);
        continue;
      }

      // only push webhook includes commits - check for file changes
      if (push) {
        // check if push has more or equal 20 commits if not check is commit includes changed files contain container.baseDir
        if (input.commits.length < 20 &&
          container.baseDir &&
          container.baseDir !== '.' &&
          !input.commits.some(commit =>
            commit.modified.some(file => file.includes(container.baseDir.replace('./', ''))) ||
            commit.added.some(file => file.includes(container.baseDir.replace('./', ''))) ||
            commit.removed.some(file => file.includes(container.baseDir.replace('./', ''))))) {
          console.debug('No changes in container baseDir', container.id);
          continue;
        }
      }

      containersToProcess.push(container);
    }

    // check if no containers to process
    if (!containersToProcess.length) {
      return true;
    }

    // notify project subscribers only if we have containers to process
    const project = await this.projectService.getProjectByContainer(containersToProcess[0]);
    const capitalizedProjectName = project.name.charAt(0).toUpperCase() + project.name.slice(1);
    await this.webPushService.notifyProjectSubs(project.id, {
      title: 'Build',
      body: `${capitalizedProjectName} build started...`,
      image: 'https://lennetech.app/notification.png'
    });

    // create builds for filtered containers
    for (const container of containersToProcess) {
      await this.buildService.create({
        container: container.id,
      });
    }

    return true;
  }

  /**
   * Containers of this request that may be built, by NSC__WEBHOOK_TOKEN_MODE (webhook-token.helper).
   * `off` keeps all, `report` keeps all and logs the ones without the secret of their source,
   * `enforce` drops those. Logs name the repository, the ref and the container, never a token.
   */
  private filterByWebhookToken<T extends { id?: string; source?: unknown }>(
    containers: T[],
    token: string | undefined,
    request: { id: unknown; source: unknown },
  ): T[] {
    const mode = resolveWebhookTokenMode(process.env.NSC__WEBHOOK_TOKEN_MODE);
    if (mode === 'off') {
      return containers;
    }

    const accepted: T[] = [];
    for (const container of containers) {
      const secret = (container.source as { webhookSecret?: string } | undefined)?.webhookSecret;
      if (isValidWebhookToken(secret, token)) {
        accepted.push(container);
        continue;
      }

      const reason = !token ? 'no X-Gitlab-Token' : 'a wrong X-Gitlab-Token';
      if (mode === 'report') {
        this.logger.warn(`Webhook for repository ${quoted(request.id)} (${quoted(request.source)}) came with ${reason} for container ${container.id}; accepted (report mode)`);
        accepted.push(container);
      } else {
        this.logger.warn(`Webhook for repository ${quoted(request.id)} (${quoted(request.source)}) came with ${reason} for container ${container.id}; refused`);
      }
    }
    return accepted;
  }

  /**
   * Check if CI should be skipped for a specific container
   * Uses container-specific skip patterns for flexible CI control
   */
  private shouldSkipCIForContainer(input: any, push: boolean, tag: boolean, container: any): boolean {
    // Get skip patterns for this specific container
    const skipPatterns = container.skipCiPatterns?.length
      ? container.skipCiPatterns
      : ['[skip ci]', '[ci skip]', '[no ci]', '[skip build]'];

    if (push && input.commits) {
      // Check commit messages for skip patterns
      const skipCommit = input.commits.find((commit: any) =>
        skipPatterns.some(pattern => commit.message.includes(pattern))
      );
      if (skipCommit) {
        console.debug('Skipping CI for container due to commit message:', container.id, quoted(skipCommit.message));
        return true;
      }
    }

    if (tag) {
      // Check tag name for skip patterns
      if (input.tag && skipPatterns.some(pattern => input.tag.includes(pattern))) {
        console.debug('Skipping CI for container due to tag name:', container.id, quoted(input.tag));
        return true;
      }

      // Check tag description/message for skip patterns
      const tagDescription = input?.description ||
                            input?.commit?.message ||
                            input?.commit?.title || '';

      if (tagDescription && skipPatterns.some(pattern => tagDescription.includes(pattern))) {
        console.debug('Skipping CI for container due to tag description:', container.id, quoted(tagDescription));
        return true;
      }
    }

    return false;
  }
}
