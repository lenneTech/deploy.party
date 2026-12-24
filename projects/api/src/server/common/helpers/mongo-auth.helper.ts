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

interface MongoContainer {
  basicAuth?: { pw?: string; username?: string };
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

/** True if the update would take the login away from a deployed MongoDB: it would accept everybody after the next deploy. */
export function removesMongoCredentials(container: MongoContainer, input: Pick<MongoContainer, 'basicAuth'>): boolean {
  return (
    input.basicAuth !== undefined &&
    isMongo(container) &&
    !isFirstDeploy(container) &&
    hasCredentials(container) &&
    !hasCredentials(input)
  );
}
