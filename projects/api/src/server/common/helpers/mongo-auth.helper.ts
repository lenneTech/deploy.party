import { randomBytes } from 'crypto';
import { ContainerKind } from '../../modules/container/enums/container-kind.enum';
import { DatabaseType } from '../../modules/container/enums/database-type.enum';
import { isFirstDeploy } from './project-network.helper';

/**
 * Login arguments for mongodump, mongorestore and mongosh inside a MongoDB container. The shell in the container expands
 * them from the variables the image was started with, so the password never appears in a command line of the host. A
 * database without credentials gets no arguments. Use only in a script that no other shell expands first.
 */
export const MONGO_AUTH_ARGS =
  '${MONGO_INITDB_ROOT_USERNAME:+--username="$MONGO_INITDB_ROOT_USERNAME" --password="$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase=admin}';

/**
 * Removes the users and roles from an unpacked dump when the container has a login. `mongorestore --drop` would replace
 * the users of the target with those of the source: nobody knows their password there, and applications and backups are
 * locked out. The users of the target stay as they are.
 */
export function keepMongoUsersScript(folder: string): string {
  const files = ['users', 'roles', 'version'].map((name) => `"${folder}"/admin/system.${name}.*`).join(' ');
  return `if [ -n "$MONGO_INITDB_ROOT_USERNAME" ]; then rm -f ${files} && echo 'Users of the dump are not restored, the ones of this database stay'; fi`;
}

interface MongoContainer {
  basicAuth?: { pw?: string; username?: string };
  isolated?: boolean;
  kind?: string;
  lastDeployedAt?: Date;
  status?: string;
  type?: string;
}

const isMongo = (container: MongoContainer) =>
  container.kind === ContainerKind.DATABASE && container.type === DatabaseType.MONGO;

const hasCredentials = (container: MongoContainer) => !!(container.basicAuth?.username && container.basicAuth?.pw);

/**
 * Credentials for a MongoDB that is deployed for the first time without any, otherwise undefined. The image creates the
 * user only in an empty database, so a database that ran before keeps its state.
 */
export function initialMongoCredentials(container: MongoContainer): { pw: string; username: string } | undefined {
  if (!isMongo(container) || !isFirstDeploy(container) || hasCredentials(container)) {
    return undefined;
  }
  // Hex only: the value goes into YAML and connection strings unescaped
  return { pw: randomBytes(24).toString('hex'), username: 'root' };
}

/**
 * True if the update would take the login away from a MongoDB that has one: it would accept everybody after the next
 * deploy. Certain only for a database that started with it (`isolated`, set on the first deploy). In an older one the
 * credentials may have been entered later, without a user in the database. Removing them is the way back there.
 */
export function removesMongoCredentials(container: MongoContainer, input: Pick<MongoContainer, 'basicAuth'>): boolean {
  return (
    input.basicAuth !== undefined &&
    isMongo(container) &&
    !!container.isolated &&
    hasCredentials(container) &&
    !hasCredentials(input)
  );
}
