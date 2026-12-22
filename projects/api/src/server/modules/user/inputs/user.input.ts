import { CoreUserInput, Restricted, RoleEnum } from '@lenne.tech/nest-server';
import { Field, InputType } from '@nestjs/graphql';

/**
 * User input to update a user
 *
 * The restriction of the class is needed: without it the S_EVERYONE of CoreUserInput is inherited. nest-server merges
 * the roles of the class with those of a field, so everybody could set `roles` of the own account and become admin.
 */
@Restricted(RoleEnum.ADMIN)
@InputType({ description: 'User input' })
export class UserInput extends CoreUserInput {
  // Decides which projects a user sees, so only an admin assigns it.
  @Restricted(RoleEnum.ADMIN)
  @Field(() => String, {
    description: 'id of Team',
    nullable: true,
  })
  team: string = undefined;
}
