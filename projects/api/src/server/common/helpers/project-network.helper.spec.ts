import { parse } from 'yaml';
import { Container } from '../../modules/container/container.model';
import { getNodeCompose } from '../../modules/container/types/container/compose/node';
import { getStaticCompose } from '../../modules/container/types/container/compose/static';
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
import { classifyComposeDrift } from './build-files-drift.helper';
import { projectNetworkName, startsIsolated, withoutProjectNetwork, withProjectNetwork } from './project-network.helper';

const network = projectNetworkName('65a598251e65aadacb11f7c4');
const container = {
  additionalNetworks: ['extra'],
  basicAuth: {},
  buildImage: 'mongo:8',
  env: 'A=1',
  id: '65aade6c225c319dd6340ad6',
  name: 'db',
  port: '3000',
  registry: { url: 'https://localhost:5000' },
  repositoryUrl: 'https://example.com/a/b',
  url: 'a.example.com',
} as unknown as Container;

const templates: [string, () => Promise<string> | string][] = [
  ['NODE', () => getNodeCompose(container)],
  ['STATIC', () => getStaticCompose(container)],
  ['MONGO', () => getMongoCompose(container)],
  ['MARIA_DB', () => getMariaDBCompose(container)],
  ['ADMINER', () => getAdminer(container)],
  ['CHOUSE_UI', () => getChouseUi(container)],
  ['CLICKHOUSE_UI', () => getClickhouseUi(container)],
  ['DIRECTUS', () => getDirectus(container)],
  ['MONGO_EXPRESS', () => getMongoExpress(container)],
  ['PLAUSIBLE', () => getPlausible(container, '/data')],
  ['REDIS_UI', () => getRedisUi(container)],
  ['ROCKET_ADMIN', () => getRocketAdmin(container)],
];

/** Services per network, as docker reads the file. */
function members(compose: string): Record<string, string[]> {
  const file = parse(compose);
  const result: Record<string, string[]> = Object.fromEntries(Object.keys(file.networks).map((name) => [name, []]));
  for (const [service, { networks = [] }] of Object.entries<any>(file.services)) {
    for (const name of networks) {
      (result[name] ??= []).push(service);
    }
  }
  return result;
}

describe('withProjectNetwork', () => {
  it.each(templates)('%s joins the network of the project where it joins the shared one', async (_, render) => {
    const before = members(await render());
    const compose = withProjectNetwork(await render(), network);
    expect(before['deploy-party'].length).toBeGreaterThan(0);
    expect(members(compose)).toEqual({ ...before, [network]: before['deploy-party'] });
    expect(parse(compose).networks[network]).toEqual({ external: true });
    expect(withoutProjectNetwork(compose)).toBe(await render());
  });

  it.each(templates.slice(2, 4))('an isolated %s joins nothing else', async (_, render) => {
    const joined = members(withProjectNetwork(await render(), network, true));
    expect(Object.keys(joined)).toEqual([network]);
    expect(joined[network]).toHaveLength(1);
  });

  it('changes a file that already joins the network no more', async () => {
    const joined = withProjectNetwork(await getNodeCompose(container), network);
    expect(withProjectNetwork(joined, network)).toBe(joined);
  });

  it('leaves a file without the shared network alone', () => {
    const compose = 'networks:\n  own:\nservices:\n  a:\n    image: b\n';
    expect(withProjectNetwork(compose, network)).toBe(compose);
  });

  it('is an expected change in the drift check', async () => {
    const disk = await getNodeCompose(container);
    expect(classifyComposeDrift(disk, withProjectNetwork(disk, network), false)).toMatchObject({
      kind: 'expected',
      notes: ['network of the project added'],
    });
    const edited = disk.replace('restart: unless-stopped', 'restart: always');
    expect(classifyComposeDrift(edited, withProjectNetwork(disk, network), false).kind).toBe('other');
  });
});

describe('startsIsolated', () => {
  const database = { kind: 'DATABASE', status: 'DRAFT', type: 'MONGO' };

  it('is true only for a database that was never deployed', () => {
    expect(startsIsolated(database)).toBe(true);
    expect(startsIsolated({ ...database, type: 'MARIA_DB' })).toBe(true);
    expect(startsIsolated({ ...database, lastDeployedAt: new Date() })).toBe(false);
    // Older containers without lastDeployedAt
    expect(startsIsolated({ ...database, status: 'DEPLOYED' })).toBe(false);
    expect(startsIsolated({ ...database, status: 'STOPPED' })).toBe(false);
    expect(startsIsolated({ ...database, type: 'CUSTOM' })).toBe(false);
    expect(startsIsolated({ kind: 'SERVICE', status: 'DRAFT', type: 'DIRECTUS' })).toBe(false);
  });
});
