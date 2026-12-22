import { DeployRoleEnum } from '~/vars/roles';

/** The API returns env, Basic Auth, Dockerfile, compose file and build logs to these roles only. */
const CONFIG_ROLES = [DeployRoleEnum.ADMIN, DeployRoleEnum.OWNER, DeployRoleEnum.MAINTAINER];

export function useConfigHidden() {
  const { currentUserState: user } = useAuthState();
  return computed<boolean>(() => !CONFIG_ROLES.some((role) => user.value?.roles?.includes(role)));
}
