import { Field, ObjectType } from '@nestjs/graphql';
import { AllContainerTypes } from '../../container/enums/all-container-types.enum';
import { ContainerKind } from '../../container/enums/container-kind.enum';
import { ContainerStatus } from '../../container/enums/container-status.enum';
import { InventoryImage } from './inventory-image.output';

/**
 * A container in the inventory: what it is and which images it uses, without its configuration
 */
@ObjectType({ description: 'A container in the inventory, without its configuration' })
export class InventoryContainer {
  @Field(() => String, { description: 'ID of the container' })
  id: string;

  @Field(() => String, { description: 'Name of the container', nullable: true })
  name?: string;

  @Field(() => ContainerKind, { description: 'Kind of the container', nullable: true })
  kind?: ContainerKind;

  @Field(() => AllContainerTypes, { description: 'Type of the container', nullable: true })
  type?: AllContainerTypes;

  @Field(() => ContainerStatus, { description: 'Status of the container', nullable: true })
  status?: ContainerStatus;

  @Field(() => [InventoryImage], { description: 'Images the container runs or is built from' })
  images: InventoryImage[];
}
