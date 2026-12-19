import {ConfigService, CrudService, ServiceOptions} from '@lenne.tech/nest-server';
import {BadRequestException, Inject, Injectable} from '@nestjs/common';
import {InjectModel} from '@nestjs/mongoose';
import {PubSub} from 'graphql-subscriptions';
import {Model} from 'mongoose';
import {ApiKeyCreateInput} from './inputs/api-key-create.input';
import {ApiKey, ApiKeyDocument} from './api-key.model';
import {ApiKeyScope} from './enums/api-key-scope.enum';
import * as crypto from 'crypto';
import {
  hashApiKey,
  isApiKeyCandidate,
  isApiKeyExpired,
  SCOPED_API_KEY_MAX_LIFETIME_MS,
} from '../../common/helpers/api-key.helper';

/**
 * What the authentication needs to know about a stored key
 */
export interface StoredApiKey {
  id: string;
  scope?: ApiKeyScope;
  expiredAt?: Date;
}

/**
 * ApiKey service
 */
@Injectable()
export class ApiKeyService extends CrudService<ApiKey, ApiKeyCreateInput> {

  // ===================================================================================================================
  // Properties
  // ===================================================================================================================

  // ===================================================================================================================
  // Injections
  // ===================================================================================================================

  /**
   * Constructor for injecting services
   *
   * Hints:
   * To resolve circular dependencies, integrate services as follows:
   * @Inject(forwardRef(() => XxxService)) protected readonly xxxService: WrapperType<XxxService>
   */
  constructor(
    protected override readonly configService: ConfigService,
    @InjectModel('ApiKey') protected readonly apiKeyModel: Model<ApiKeyDocument>,
    @Inject('PUB_SUB') protected readonly pubSub: PubSub,
  ) {
    super({ configService, mainDbModel: apiKeyModel, mainModelConstructor: ApiKey });
  }

  // ===================================================================================================================
  // Methods
  // ===================================================================================================================

  /**
   * Create new ApiKey
   *
   * A key with scope needs an expiry of at most one year and is stored only as hash; its value is part of this
   * response and of no other.
   */
  override async create(input: ApiKeyCreateInput, serviceOptions?: ServiceOptions): Promise<ApiKey> {
    this.checkExpiry(input);
    const key = this.generateKey();

    if (!input.scope) {
      return super.create({
        ...input,
        ...{ key }
      }, serviceOptions);
    }

    const created = await super.create({
      ...input,
      ...{ key: undefined, keyHash: hashApiKey(key) }
    }, serviceOptions);
    created.key = key;
    return created;
  }

  generateKey() {
    const apiKey = crypto.randomBytes(32).toString('hex');

    return 'dp-' + apiKey;
  }

  /**
   * The stored key for a key value, whether it is valid or not (expiry and scope are up to the caller).
   * Keys without scope are stored as they are, keys with scope as hash.
   */
  async findByKey(apiToken: unknown): Promise<StoredApiKey | null> {
    if (!isApiKeyCandidate(apiToken)) {
      return null;
    }

    const stored = await this.apiKeyModel
      .findOne({ $or: [{ keyHash: hashApiKey(apiToken) }, { key: apiToken }] }, { _id: 1, scope: 1, expiredAt: 1 })
      .lean()
      .exec();
    if (!stored) {
      return null;
    }

    return { id: String(stored._id), scope: stored.scope ?? undefined, expiredAt: stored.expiredAt ?? undefined };
  }

  /**
   * Whether a key may use the extern REST routes: a key without scope that has not expired
   */
  async checkTokenIsValid(apiToken: string) {
    const stored = await this.findByKey(apiToken);
    return !!stored && !stored.scope && !isApiKeyExpired(stored);
  }

  /**
   * Expiry of a new key: in the future, and for a scoped key required and at most one year ahead
   */
  protected checkExpiry(input: ApiKeyCreateInput) {
    if (input.expiredAt === undefined || input.expiredAt === null) {
      if (input.scope) {
        throw new BadRequestException('An API key with scope needs an expiry (expiredAt)');
      }
      return;
    }

    const expiresAt = new Date(input.expiredAt).getTime();
    if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) {
      throw new BadRequestException('expiredAt must be in the future');
    }
    if (input.scope && expiresAt > Date.now() + SCOPED_API_KEY_MAX_LIFETIME_MS) {
      throw new BadRequestException('An API key with scope can be valid for at most one year');
    }
  }
}
