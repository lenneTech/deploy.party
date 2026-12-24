import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { initialMongoCredentials, keepMongoUsersScript, MONGO_AUTH_ARGS, removesMongoCredentials } from './mongo-auth.helper';

const mongo = { kind: 'DATABASE', status: 'DRAFT', type: 'MONGO' };
const basicAuth = { pw: 'secret', username: 'root' };

describe('initialMongoCredentials', () => {
  it('creates credentials for the first deploy, new ones each time', () => {
    const first = initialMongoCredentials(mongo);
    expect(first).toEqual({ pw: expect.stringMatching(/^[0-9a-f]{48}$/), username: 'root' });
    expect(initialMongoCredentials(mongo).pw).not.toBe(first.pw);
  });

  it.each([
    ['empty credentials from the form', { ...mongo, basicAuth: { pw: null, username: null } }],
    ['a username without password', { ...mongo, basicAuth: { pw: '', username: 'root' } }],
  ])('replaces %s', (_, container) => expect(initialMongoCredentials(container)?.pw).toBeTruthy());

  it.each([
    ['a database that was deployed before', { ...mongo, lastDeployedAt: new Date() }],
    ['a running database without lastDeployedAt', { ...mongo, status: 'DEPLOYED' }],
    ['own credentials', { ...mongo, basicAuth }],
    ['MariaDB', { kind: 'DATABASE', type: 'MARIA_DB' }],
    ['an application', { kind: 'APPLICATION', type: 'NODE' }],
  ])('leaves %s alone', (_, container) => expect(initialMongoCredentials(container)).toBeUndefined());
});

describe('removesMongoCredentials', () => {
  // Started with a login on the first deploy
  const started = { ...mongo, basicAuth, isolated: true, status: 'DEPLOYED' };
  const empty = { basicAuth: { pw: null, username: null } };

  it('refuses to open a database that started with a login', () => {
    expect(removesMongoCredentials(started, empty)).toBe(true);
    expect(removesMongoCredentials(started, { basicAuth: null })).toBe(true);
  });

  it('allows every other change', () => {
    expect(removesMongoCredentials(started, {})).toBe(false);
    expect(removesMongoCredentials(started, { basicAuth: { pw: 'new', username: 'root' } })).toBe(false);
    expect(removesMongoCredentials({ ...mongo, basicAuth }, empty)).toBe(false);
    expect(removesMongoCredentials({ basicAuth, isolated: true, kind: 'APPLICATION' }, empty)).toBe(false);
  });

  it('lets an older database go back when auth was switched on by mistake', () => {
    expect(removesMongoCredentials({ ...started, isolated: undefined }, empty)).toBe(false);
  });
});

describe('keepMongoUsersScript', () => {
  const run = (env: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), 'dump-'));
    try {
      mkdirSync(join(dir, 'admin'));
      mkdirSync(join(dir, 'shop'));
      for (const file of ['admin/system.users.bson', 'admin/system.users.metadata.json', 'admin/system.roles.bson', 'shop/system.users.bson', 'shop/orders.bson']) {
        writeFileSync(join(dir, file), '');
      }
      execFileSync('sh', ['-c', keepMongoUsersScript(dir)], { env: { PATH: process.env.PATH, ...env } });
      return [...readdirSync(join(dir, 'admin')), ...readdirSync(join(dir, 'shop')).map((file) => `shop/${file}`)].sort();
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  };

  it('drops only the users and roles of the server when the container has a login', () => {
    expect(run({ MONGO_INITDB_ROOT_USERNAME: 'root' })).toEqual(['shop/orders.bson', 'shop/system.users.bson']);
  });

  it('keeps the dump complete without a login', () => expect(run({})).toHaveLength(5));
});

describe('MONGO_AUTH_ARGS', () => {
  const args = (env: Record<string, string>) =>
    execFileSync('sh', ['-c', `for a in ${MONGO_AUTH_ARGS} --out=/tmp/x; do echo "$a"; done`], { encoding: 'utf8', env })
      .trim()
      .split('\n');

  it('adds the login of the container and keeps special characters', () => {
    expect(args({ MONGO_INITDB_ROOT_PASSWORD: 'a b$c"d*', MONGO_INITDB_ROOT_USERNAME: 'root' })).toEqual([
      '--username=root',
      '--password=a b$c"d*',
      '--authenticationDatabase=admin',
      '--out=/tmp/x',
    ]);
  });

  it('adds nothing without a login', () => expect(args({})).toEqual(['--out=/tmp/x']));
});
