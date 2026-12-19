import { ExecutionContext } from '@nestjs/common';
import { GqlContextType, GqlExecutionContext } from '@nestjs/graphql';
import { ApiKeyScope } from '../enums/api-key-scope.enum';

/**
 * A request that presented a valid scoped API key for the current operation
 */
export interface RequestWithApiKey {
  apiKey?: { id: string; scope: ApiKeyScope };
  headers?: Record<string, string | string[] | undefined>;
  user?: { hasRole?: (roles: string[]) => boolean };
}

/**
 * The HTTP request behind a GraphQL or REST call. WebSocket and other contexts have none: API keys are not accepted
 * there.
 */
export function requestOf(context: ExecutionContext): RequestWithApiKey | undefined {
  if (context.getType<GqlContextType>() === 'graphql') {
    return GqlExecutionContext.create(context).getContext()?.req;
  }
  if (context.getType() === 'http') {
    return context.switchToHttp().getRequest();
  }
  return undefined;
}
