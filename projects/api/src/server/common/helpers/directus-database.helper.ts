import { randomBytes } from 'crypto';
import { ServiceType } from '../../modules/container/enums/service-type.enum';
import { isFirstDeploy } from './project-network.helper';

/** What every Directus service used before the settings existed. Containers without settings keep exactly this. */
export const LEGACY_DIRECTUS_DATABASE = {
  cacheImage: 'redis:6',
  databaseImage: 'postgis/postgis:13-master',
  databaseVolume: 'directusDb',
  password: 'directus',
} as const;

/** What a new Directus service starts with. */
export const NEW_DIRECTUS_DATABASE = {
  cacheImage: 'redis:8',
  databaseImage: 'postgis/postgis:17-3.7',
  databaseVolume: 'database17',
} as const;

/**
 * Tag of the image, with or without digest. Up to PostgreSQL 17, because newer images keep their data in another folder
 * than the one the template mounts.
 */
const DATABASE_IMAGE = /^postgis\/postgis:(1[3-7])-[A-Za-z0-9][A-Za-z0-9._-]{0,49}(@sha256:[0-9a-f]{64})?$/;
const DATABASE_VOLUME = /^[a-z][a-z0-9_-]{0,62}$/;
/** The volume of the uploaded files in the same template, and words that YAML does not read as a name */
const RESERVED_VOLUMES = ['uploads', 'false', 'n', 'no', 'null', 'off', 'on', 'true', 'y', 'yes'];

interface DirectusDatabaseSettings {
  databaseImage?: null | string;
  databaseVolume?: null | string;
}

interface DirectusContainer extends DirectusDatabaseSettings {
  cacheImage?: null | string;
  env?: null | string;
}

/**
 * Error message for settings that cannot be used, undefined when they are fine. The values end up in a compose file, so
 * only plain ones are accepted. Image and volume depend on each other: a database cannot read the files of another major
 * version, and a volume without image would start the old version empty.
 */
export function directusDatabaseError({ databaseImage, databaseVolume }: DirectusDatabaseSettings): string | undefined {
  const image = databaseImage ? DATABASE_IMAGE.exec(databaseImage) : undefined;
  if (image === null) {
    return 'Invalid database image. Allowed are postgis/postgis:<version>-<postgis version> for PostgreSQL 13 to 17, optionally with a digest.';
  }
  if (databaseVolume && (!DATABASE_VOLUME.test(databaseVolume) || RESERVED_VOLUMES.includes(databaseVolume))) {
    return 'Invalid database volume. Allowed are lowercase letters, digits, hyphens and underscores, starting with a letter. "uploads" is in use.';
  }
  if (databaseVolume && !image) {
    return 'A database volume needs a database image.';
  }
  if (image && image[1] !== '13' && !databaseVolume) {
    return 'Another major version of the database needs its own database volume.';
  }
  return undefined;
}

/**
 * Error message when the settings of a service would be emptied that was created with them. Empty means the previous
 * version on its own volume, which such a service never had, so it would start without any data. A service that was
 * moved later has no cache image and may go back, but only by emptying both: with an image and without its volume it
 * would start on another volume than the one that holds its data.
 */
export function directusDatabaseRemovalError(
  container: DirectusContainer,
  { databaseImage, databaseVolume }: DirectusDatabaseSettings,
): string | undefined {
  if (container.cacheImage && container.databaseImage && !databaseImage) {
    return 'This service was created with its own database image and volume. Without them it would start with an empty database, so they cannot be removed.';
  }
  if (container.databaseVolume && databaseImage && !databaseVolume) {
    return 'The database volume cannot be removed on its own, the service would start without its data.';
  }
  return undefined;
}

/** Image, volume and password for the compose file. Throws for settings that did not pass the validation. */
export function directusDatabase(container: DirectusContainer) {
  const error = directusDatabaseError(container);
  if (error) {
    throw new Error(error);
  }
  return {
    cacheImage: container.cacheImage || LEGACY_DIRECTUS_DATABASE.cacheImage,
    image: container.databaseImage || LEGACY_DIRECTUS_DATABASE.databaseImage,
    // Only an empty volume takes the password. It has to be the one Directus logs in with.
    password: composeString((container.databaseImage && envValue(container.env, 'DB_PASSWORD')) || LEGACY_DIRECTUS_DATABASE.password),
    volume: container.databaseVolume || LEGACY_DIRECTUS_DATABASE.databaseVolume,
  };
}

/** Settings a Directus service gets on its first deploy. Undefined for all others: their data is in the old volume. */
export function initialDirectusDatabase(container: {
  cacheImage?: null | string;
  databaseImage?: null | string;
  databaseVolume?: null | string;
  lastDeployedAt?: Date;
  status?: string;
  type?: string;
}): { cacheImage: string; databaseImage: string; databaseVolume: null | string } | undefined {
  if (container.type !== ServiceType.DIRECTUS || !isFirstDeploy(container)) {
    return undefined;
  }
  const own = container.databaseImage ? container : NEW_DIRECTUS_DATABASE;
  return {
    cacheImage: container.cacheImage || NEW_DIRECTUS_DATABASE.cacheImage,
    databaseImage: own.databaseImage,
    databaseVolume: own.databaseVolume || null,
  };
}

/** Password for the env of a Directus service that has none yet: random for a new database, else the one it was made with. */
export function initialDirectusDatabasePassword(container: DirectusDatabaseSettings & { lastDeployedAt?: Date; status?: string }): string {
  return container.databaseImage && isFirstDeploy(container)
    ? randomBytes(24).toString('hex')
    : LEGACY_DIRECTUS_DATABASE.password;
}

/** Value of a variable the way docker reads an env file: the last one counts, quotes belong to the value. */
function envValue(env: null | string | undefined, name: string): string | undefined {
  return (env ?? '')
    .split(/\r?\n/)
    .map((line) => line.trimStart())
    .filter((line) => line.startsWith(`${name}=`))
    .at(-1)
    ?.slice(name.length + 1);
}

/** Quoted for YAML; docker replaces variables in the file, so a dollar sign is doubled. */
function composeString(value: string): string {
  return JSON.stringify(value).replace(/\$/g, '$$$$');
}
