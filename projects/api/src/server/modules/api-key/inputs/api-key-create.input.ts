import {Restricted, RoleEnum} from '@lenne.tech/nest-server';
import {Field, InputType} from '@nestjs/graphql';
import {IsEnum, IsOptional} from 'class-validator';
import {ApiKeyScope} from '../enums/api-key-scope.enum';


/**
 * ApiKey create input
 */
@Restricted(RoleEnum.ADMIN)
@InputType({ description: 'Input data to create a new ApiKey' })
export class ApiKeyCreateInput {

  // ===================================================================================================================
  // Properties
  // ===================================================================================================================

  /**
   * Name of ApiKey
   */
  @Restricted(RoleEnum.ADMIN)
  @Field(() => String, {
    description: 'Name of ApiKey',
  })
  name: string = undefined;

  /**
   * ExpiredAt of ApiKey
   */
  @Restricted(RoleEnum.ADMIN)
  @Field(() => Number, {
    description: 'ExpiredAt of ApiKey (milliseconds since epoch); required for a key with scope, at most one year ahead',
    nullable: true,
  })
  @IsOptional()
  expiredAt?: Date = undefined;

  /**
   * Scope of ApiKey
   */
  @Restricted(RoleEnum.ADMIN)
  @Field(() => ApiKeyScope, {
    description: 'Scope of ApiKey: the key works only for the operations of this scope and is stored as hash',
    nullable: true,
  })
  @IsOptional()
  @IsEnum(ApiKeyScope)
  scope?: ApiKeyScope = undefined;
}
