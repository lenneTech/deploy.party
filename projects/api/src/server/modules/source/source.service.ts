import {CrudService, FilterArgs, filterMerge, getStringIds, ServiceOptions} from '@lenne.tech/nest-server';
import {BadRequestException, Inject, Injectable} from '@nestjs/common';
import {InjectModel} from '@nestjs/mongoose';
import {PubSub} from 'graphql-subscriptions';
import {FilterQuery, Model, QueryOptions} from 'mongoose';
import {Source, SourceDocument} from "./source.model";
import {SourceType} from "./enums/source-type.enum";
import {SourceInput} from "./inputs/source.input";
import {SourceCreateInput} from "./inputs/source-create.input";
import {generateWebhookSecret} from "../../common/helpers/webhook-token.helper";
import {generateSshKeyPair, normalizeKnownHosts} from "./ssh-key.helper";

/**
 * Source service
 */
@Injectable()
export class SourceService extends CrudService<Source> {
  // ===================================================================================================================
  // Properties
  // ===================================================================================================================

  // ===================================================================================================================
  // Injections
  // ===================================================================================================================

  /**
   * Constructor for injecting services
   */
  constructor(
    @InjectModel('Source') protected readonly sourceModel: Model<SourceDocument>,
    @Inject('PUB_SUB') protected readonly pubSub: PubSub
  ) {
    super({ mainDbModel: sourceModel, mainModelConstructor: Source });
  }

  // ===================================================================================================================
  // Methods
  // ===================================================================================================================

  override async create(input: SourceCreateInput, serviceOptions?: ServiceOptions): Promise<Source> {
    if (!input.type) {
      // Set type
      input.type = input.url?.includes('gitlab') ? SourceType.GITLAB : SourceType.GITHUB;
    }
    input.sshKnownHosts = this.checkKnownHosts(input.sshKnownHosts);

    // Create source
    const source = await super.create(input, serviceOptions);

    // DEV-4068: every source gets its own webhook secret. Written directly, because it is not part of
    // the create input: a client never chooses it.
    const webhookSecret = generateWebhookSecret();
    await this.mainDbModel.updateOne({ _id: source.id }, { $set: { webhookSecret } }).exec();
    source.webhookSecret = webhookSecret;

    if (source.type === SourceType.SSH) {
      source.sshPublicKey = await this.createSshKey(source);
    }
    return source;
  }

  override async update(id: string, input: SourceInput, serviceOptions?: ServiceOptions): Promise<Source> {
    input.sshKnownHosts = this.checkKnownHosts(input.sshKnownHosts);

    // Update source
    const source = await super.update(id, input, serviceOptions);

    // A source switched to SSH needs a key before its first clone.
    if (source.type === SourceType.SSH && !source.sshPublicKey) {
      source.sshPublicKey = await this.createSshKey(source);
    }
    return source;
  }

  /** Normalized known_hosts text; an invalid line is the client's mistake and is reported as such. */
  protected checkKnownHosts(text: string | null | undefined): string | null | undefined {
    try {
      return normalizeKnownHosts(text);
    } catch (e) {
      throw new BadRequestException(e.message);
    }
  }

  /**
   * Key and host keys for cloning an SSH source. Only the build reads the private key; every other
   * query leaves it out (`select: false` on the model).
   */
  async getSshCredentials(id: string): Promise<{ knownHosts: string | null; privateKey: string | null }> {
    const source = await this.mainDbModel.findById(id).select('+sshPrivateKey sshKnownHosts').lean().exec();
    return { knownHosts: source?.sshKnownHosts || null, privateKey: source?.sshPrivateKey || null };
  }

  /**
   * Creates the key pair of an SSH source and stores it. Written directly, because neither half is part
   * of an input: a client never chooses the key. Returns the public key.
   */
  protected async createSshKey(source: Source): Promise<string> {
    const { privateKey, publicKey } = await generateSshKeyPair(`deploy.party ${source.name ?? ''}`);
    await this.mainDbModel.updateOne({ _id: source.id }, { $set: { sshPrivateKey: privateKey, sshPublicKey: publicKey } }).exec();
    return publicKey;
  }

  override async find(
    filter?: FilterArgs | { filterQuery?: FilterQuery<any>; queryOptions?: QueryOptions; samples?: number },
    serviceOptions?: ServiceOptions
  ): Promise<Source[]> {
    const mergedFilter = filterMerge(filter, { team: getStringIds(serviceOptions?.currentUser?.team) });
    return await super.find(mergedFilter, serviceOptions);
  }

  override async get(id: string, serviceOptions?: ServiceOptions): Promise<Source> {
    const source =  await super.get(id, serviceOptions);

    if (getStringIds(source.team) !== getStringIds(serviceOptions.currentUser?.team)) {
      throw new Error('Source not found');
    }

    return source;
  }
}
