import { readFileSync } from 'fs';
import { join } from 'path';
import { parse } from 'yaml';
import envConfig from '../../../config.env';
import { Container } from '../../modules/container/container.model';
import { getDirectus } from '../../modules/container/types/service/directus/compose';
import {
  directusDatabase,
  directusDatabaseError,
  directusDatabaseRemovalError,
  initialDirectusDatabase,
  initialDirectusDatabasePassword,
} from './directus-database.helper';

const digest = `@sha256:${'a'.repeat(64)}`;

describe('directusDatabaseError', () => {
  it.each([
    [undefined, undefined],
    [null, null],
    ['', ''],
    ['postgis/postgis:13-3.4', undefined],
    ['postgis/postgis:17-3.7', 'database17'],
    [`postgis/postgis:17-3.7-alpine${digest}`, 'my_db-17'],
  ])('accepts %p with volume %p', (databaseImage, databaseVolume) => {
    expect(directusDatabaseError({ databaseImage, databaseVolume })).toBeUndefined();
  });

  it.each([
    'postgres:17',
    'postgis/postgis',
    'postgis/postgis:latest',
    'postgis/postgis:18-3.7',
    'postgis/postgis:12-3.4',
    'example.com/postgis/postgis:17-3.7',
    'postgis/postgis:17-3.7 ',
    'postgis/postgis:17-3.7\n',
    'postgis/postgis:17-3.7\n        privileged: true',
    'postgis/postgis:17-$HOME',
    'postgis/postgis:17-3.7 # comment',
    'postgis/postgis:17-3.7@sha256:abc',
    `postgis/postgis:17-${'a'.repeat(51)}`,
  ])('rejects the image %p', (databaseImage) => {
    expect(directusDatabaseError({ databaseImage, databaseVolume: 'database17' })).toContain('Invalid database image');
  });

  it.each([
    '/etc',
    '/var/run/docker.sock',
    '../data',
    './data',
    'directusDb',
    'a:b',
    'a b',
    'a\n',
    'a\n      b:',
    '$HOME',
    '~',
    '-a',
    '17',
    'uploads',
    'null',
    'true',
    'no',
    'a'.repeat(64),
  ])('rejects the volume %p', (databaseVolume) => {
    expect(directusDatabaseError({ databaseImage: 'postgis/postgis:17-3.7', databaseVolume })).toContain(
      'Invalid database volume',
    );
  });

  it('rejects another major version on the old volume', () => {
    expect(directusDatabaseError({ databaseImage: 'postgis/postgis:17-3.7' })).toContain('needs its own');
  });

  it('rejects a volume without image, the old version would start empty', () => {
    expect(directusDatabaseError({ databaseVolume: 'database17' })).toContain('needs a database image');
  });
});

describe('directusDatabaseRemovalError', () => {
  const settings = { databaseImage: 'postgis/postgis:17-3.7', databaseVolume: 'database17' };
  const created = { ...settings, cacheImage: 'redis:8' };

  it.each([null, '', undefined])('keeps the settings of a service that was created with them (%p)', (databaseImage) => {
    expect(directusDatabaseRemovalError(created, { databaseImage, databaseVolume: null })).toContain('cannot be removed');
  });

  it.each([null, '', undefined])('keeps the volume as long as there is an image (%p)', (databaseVolume) => {
    for (const container of [settings, created]) {
      for (const databaseImage of ['postgis/postgis:13-3.4', settings.databaseImage]) {
        expect(directusDatabaseRemovalError(container, { databaseImage, databaseVolume })).toContain('cannot be removed');
      }
    }
  });

  it('allows an image without volume when there was none', () => {
    const image = { databaseImage: 'postgis/postgis:13-3.4', databaseVolume: null };
    expect(directusDatabaseRemovalError({}, image)).toBeUndefined();
    expect(directusDatabaseRemovalError(image, { ...image, databaseImage: 'postgis/postgis:13-3.5' })).toBeUndefined();
  });

  it('allows another version', () => {
    expect(directusDatabaseRemovalError(created, { ...settings, databaseImage: 'postgis/postgis:17-3.6' })).toBeUndefined();
  });

  it('lets a service that was moved later go back', () => {
    expect(directusDatabaseRemovalError(settings, { databaseImage: null, databaseVolume: null })).toBeUndefined();
  });

  it('accepts empty settings of a service without any', () => {
    expect(directusDatabaseRemovalError({}, { databaseImage: null, databaseVolume: null })).toBeUndefined();
  });
});

