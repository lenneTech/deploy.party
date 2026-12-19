import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { apiKeysFromHeaders, isApiKeyExpired } from '../../../common/helpers/api-key.helper';
import { API_KEY_SCOPES } from '../api-key-scopes.decorator';
import { ApiKeyService } from '../api-key.service';
import { ApiKeyScope } from '../enums/api-key-scope.enum';
import { requestOf } from './request.helper';

/**
 * Global guard for API keys with a scope.
 *
 * A request that presents a scoped key (header `dp-api-token` or `Authorization: Bearer dp-…`) is rejected by every
 * GraphQL operation and REST route that is not marked with that scope (@ApiKeyScopes), and by every operation once
 * the key has expired. For a marked operation it notes the key on the request (`req.apiKey`), where the guard of
 * the operation checks it.
 *
 * Requests without key, with an unknown key or with a key without scope pass unchanged: they are handled as before.
 */
@Injectable()
export class ApiKeyScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly apiKeyService: ApiKeyService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = requestOf(context);
    const keys = apiKeysFromHeaders(request?.headers);
    if (!keys.length) {
      return true;
    }

    const allowed =
      this.reflector.getAllAndOverride<ApiKeyScope[]>(API_KEY_SCOPES, [context.getHandler(), context.getClass()]) ?? [];

    for (const key of keys) {
      const stored = await this.apiKeyService.findByKey(key);
      if (!stored?.scope) {
        continue;
      }
      if (!allowed.includes(stored.scope)) {
        throw new ForbiddenException('This API key is not allowed for this operation');
      }
      if (isApiKeyExpired(stored)) {
        throw new UnauthorizedException('API key expired');
      }
      request.apiKey = { id: stored.id, scope: stored.scope };
    }

    return true;
  }
}
