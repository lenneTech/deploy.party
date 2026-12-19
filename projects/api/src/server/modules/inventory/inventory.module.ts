import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Project, ProjectSchema } from '../project/project.model';
import { InventoryResolver } from './inventory.resolver';
import { InventoryService } from './inventory.service';

/**
 * Inventory module: read-only overview of projects, containers and images
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Project.name, schema: ProjectSchema }])],
  providers: [InventoryResolver, InventoryService],
})
export class InventoryModule {}
