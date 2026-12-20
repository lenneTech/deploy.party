import { RoleEnum, Roles } from '@lenne.tech/nest-server';
import { UseGuards } from '@nestjs/common';
import { Query, Resolver } from '@nestjs/graphql';
import { ApiKeyScopes } from '../api-key/api-key-scopes.decorator';
import { ApiKeyScope } from '../api-key/enums/api-key-scope.enum';
import { ScopedApiKeyOrAdminGuard } from '../api-key/guards/scoped-api-key-or-admin.guard';
import { InventoryService } from './inventory.service';
import { InventoryProject } from './outputs/inventory-project.output';

/**
 * Read-only inventory for inventory and security tools
 */
@Resolver(() => InventoryProject)
export class InventoryResolver {
  constructor(private readonly inventoryService: InventoryService) {}

  /**
   * All projects with their containers and the images they run, without configuration values.
   *
   * Access: an API key with scope INVENTORY_READ or an admin. @Roles(S_EVERYONE) only lets requests without JWT
   * pass the role check; ScopedApiKeyOrAdminGuard decides.
   */
  @Roles(RoleEnum.S_EVERYONE)
  @ApiKeyScopes(ApiKeyScope.INVENTORY_READ)
  @UseGuards(ScopedApiKeyOrAdminGuard)
  @Query(() => [InventoryProject], {
    description:
      'Projects, containers and the images they run, without configuration (API key scope INVENTORY_READ or admin)',
  })
  async inventory(): Promise<InventoryProject[]> {
    return this.inventoryService.getInventory();
  }
}
