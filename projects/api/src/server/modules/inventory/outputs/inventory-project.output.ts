import { Field, ObjectType } from '@nestjs/graphql';
import { InventoryContainer } from './inventory-container.output';

/**
 * A project in the inventory
 */
@ObjectType({ description: 'A project in the inventory, without its configuration' })
export class InventoryProject {
  @Field(() => String, { description: 'ID of the project' })
  id: string;

  @Field(() => String, { description: 'Name of the project', nullable: true })
  name?: string;

  @Field(() => String, { description: 'Identifier of the project', nullable: true })
  identifier?: string;

  @Field(() => [InventoryContainer], { description: 'Containers of the project' })
  containers: InventoryContainer[];
}
