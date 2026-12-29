/** Same rules as the API (directus-database.helper), which checks them again. */
const DATABASE_IMAGE = /^postgis\/postgis:(1[3-7])-[A-Za-z0-9][A-Za-z0-9._-]{0,49}(@sha256:[0-9a-f]{64})?$/;
const DATABASE_VOLUME = /^[a-z][a-z0-9_-]{0,62}$/;
const RESERVED_VOLUMES = ['uploads', 'false', 'n', 'no', 'null', 'off', 'on', 'true', 'y', 'yes'];

interface DirectusDatabaseSettings {
  databaseImage?: null | string;
  databaseVolume?: null | string;
}

export function directusImageError({ databaseImage }: DirectusDatabaseSettings): string | undefined {
  return databaseImage && !DATABASE_IMAGE.test(databaseImage)
    ? 'Allowed are postgis/postgis images for PostgreSQL 13 to 17, for example postgis/postgis:17-3.7'
    : undefined;
}

export function directusVolumeError({ databaseImage, databaseVolume }: DirectusDatabaseSettings): string | undefined {
  if (databaseVolume && (!DATABASE_VOLUME.test(databaseVolume) || RESERVED_VOLUMES.includes(databaseVolume))) {
    return 'Only lowercase letters, digits, hyphens and underscores, starting with a letter';
  }
  if (databaseVolume && !databaseImage) {
    return 'A database volume needs a database image';
  }
  const major = databaseImage ? DATABASE_IMAGE.exec(databaseImage)?.[1] : undefined;
  if (major && major !== '13' && !databaseVolume) {
    return 'Another major version of the database needs its own volume';
  }
  return undefined;
}

/**
 * Leaves out the database settings the user did not change. The first deploy fills them in on the server, and a form
 * that was open during that time would otherwise set them back to empty. Another type does not show the settings, so it
 * never changes them.
 */
export function withoutUnchangedDatabase<T extends { type?: null | string } & DirectusDatabaseSettings>(
  input: T,
  initial?: DirectusDatabaseSettings | null,
): T {
  const changed = { ...input };
  for (const field of ['databaseImage', 'databaseVolume'] as const) {
    if (input.type !== 'DIRECTUS' || (input[field] || null) === (initial?.[field] || null)) {
      delete changed[field];
    } else {
      changed[field] = input[field] || null;
    }
  }
  return changed;
}
