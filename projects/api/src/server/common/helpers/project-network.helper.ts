import { ContainerKind } from '../../modules/container/enums/container-kind.enum';
import { ContainerStatus } from '../../modules/container/enums/container-status.enum';
import { ContainerType } from '../../modules/container/enums/container-type.enum';

/** Network that all projects of an instance share. */
const SHARED_NETWORK = 'deploy-party';

/** Network of one project: its containers reach each other there, containers of other projects do not. */
export function projectNetworkName(projectId: string): string {
  return `dp-project-${projectId}`;
}

/** True for a container that was never deployed. Older containers may lack lastDeployedAt although they run. */
export function isFirstDeploy(container: { lastDeployedAt?: Date; status?: string }): boolean {
  return !container.lastDeployedAt && container.status === ContainerStatus.DRAFT;
}

/** A new database joins only the network of its project. Databases that ran before stay where their applications look. */
export function startsIsolated(container: { kind?: string; lastDeployedAt?: Date; status?: string; type?: string }): boolean {
  return container.kind === ContainerKind.DATABASE && container.type !== ContainerType.CUSTOM && isFirstDeploy(container);
}

/**
 * Adds the network of the project to a compose file rendered from a template: next to the shared network, or instead of
 * it for an isolated container. Works on the lines of our templates and changes nothing else, so the files of existing
 * containers stay comparable. Never use it for the compose file of a user.
 */
export function withProjectNetwork(compose: string, network: string, isolated = false): string {
  const definition = new RegExp(`^([ \\t]*)${SHARED_NETWORK}:\\n([ \\t]*)external: true$`, 'm');
  const connection = new RegExp(`^([ \\t]*)- ${SHARED_NETWORK}$`, 'gm');
  if (!definition.test(compose) || new RegExp(`^[ \\t]*- ${network}$`, 'm').test(compose)) {
    return compose;
  }
  return compose
    .replace(definition, (shared, key, option) => {
      const own = `${key}${network}:\n${option}external: true`;
      return isolated ? own : `${shared}\n${own}`;
    })
    .replace(connection, (shared, indent) => (isolated ? `${indent}- ${network}` : `${shared}\n${indent}- ${network}`));
}

/** The compose file as it was before withProjectNetwork added a network next to the shared one. */
export function withoutProjectNetwork(compose: string): string {
  return compose
    .replace(/^[ \t]*dp-project-[0-9a-f]+:\n[ \t]*external: true\n?/gm, '')
    .replace(/^[ \t]*- dp-project-[0-9a-f]+\n?/gm, '');
}
