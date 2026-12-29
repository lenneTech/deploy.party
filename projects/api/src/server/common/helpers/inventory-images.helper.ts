import { parse as parseYaml } from 'yaml';
import { Container } from '../../modules/container/container.model';
import { ContainerType } from '../../modules/container/enums/container-type.enum';
import { DatabaseType } from '../../modules/container/enums/database-type.enum';
import { ServiceType } from '../../modules/container/enums/service-type.enum';
import { getNodeImage } from '../../modules/container/types/container/images/node';
import { getStaticImage } from '../../modules/container/types/container/images/static';
import { getMariaDBCompose } from '../../modules/container/types/database/compose/mariadb';
import { getMongoCompose } from '../../modules/container/types/database/compose/mongo';
import { getAdminer } from '../../modules/container/types/service/adminer/compose';
import { getChouseUi } from '../../modules/container/types/service/chouse-ui/compose';
import { getClickhouseUi } from '../../modules/container/types/service/clickhouse-ui/compose';
import { getDirectus } from '../../modules/container/types/service/directus/compose';
import { getMongoExpress } from '../../modules/container/types/service/mongo-express/compose';
import { getPlausible } from '../../modules/container/types/service/plausible/compose';
import { getRedisUi } from '../../modules/container/types/service/redis-ui/compose';
import { getRocketAdmin } from '../../modules/container/types/service/rocketadmin/compose';
import { InventoryImageRole } from '../../modules/inventory/enums/inventory-image-role.enum';

/**
 * Images of a container for the inventory.
 *
 * The images come from the same templates deploy.party builds and deploys with, and from the container's own
 * Dockerfile and compose file. Those texts are read here, on the server, and only image references leave this
 * module: never the text around them (ARG and ENV values, environment, labels, commands). Variables are resolved
 * only from defaults in the text itself (ARG defaults before the first FROM, `${NAME:-default}` in compose files);
 * a reference that still contains a variable is left out.
 */

export interface InventoryImageInfo {
  image: string;
  name: string;
  tag?: string;
  digest?: string;
  role: InventoryImageRole;
}

/** Dockerfiles and compose files longer than this are not read */
const MAX_TEXT_LENGTH = 1024 * 1024;

/** Longer is no image reference; the limit applies before any regular expression runs over foreign text */
const MAX_REFERENCE_LENGTH = 256;

// Image reference grammar of Docker (github.com/distribution/reference), without IPv6 hosts
const DOMAIN_COMPONENT = '(?:[a-zA-Z0-9]|[a-zA-Z0-9][a-zA-Z0-9-]*[a-zA-Z0-9])';
const DOMAIN = `${DOMAIN_COMPONENT}(?:\\.${DOMAIN_COMPONENT})*(?::[0-9]+)?`;
const PATH_COMPONENT = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*';
const NAME = `(?:${DOMAIN}/)?${PATH_COMPONENT}(?:/${PATH_COMPONENT})*`;
const TAG = '\\w[\\w.-]{0,127}';
const DIGEST = '[A-Za-z][A-Za-z0-9]*(?:[-_+.][A-Za-z][A-Za-z0-9]*)*:[0-9a-fA-F]{32,}';
const REFERENCE = new RegExp(`^(${NAME})(?::(${TAG}))?(?:@(${DIGEST}))?$`);

/**
 * Name, tag and digest of an image reference; undefined for anything that is no complete reference
 */
export function parseImageReference(ref: string): Omit<InventoryImageInfo, 'role'> | undefined {
  if (typeof ref !== 'string' || !ref || ref.length > MAX_REFERENCE_LENGTH) {
    return undefined;
  }
  const match = REFERENCE.exec(ref);
  if (!match) {
    return undefined;
  }
  const [, name, tag, digest] = match;
  // Rendered from a missing value, not an image
  if (name === 'undefined' || name === 'null') {
    return undefined;
  }
  const parsed: Omit<InventoryImageInfo, 'role'> = { image: ref, name };
  if (tag) {
    parsed.tag = tag;
  }
  if (digest) {
    parsed.digest = digest;
  }
  return parsed;
}

/**
 * Replaces `${NAME}`, `$NAME`, `${NAME:-default}` and `${NAME-default}`. Unknown variables without default stay.
 */
function substituteVariables(text: string, values: Map<string, string>): string {
  if (text.length > MAX_REFERENCE_LENGTH) {
    return text;
  }
  return text.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?-([^}$]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g,
    (whole: string, braced: string | undefined, fallback: string | undefined, plain: string | undefined) => {
      const value = values.get(braced ?? plain ?? '');
      if (value !== undefined && value !== '') {
        return value;
      }
      return fallback !== undefined ? fallback : whole;
    },
  );
}

function imageOf(ref: string, role: InventoryImageRole): InventoryImageInfo | undefined {
  if (ref.includes('$')) {
    return undefined;
  }
  const parsed = parseImageReference(ref);
  return parsed ? { ...parsed, role } : undefined;
}

