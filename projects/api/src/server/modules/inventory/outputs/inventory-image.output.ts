import { Field, ObjectType } from '@nestjs/graphql';
import { InventoryImageRole } from '../enums/inventory-image-role.enum';

/**
 * An image a container runs or is built from
 */
@ObjectType({ description: 'An image a container runs or is built from' })
export class InventoryImage {
  @Field(() => String, { description: 'Image reference as deploy.party uses it, e.g. node:22-alpine' })
  image: string;

  @Field(() => String, { description: 'Name of the image, with registry, without tag and digest' })
  name: string;

  @Field(() => String, { description: 'Tag of the image', nullable: true })
  tag?: string;

  @Field(() => String, { description: 'Digest of the image', nullable: true })
  digest?: string;

  @Field(() => InventoryImageRole, { description: 'How the container uses the image' })
  role: InventoryImageRole;
}