describe('getDirectus with database settings', () => {
  const projectsDir = envConfig.projectsDir;
  const container = { buildImage: '11.13.2', id: '65f000000000000000000001', url: 'cms.example.com' };
  const render = (settings: object) => getDirectus({ ...container, ...settings } as unknown as Container);
  const fixture = (name: string) =>
    readFileSync(join(__dirname, '../../modules/container/types/service/directus/fixtures', name), 'utf8');

  beforeAll(() => {
    envConfig.projectsDir = '/data/projects';
  });
  afterAll(() => {
    envConfig.projectsDir = projectsDir;
  });

  // The fixtures were written with the template before the settings existed. Never regenerate them.
  it.each([{}, { databaseImage: null, databaseVolume: null }, { env: 'DB_PASSWORD=other' }])(
    'renders a container without settings byte for byte as before (%p)',
    (settings) => {
      expect(render(settings)).toBe(fixture('compose-before-database-settings.yml'));
    },
  );

  it('renders additional networks byte for byte as before', () => {
    expect(render({ additionalNetworks: ['one', 'two'], buildImage: undefined })).toBe(
      fixture('compose-before-database-settings-networks.yml'),
    );
  });

  it('changes only image and volume of a container that was moved', () => {
    const databaseImage = `postgis/postgis:17-3.7${digest}`;
    expect(render({ databaseImage, databaseVolume: 'directusdb17', env: '  DB_PASSWORD=directus' })).toBe(
      fixture('compose-before-database-settings.yml')
        .replace('postgis/postgis:13-master', databaseImage)
        .replace(/directusDb/g, 'directusdb17'),
    );
  });

  // docker replaces variables in the compose file, two dollar signs stand for one there
  it.each([
    ['plain', 'plain'],
    ['with"quote\\and: #{}', 'with"quote\\and: #{}'],
    ['a$b', 'a$$b'],
  ])('gives the database the password %p that Directus uses', (password, expected) => {
    const compose = render({
      databaseImage: 'postgis/postgis:17-3.7',
      databaseVolume: 'database17',
      env: `DB_PASSWORD=old\n  # DB_PASSWORD=comment\n  DB_PASSWORD=${password}\r\nOTHER=1`,
    });
    expect(parse(compose).services.database.environment.POSTGRES_PASSWORD).toBe(expected);
  });

  it('never renders settings that are not valid', () => {
    expect(() => render({ databaseImage: 'x\n  privileged: true' })).toThrow('Invalid database image');
    expect(() => directusDatabase({ databaseImage: 'postgis/postgis:17-3.7', databaseVolume: '/etc' })).toThrow(
      'Invalid database volume',
    );
  });
});

describe('initialDirectusDatabase', () => {
  const draft = { status: 'DRAFT', type: 'DIRECTUS' };

  it('gives a new Directus a maintained database and cache', () => {
    const settings = initialDirectusDatabase(draft);
    expect(settings).toEqual({
      cacheImage: 'redis:8',
      databaseImage: 'postgis/postgis:17-3.7',
      databaseVolume: 'database17',
    });
    expect(directusDatabaseError(settings)).toBeUndefined();
  });

  it('keeps settings somebody entered before the first deploy', () => {
    const own = { databaseImage: 'postgis/postgis:16-3.5', databaseVolume: 'mine' };
    expect(initialDirectusDatabase({ ...draft, ...own })).toEqual({ cacheImage: 'redis:8', ...own });
    expect(initialDirectusDatabase({ ...draft, databaseImage: 'postgis/postgis:13-3.4' }).databaseVolume).toBeNull();
  });

  it.each([
    { status: 'DEPLOYED', type: 'DIRECTUS' },
    { status: 'STOPPED', type: 'DIRECTUS' },
    { lastDeployedAt: new Date(), status: 'DRAFT', type: 'DIRECTUS' },
    { status: 'DRAFT', type: 'PLAUSIBLE' },
  ])('leaves %p alone', (container) => {
    expect(initialDirectusDatabase(container)).toBeUndefined();
  });

  it('creates a random password only for a new database', () => {
    const own = { databaseImage: 'postgis/postgis:17-3.7', databaseVolume: 'database17', status: 'DRAFT' };
    expect(initialDirectusDatabasePassword(own)).toMatch(/^[0-9a-f]{48}$/);
    expect(initialDirectusDatabasePassword(own)).not.toBe(initialDirectusDatabasePassword(own));
    expect(initialDirectusDatabasePassword({ status: 'DEPLOYED' })).toBe('directus');
    expect(initialDirectusDatabasePassword({ ...own, status: 'DEPLOYED' })).toBe('directus');
  });
});
