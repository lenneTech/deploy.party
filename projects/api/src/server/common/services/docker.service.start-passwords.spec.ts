jest.mock('execa', () => ({ execa: jest.fn().mockResolvedValue({}) }));
jest.mock('../../modules/build/build.service', () => ({ BuildService: class BuildService {} }));
jest.mock('../../modules/container/container.service', () => ({ ContainerService: class ContainerService {} }));

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import envConfig from '../../../config.env';
import { ServiceType } from '../../modules/container/enums/service-type.enum';
import { DockerService } from './docker.service';

describe('DockerService start passwords of service templates', () => {
  const projectsDir = envConfig.projectsDir;
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'start-passwords-'));
    envConfig.projectsDir = dir;
  });

  afterEach(() => {
    envConfig.projectsDir = projectsDir;
    rmSync(dir, { force: true, recursive: true });
  });

  /** Creates the compose file like a first deploy does and returns the container and the stored env. */
  async function create(type: ServiceType, env?: null | string, settings = {}) {
    const containerService = { getProjectNetwork: jest.fn(), updateForce: jest.fn() };
    const service = new DockerService(null, containerService as any, null);
    jest.spyOn(service, 'getPath').mockReturnValue(dir);
    jest.spyOn(service, 'createEnvFile').mockResolvedValue(undefined);
    const container = { env, id: 'abc', kind: 'SERVICE', type, url: 'service.example.com', ...settings } as any;
    await service.createDockerComposeFile(container);
    return { container, updateForce: containerService.updateForce };
  }

  const value = (env: string, name: string) => env.match(new RegExp(`^\\s*${name}=(.*)$`, 'm'))?.[1];

  // [type, variable, value every installation got before]
  const passwords: [ServiceType, string, string][] = [
    [ServiceType.DIRECTUS, 'ADMIN_PASSWORD', 'd1r3ctu5'],
    [ServiceType.CHOUSE_UI, 'RBAC_ADMIN_PASSWORD', 'admin123!'],
    [ServiceType.MONGO_EXPRESS, 'ME_CONFIG_BASICAUTH_PASSWORD', 'PASSWORD'],
  ];

  it.each(passwords)('%s gets its own random %s on every installation', async (type, name, old) => {
    const first = await create(type);
    const second = await create(type);
    const password = value(first.container.env, name);

    expect(first.container.env).not.toContain(`${name}=${old}`);
    expect(password).toMatch(/^[0-9a-f]{32}$/);
    expect(password).not.toBe(value(second.container.env, name));
    expect(first.updateForce).toHaveBeenCalledWith('abc', { env: first.container.env });
  });

  it.each(passwords)('%s keeps the env of an existing installation (%s)', async (type, name, old) => {
    const env = `${name}=${old}`;
    const { container, updateForce } = await create(type, env);

    expect(container.env).toBe(env);
    expect(updateForce).not.toHaveBeenCalled();
  });

  // chouse-ui refuses to start in production without the salt
  it('CHouse UI gets an encryption salt', async () => {
    const { container } = await create(ServiceType.CHOUSE_UI);

    expect(value(container.env, 'RBAC_ENCRYPTION_SALT')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('Directus gets KEY and SECRET from a cryptographic source', async () => {
    const random = jest.spyOn(Math, 'random');
    const { container } = await create(ServiceType.DIRECTUS);

    expect(value(container.env, 'KEY')).toMatch(/^[0-9a-f]{64}$/);
    expect(value(container.env, 'SECRET')).toMatch(/^[0-9a-f]{64}$/);
    expect(value(container.env, 'KEY')).not.toBe(value(container.env, 'SECRET'));
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });

  // directus reads ADMIN_PASSWORD only for an empty database, so a new value would lock the admin out
  it.each([null, ''])('Directus keeps its credentials when a deployed service loses its env (%p)', async (env) => {
    const first = await create(ServiceType.DIRECTUS);
    writeFileSync(join(dir, '.env'), first.container.env);
    const { container, updateForce } = await create(ServiceType.DIRECTUS, env);

    for (const name of ['ADMIN_PASSWORD', 'KEY', 'SECRET']) {
      expect(value(container.env, name)).toBe(value(first.container.env, name));
    }
    expect(updateForce).toHaveBeenCalledWith('abc', { env: container.env });
  });

  const newDatabase = { databaseImage: 'postgis/postgis:17-3.7', databaseVolume: 'database17', status: 'DRAFT' };

  it('Directus with a new database gets a random password, and the database gets the same', async () => {
    const { container } = await create(ServiceType.DIRECTUS, undefined, newDatabase);
    const password = value(container.env, 'DB_PASSWORD');

    expect(password).toMatch(/^[0-9a-f]{48}$/);
    expect(readFileSync(join(dir, 'docker-compose.yml'), 'utf8')).toContain(`POSTGRES_PASSWORD: "${password}"`);
  });

  it('Directus keeps the password of its database when the env is lost', async () => {
    const first = await create(ServiceType.DIRECTUS, undefined, newDatabase);
    writeFileSync(join(dir, '.env'), first.container.env);
    const { container } = await create(ServiceType.DIRECTUS, null, { ...newDatabase, status: 'DEPLOYED' });

    expect(value(container.env, 'DB_PASSWORD')).toBe(value(first.container.env, 'DB_PASSWORD'));
  });

  it('Directus without database settings keeps the previous password', async () => {
    const { container } = await create(ServiceType.DIRECTUS);

    expect(value(container.env, 'DB_PASSWORD')).toBe('directus');
  });
});
