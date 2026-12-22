import { RoleEnum } from '@lenne.tech/nest-server';
import { ForbiddenException } from '@nestjs/common';
import { FieldMiddleware, MiddlewareContext, NextFn } from '@nestjs/graphql';
import { DeployRoleEnum } from '../enums/deploy-role.enum';

/** Roles that see the configuration of the containers, like the template download of a project. A viewer does not. */
const CONFIG_ROLES: string[] = [DeployRoleEnum.ADMIN, DeployRoleEnum.OWNER, DeployRoleEnum.MAINTAINER];

/** Fields of a container that hold credentials or whole configuration files. */
export const HIDDEN_CONTAINER_FIELDS = [
  'env',
  'basicAuth',
  'customDockerfile',
  'customDockerCompose',
  'customImageCommands',
];

/** The build log repeats the commands of the Dockerfile and parts of env. */
export const HIDDEN_BUILD_FIELDS = ['log'];

function userRoles(user: { roles?: string[] } | undefined): string[] {
  return user?.roles ?? [];
}

/**
 * Returns the value of a GraphQL field only to users with one of the roles, to everybody else null.
 *
 * It works on the field itself, not on the query: the same container also comes back below a project, a build or a
 * team, and @Restricted of nest-server does not reach objects that were populated and not mapped to their class.
 */
function visibleFor(roles: string[]): FieldMiddleware {
  return async ({ context }: MiddlewareContext, next: NextFn) => {
    const user = context?.user ?? context?.req?.user;
    return userRoles(user).some((role) => roles.includes(role)) ? next() : null;
  };
}

/** For env, Basic Auth and configuration files of containers, and for build logs. */
export const containerConfigField = visibleFor(CONFIG_ROLES);

/** For credentials of sources and registries, which only admins manage. */
export const adminField = visibleFor([RoleEnum.ADMIN]);

/**
 * Refuses filters and sorting on hidden fields: with `env` and a regular expression a caller could read a
 * hidden value character by character from the number of hits. Operators such as `$where` in the place of a field name
 * reach every field and are refused as well.
 */
export function assertFilterAllowed(
  args: unknown,
  user: { roles?: string[] } | undefined,
  hiddenFields: string[],
): void {
  if (userRoles(user).some((role) => CONFIG_ROLES.includes(role))) {
    return;
  }
  const check = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(check);
    } else if (value && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) {
        if (key === 'field') {
          const name = String(entry);
          if (!/^\w/.test(name) || hiddenFields.includes(name.split('.')[0])) {
            throw new ForbiddenException('Filtering or sorting by this field is not allowed');
          }
        } else {
          check(entry);
        }
      }
    }
  };
  check(args);
}
