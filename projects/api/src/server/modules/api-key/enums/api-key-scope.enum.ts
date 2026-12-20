import { registerEnumType } from '@nestjs/graphql';

/**
 * What a scoped API key may do. A key with a scope works only for the operations marked with that scope
 * (see ApiKeyScopes) and is rejected everywhere else. Keys without a scope keep their previous meaning.
 */
export enum ApiKeyScope {
  INVENTORY_READ = 'inventory:read',
}

registerEnumType(ApiKeyScope, {
  name: 'ApiKeyScope',
  description: 'Scope of an API key',
  valuesMap: {
    INVENTORY_READ: {
      description: 'Read the inventory query (projects, containers and their images, without configuration values)',
    },
  },
});
