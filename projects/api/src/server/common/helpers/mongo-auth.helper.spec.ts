import { execFileSync } from 'child_process';
import { initialMongoCredentials, MONGO_AUTH_ARGS, removesMongoCredentials } from './mongo-auth.helper';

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
  const deployed = { ...mongo, basicAuth, lastDeployedAt: new Date() };

  it('refuses to open a deployed database', () => {
    expect(removesMongoCredentials(deployed, { basicAuth: { pw: null, username: null } })).toBe(true);
    expect(removesMongoCredentials(deployed, { basicAuth: null })).toBe(true);
  });

  it('allows every other change', () => {
    expect(removesMongoCredentials(deployed, {})).toBe(false);
    expect(removesMongoCredentials(deployed, { basicAuth: { pw: 'new', username: 'root' } })).toBe(false);
    expect(removesMongoCredentials({ ...mongo, basicAuth }, { basicAuth: { pw: null, username: null } })).toBe(false);
    expect(removesMongoCredentials({ ...mongo, lastDeployedAt: new Date() }, { basicAuth: { pw: null, username: null } })).toBe(false);
    expect(removesMongoCredentials({ basicAuth, kind: 'APPLICATION', lastDeployedAt: new Date() }, { basicAuth: null })).toBe(false);
  });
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
