import { registerEnumType } from '@nestjs/graphql';

/**
 * How a container uses an image
 */
export enum InventoryImageRole {
  /** Image the container's own image is built from (last stage of its Dockerfile) */
  BASE = 'BASE',
  /** Image of an earlier stage of a multi-stage Dockerfile; it does not run, but its output ends up in the image */
  BUILD = 'BUILD',
  /** Image a compose service runs as it is (databases, bundled services, services of a custom compose file) */
  SERVICE = 'SERVICE',
}

registerEnumType(InventoryImageRole, {
  name: 'InventoryImageRole',
  description: 'How a container uses an image',
  valuesMap: {
    BASE: { description: "Image the container's own image is built from (last stage of its Dockerfile)" },
    BUILD: { description: 'Image of an earlier stage of a multi-stage Dockerfile' },
    SERVICE: { description: 'Image a compose service runs as it is' },
  },
});
