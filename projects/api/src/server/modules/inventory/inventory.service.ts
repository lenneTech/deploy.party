import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { containerImages } from '../../common/helpers/inventory-images.helper';
import { Container } from '../container/container.model';
import { AllContainerTypes } from '../container/enums/all-container-types.enum';
import { ContainerKind } from '../container/enums/container-kind.enum';
import { ContainerStatus } from '../container/enums/container-status.enum';
import { ProjectDocument } from '../project/project.model';
import { InventoryContainer } from './outputs/inventory-container.output';
import { InventoryProject } from './outputs/inventory-project.output';

/**
 * Container fields the inventory reads from the database. Everything else (environment, basic auth, registry,
 * source, commands, logs) is never loaded. Dockerfile, compose file and image commands are only read for their
 * images (see containerImages) and never returned.
 */
const CONTAINER_FIELDS = [
  'name',
  'kind',
  'type',
  'status',
  'buildImage',
  'cacheImage',
  'databaseImage',
  'databaseVolume',
  'customImageCommands',
  'customDockerfile',
  'customDockerCompose',
];

/**
 * A project as getInventory loads it: lean, with the containers populated with CONTAINER_FIELDS
 */
interface InventoryProjectRecord {
  _id: unknown;
  name?: unknown;
  identifier?: unknown;
  containers?: ((Container & { _id?: unknown }) | null | undefined)[];
}

function enumValue<T extends string>(values: Record<string, T>, value: unknown): T | undefined {
  return Object.values(values).includes(value as T) ? (value as T) : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Inventory: all projects of the instance with their containers and the images they run, without configuration
 */
@Injectable()
export class InventoryService {
  constructor(@InjectModel('Project') protected readonly projectModel: Model<ProjectDocument>) {}

  async getInventory(): Promise<InventoryProject[]> {
    const projects = await this.projectModel
      .find({}, { name: 1, identifier: 1, containers: 1 })
      .populate({ path: 'containers', select: CONTAINER_FIELDS.join(' ') })
      .sort({ name: 1, _id: 1 })
      .lean<InventoryProjectRecord[]>()
      .exec();

    const inventory: InventoryProject[] = [];
    for (const project of projects) {
      const containers: InventoryContainer[] = [];
      for (const container of project.containers ?? []) {
        // References to deleted containers stay unpopulated
        if (!container?._id) {
          continue;
        }
        containers.push({
          id: String(container._id),
          name: text(container.name),
          kind: enumValue(ContainerKind, container.kind),
          type: enumValue(AllContainerTypes, container.type),
          status: enumValue(ContainerStatus, container.status),
          images: await containerImages(container),
        });
      }
      inventory.push({
        id: String(project._id),
        name: text(project.name),
        identifier: text(project.identifier),
        containers,
      });
    }
    return inventory;
  }
}
