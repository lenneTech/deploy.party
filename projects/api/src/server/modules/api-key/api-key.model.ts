import { Restricted, RoleEnum, equalIds, mapClasses } from '@lenne.tech/nest-server';
import { Field, ObjectType } from '@nestjs/graphql';
import { Schema as MongooseSchema, Prop, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema } from 'mongoose';

import { PersistenceModel } from '../../common/models/persistence.model';
import { User } from '../user/user.model';
import { ApiKeyScope } from './enums/api-key-scope.enum';

export type ApiKeyDocument = ApiKey & Document;

/**
 * ApiKey model
 */
@Restricted(RoleEnum.ADMIN)
@ObjectType({ description: 'ApiKey' })
@MongooseSchema({ timestamps: true })
export class ApiKey extends PersistenceModel {

  // ===================================================================================================================
  // Properties
  // ===================================================================================================================

  /**
   * Name of ApiKey
   */
  @Restricted(RoleEnum.ADMIN)
  @Field(() => String, {
    description: 'Name of ApiKey',
    nullable: true,
  })
  @Prop()
  name: string = undefined;

  /**
   * Key of ApiKey
   *
   * Stored only for keys without scope. A scoped key is stored as hash (keyHash) and its value is returned once,
   * when it is created.
   */
  @Restricted(RoleEnum.ADMIN)
  @Field(() => String, {
    description: 'Key of ApiKey (scoped keys: only in the response of createApiKey)',
    nullable: true,
  })
  @Prop()
  key: string = undefined;

  /**
   * SHA-256 of the key (hex), for scoped keys. Never part of a response.
   */
  @Restricted(RoleEnum.S_NO_ONE)
  @Prop({ index: true, sparse: true })
  keyHash: string = undefined;

  /**
   * Scope of the key. A key with a scope works only for the operations of that scope; without a scope it works as
   * before.
   */
  @Restricted(RoleEnum.ADMIN)
  @Field(() => ApiKeyScope, {
    description: 'Scope of ApiKey (without scope: full access to the extern REST routes)',
    nullable: true,
  })
  @Prop({ type: String, enum: Object.values(ApiKeyScope) })
  scope: ApiKeyScope = undefined;

  /**
   * ExpiredAt of ApiKey: from this point in time on the key is rejected. Required for scoped keys.
   */
  @Restricted(RoleEnum.ADMIN)
  @Field(() => Number, {
    description: 'ExpiredAt of ApiKey (milliseconds since epoch); the key is rejected from then on',
    nullable: true,
  })
  @Prop()
  expiredAt: Date = undefined;

  // ===================================================================================================================
  // Methods
  // ===================================================================================================================

  /**
   * Initialize instance with default values instead of undefined
   */
  override init() {
    super.init();
    // this.propertyName = [];
    return this;
  }

  /**
   * Map input
   *
   * Hint: Non-primitive variables should always be mapped (see mapClasses / mapClassesAsync in ModelHelper)
   */
  override map(input) {
    super.map(input);
    // return mapClasses(input, { propertyName: PropertyModel }, this);
    return this;
  }

  /**
   * Verification of the user's rights to access the properties of this object
   *
   * Check roles, prepare or remove properties
   * Return undefined if the whole object should not be returned or throw an exception to stop the whole request
   */
  override securityCheck(user: User, force?: boolean) {
    // In force mode or for admins everything is allowed
    if (force || user?.hasRole(RoleEnum.ADMIN)) {
      return this;
    }

    // Usually only the creator has access to the object
    if (!equalIds(user, this.createdBy)) {
      return undefined;
    }

    // Check permissions for properties of this object and return the object afterward
    return this;
  }
}

export const ApiKeySchema = SchemaFactory.createForClass(ApiKey);
