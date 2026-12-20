import { SetMetadata } from '@nestjs/common';
import { ApiKeyScope } from './enums/api-key-scope.enum';

export const API_KEY_SCOPES = 'apiKeyScopes';

/**
 * Marks an operation that accepts API keys with one of these scopes. A key with a scope is rejected by every
 * operation without this mark (see ApiKeyScopeGuard). The mark alone grants nothing: the operation still needs a
 * guard that checks who may call it (for example ScopedApiKeyOrAdminGuard).
 */
export const ApiKeyScopes = (...scopes: ApiKeyScope[]) => SetMetadata(API_KEY_SCOPES, scopes);
