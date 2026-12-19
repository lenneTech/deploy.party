import { ConfigService } from '@lenne.tech/nest-server';
import { Module, forwardRef } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { PubSub } from 'graphql-subscriptions';

import { UserModule } from '../user/user.module';
import { ApiKey, ApiKeySchema } from './api-key.model';
import { ApiKeyResolver } from './api-key.resolver';
import { ApiKeyService } from './api-key.service';
import { ApiKeyScopeGuard } from './guards/api-key-scope.guard';

/**
 * ApiKey module
 */
@Module({
  controllers: [],
  exports: [MongooseModule, ApiKeyResolver, ApiKeyService],
  imports: [
    MongooseModule.forFeature([{ name: ApiKey.name, schema: ApiKeySchema }]),
    forwardRef(() => UserModule),
  ],
  providers: [
    ConfigService,
    ApiKeyResolver,
    ApiKeyService,
    {
      provide: 'PUB_SUB',
      useValue: new PubSub(),
    },
    // Scoped API keys are rejected by every operation that does not accept their scope
    {
      provide: APP_GUARD,
      useClass: ApiKeyScopeGuard,
    },
  ],
})
export class ApiKeyModule {}
