import { RoleEnum } from '@lenne.tech/nest-server';
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { API_KEY_SCOPES } from '../api-key-scopes.decorator';
import { ApiKeyScope } from '../enums/api-key-scope.enum';
import { requestOf } from './request.helper';

/**
 * Access to an operation marked with @ApiKeyScopes: a valid API key with one of its scopes (checked and noted by
 * ApiKeyScopeGuard) or a signed-in admin. Runs after the global guards, so `req.apiKey` and `req.user` are set.
 */
@Injectable()
export class ScopedApiKeyOrAdminGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = requestOf(context);
    const scopes =
      this.reflector.getAllAndOverride<ApiKeyScope[]>(API_KEY_SCOPES, [context.getHandler(), context.getClass()]) ?? [];

    if (request?.apiKey && scopes.includes(request.apiKey.scope)) {
      return true;
    }
    if (request?.user?.hasRole?.([RoleEnum.ADMIN])) {
      return true;
    }

    throw new UnauthorizedException('Valid API key or admin role required');
  }
}