function unique(images: InventoryImageInfo[]): InventoryImageInfo[] {
  const seen = new Set<string>();
  return images.filter((i) => {
    const key = `${i.role} ${i.image}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** Joins continued lines (`\` at the end) and drops comment lines */
function logicalLines(text: string): string[] {
  const lines: string[] = [];
  let current = '';
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (current === '' && line.startsWith('#')) {
      continue;
    }
    if (line.endsWith('\\')) {
      current += `${line.slice(0, -1)} `;
      continue;
    }
    current += line;
    if (current.trim()) {
      lines.push(current.trim());
    }
    current = '';
  }
  if (current.trim()) {
    lines.push(current.trim());
  }
  return lines;
}

function unquote(value: string): string {
  return value.replace(/^(["'])(.*)\1$/s, '$2');
}

/**
 * Images of a Dockerfile: one per FROM. The last stage is the base of the image, earlier stages are build stages.
 * `FROM <stage>` (name of an earlier stage) and `scratch` are no images. ARGs before the first FROM apply to FROM
 * lines (Docker's rule), later ones do not.
 */
export function dockerfileImages(text: string | undefined): InventoryImageInfo[] {
  if (typeof text !== 'string' || !text || text.length > MAX_TEXT_LENGTH) {
    return [];
  }

  const args = new Map<string, string>();
  const stages = new Set<string>();
  const froms: string[] = [];
  let beforeFirstFrom = true;

  for (const line of logicalLines(text)) {
    // `s`: without it `.` stops at U+2028/U+2029, and a long line with one of them takes quadratic time
    const match = /^(\w+)\s+(.*)$/s.exec(line);
    if (!match) {
      continue;
    }
    const instruction = match[1].toUpperCase();
    const rest = match[2];
    if (instruction === 'ARG' && beforeFirstFrom) {
      for (const definition of rest.split(/\s+/)) {
        if (definition.length > 2 * MAX_REFERENCE_LENGTH) {
          continue;
        }
        const arg = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(definition);
        if (arg) {
          args.set(arg[1], unquote(arg[2]));
        }
      }
    } else if (instruction === 'FROM') {
      beforeFirstFrom = false;
      const parts = rest.split(/\s+/).filter((part) => !part.startsWith('--'));
      if (!parts[0]) {
        continue;
      }
      froms.push(parts[0]);
      if (parts.length >= 3 && parts[1].toUpperCase() === 'AS') {
        stages.add(parts[2].toLowerCase());
      }
    }
  }

  const images: InventoryImageInfo[] = [];
  froms.forEach((raw, index) => {
    const ref = substituteVariables(raw, args);
    if (ref.toLowerCase() === 'scratch' || stages.has(ref.toLowerCase())) {
      return;
    }
    const image = imageOf(ref, index === froms.length - 1 ? InventoryImageRole.BASE : InventoryImageRole.BUILD);
    if (image) {
      images.push(image);
    }
  });
  return unique(images);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Images of a compose file: `services.<name>.image`. A service with `build` runs the image built from its
 * Dockerfile, whose base is reported from the Dockerfile; its `image` only names the result and is left out.
 */
export function composeImages(text: string | undefined): InventoryImageInfo[] {
  if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT_LENGTH) {
    return [];
  }

  let doc: unknown;
  try {
    doc = parseYaml(text, { logLevel: 'silent', maxAliasCount: 100, uniqueKeys: false });
  } catch (e) {
    return [];
  }
  if (!isObject(doc) || !isObject(doc.services)) {
    return [];
  }

  const images: InventoryImageInfo[] = [];
  for (const service of Object.values(doc.services)) {
    if (!isObject(service) || typeof service.image !== 'string' || 'build' in service) {
      continue;
    }
    const image = imageOf(substituteVariables(service.image.trim(), new Map()), InventoryImageRole.SERVICE);
    if (image) {
      images.push(image);
    }
  }
  return unique(images);
}

/**
 * Images of a container, rendered with the templates deploy.party deploys it with.
 *
 * The templates get a copy of the container with only the values that decide about images: no environment, no
 * basic auth, no commands. Rendering has no side effects (nothing is written, no secret is generated).
 */
export async function containerImages(container: Container): Promise<InventoryImageInfo[]> {
  const type = container?.type || container?.kind;
  const buildImage = typeof container?.buildImage === 'string' ? container.buildImage.trim() : '';
  const forTemplate = {
    id: 'inventory',
    name: 'inventory',
    buildImage: buildImage || undefined,
    cacheImage: container?.cacheImage,
    customImageCommands: container?.customImageCommands,
    databaseImage: container?.databaseImage,
    databaseVolume: container?.databaseVolume,
    additionalNetworks: [],
  } as Container;

  switch (type) {
    case ContainerType.NODE:
      return buildImage ? dockerfileImages(await getNodeImage(forTemplate)) : [];
    case ContainerType.STATIC:
      return dockerfileImages(await getStaticImage(forTemplate));
    case ContainerType.CUSTOM:
      return unique([...dockerfileImages(container.customDockerfile), ...composeImages(container.customDockerCompose)]);
    case DatabaseType.MONGO:
      return buildImage ? composeImages(await getMongoCompose(forTemplate)) : [];
    case DatabaseType.MARIA_DB:
      return buildImage ? composeImages(await getMariaDBCompose(forTemplate)) : [];
    case ServiceType.ADMINER:
      return composeImages(await getAdminer(forTemplate));
    case ServiceType.CHOUSE_UI:
      return composeImages(await getChouseUi(forTemplate));
    case ServiceType.CLICKHOUSE_UI:
      return composeImages(await getClickhouseUi(forTemplate));
    case ServiceType.DIRECTUS:
      return composeImages(getDirectus(forTemplate));
    case ServiceType.MONGO_EXPRESS:
      return composeImages(await getMongoExpress(forTemplate));
    case ServiceType.PLAUSIBLE:
      return composeImages(getPlausible(forTemplate, ''));
    case ServiceType.REDIS_UI:
      return composeImages(await getRedisUi(forTemplate));
    case ServiceType.ROCKET_ADMIN:
      return composeImages(await getRocketAdmin(forTemplate));
    default:
      return [];
  }
}
