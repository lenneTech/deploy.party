import { HttpExceptionLogFilter, TestGraphQLType, TestHelper } from '@lenne.tech/nest-server';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { PubSub } from 'graphql-subscriptions';
import { Db, MongoClient, ObjectId } from 'mongodb';
import envConfig from '../src/config.env';
import { UserCreateInput } from '../src/server/modules/user/inputs/user-create.input';
import { UserService } from '../src/server/modules/user/user.service';
import { ServerModule } from '../src/server/server.module';

/**
 * SEC-61: every signed-in user could read env, Basic Auth and the configuration files of all containers, and through
 * the references of a container the token of its Git source and the password of its registry.
 */
describe('Secret fields are visible for the roles that need them only (e2e, SEC-61)', () => {
  const port = 3033;
  const ids = {
    build: new ObjectId(),
    container: new ObjectId(),
    project: new ObjectId(),
    registry: new ObjectId(),
    source: new ObjectId(),
    team: new ObjectId(),
  };
  const configFields = ['env', 'customDockerfile', 'customDockerCompose', 'customImageCommands'];
  const container = `id name env customDockerfile customDockerCompose customImageCommands basicAuth { username pw } lastBuild { log }
    source { id token webhookSecret } registry { name username pw }`;
  const queries: Record<string, string> = {
    findAndCountContainers: `{ findAndCountContainers(filter: {singleFilter: {field: "name", operator: EQ, value: "sec61"}}) { items { ${container} } } }`,
    findBuilds: `{ findBuilds(filter: {singleFilter: {field: "container", operator: EQ, value: "${ids.container}", isReference: true}}) { log container { ${container} } } }`,
    findBuildsForContainer: `{ findBuildsForContainer(containerId: "${ids.container}") { log container { ${container} } } }`,
    findContainers: `{ findContainers(filter: {singleFilter: {field: "name", operator: EQ, value: "sec61"}}) { ${container} } }`,
    findProjects: `{ findProjects { name containers { ${container} } } }`,
    getBuild: `{ getBuild(id: "${ids.build}") { log container { ${container} } } }`,
    getContainer: `{ getContainer(id: "${ids.container}") { ${container} } }`,
    getProject: `{ getProject(id: "${ids.project}") { name containers { ${container} } } }`,
    getTeam: `{ getTeam(id: "${ids.team}") { registries { name username pw } projects { containers { ${container} } } } }`,
  };

  let app: NestExpressApplication;
  let testHelper: TestHelper;
  let connection: MongoClient;
  let db: Db;
  let userService: UserService;
  const users: Record<string, { id: string; token: string }> = {};

  async function createUserAndSignIn(role: string) {
    const password = Math.random().toString(36).substring(7);
    const email = `sec61-${password}@testuser.com`;
    const user = await userService.create(UserCreateInput.map({ email, password, firstName: 'Sec61' }), { force: true });
    await db
      .collection('users')
      .updateOne(
        { _id: new ObjectId(user.id) },
        { $set: { roles: role === 'none' ? [] : [role], team: ids.team, verified: true } },
      );
    const signIn: any = await testHelper.graphQl({
      name: 'signIn',
      type: TestGraphQLType.MUTATION,
      arguments: { input: { email, password } },
      fields: ['token'],
    });
    users[role] = { id: user.id, token: signIn.token };
  }

  async function run(query: string, role: string): Promise<any> {
    const response = await fetch(`http://127.0.0.1:${port}/graphql`, {
      body: JSON.stringify({ query }),
      headers: { Authorization: `Bearer ${users[role].token}`, 'Content-Type': 'application/json' },
      method: 'POST',
    });
    return response.json();
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [ServerModule],
      providers: [UserService, { provide: 'PUB_SUB', useValue: new PubSub() }],
    }).compile();
    app = moduleFixture.createNestApplication<NestExpressApplication>();
    app.useGlobalFilters(new HttpExceptionLogFilter());
    app.setBaseViewsDir(envConfig.templates.path);
    app.setViewEngine(envConfig.templates.engine);
    await app.init();
    testHelper = new TestHelper(app, 'ws://127.0.0.1:' + port + '/graphql');
    await app.listen(port, '127.0.0.1');
    connection = await MongoClient.connect(envConfig.mongoose.uri);
    db = connection.db();
    userService = moduleFixture.get(UserService);

    await db.collection('sources').insertOne({
      _id: ids.source, name: 'sec61', token: 'SECRET-token', type: 'GITLAB', url: 'x', webhookSecret: 'SECRET-webhook',
    });
    await db.collection('registries').insertOne({
      _id: ids.registry, name: 'sec61', pw: 'SECRET-registry', url: 'x', username: 'SECRET-registry-user',
    });
    await db.collection('containers').insertOne({
      _id: ids.container,
      basicAuth: { pw: 'SECRET-pw', username: 'SECRET-user' },
      kind: 'APPLICATION',
      name: 'sec61',
      registry: ids.registry,
      source: ids.source,
      lastBuild: ids.build,
      status: 'DRAFT',
      ...Object.fromEntries(configFields.map((field) => [field, `SECRET-${field}`])),
    });
    await db.collection('builds').insertOne({ _id: ids.build, container: ids.container, log: ['RUN echo SECRET-log'], status: 'SUCCESS' });
    await db.collection('projects').insertOne({ _id: ids.project, containers: [ids.container], name: 'sec61', subscribers: [] });
    await db.collection('teams').insertOne({
      _id: ids.team, name: 'sec61', projects: [ids.project], registries: [ids.registry],
    });
    for (const role of ['none', 'viewer', 'maintainer', 'owner', 'admin']) {
      await createUserAndSignIn(role);
    }
  });

  afterAll(async () => {
    if (db) {
      for (const [collection, id] of [
        ['builds', ids.build], ['containers', ids.container], ['projects', ids.project], ['registries', ids.registry],
        ['sources', ids.source], ['teams', ids.team],
      ] as [string, ObjectId][]) {
        await db.collection(collection).deleteOne({ _id: id });
      }
      await db
        .collection('users')
        .deleteMany({ _id: { $in: Object.values(users).map((user) => new ObjectId(user.id)) } });
    }
    await connection?.close();
    await app?.close();
  });

  for (const [name, query] of Object.entries(queries)) {
    it.each(['none', 'viewer'])(`${name} returns no secret to %s`, async (role) => {
      const result = await run(query, role);
      expect(result.errors).toBeUndefined();
      expect(JSON.stringify(result)).toContain(ids.container.toString());
      expect(JSON.stringify(result)).not.toContain('SECRET');
    });
  }

  it.each(['maintainer', 'owner'])('%s sees the container configuration, but no credentials of source and registry', async (role) => {
    const result = await run(queries.getContainer, role);
    const data = result.data.getContainer;
    for (const field of configFields) {
      expect(data[field]).toBe(`SECRET-${field}`);
    }
    expect(data.basicAuth).toEqual({ pw: 'SECRET-pw', username: 'SECRET-user' });
    expect((await run(queries.getBuild, role)).data.getBuild.log).toEqual(['RUN echo SECRET-log']);
    expect(JSON.stringify([data.source, data.registry])).not.toContain('SECRET');
  });

  it('admin sees everything', async () => {
    const data = (await run(queries.getContainer, 'admin')).data.getContainer;
    expect(data.env).toBe('SECRET-env');
    expect(data.basicAuth.pw).toBe('SECRET-pw');
    const team = (await run(queries.getTeam, 'admin')).data.getTeam;
    expect(team.registries[0]).toMatchObject({ pw: 'SECRET-registry', username: 'SECRET-registry-user' });
  });

  describe('a hidden value cannot be guessed through the hits of a filter', () => {
    const attempts: Record<string, string> = {
      'a filter on env': '(filter: {singleFilter: {field: "env", operator: REGEX, value: "^SECRET"}})',
      'a filter on basicAuth.pw': '(filter: {singleFilter: {field: "basicAuth.pw", operator: REGEX, value: "^S"}})',
      'a nested filter':
        '(filter: {combinedFilter: {logicalOperator: AND, filters: [{singleFilter: {field: "env", operator: REGEX, value: "^S"}}]}})',
      'an operator as field name': '(filter: {singleFilter: {field: "$where", operator: EQ, value: "this.env != null"}})',
      'sorting by env': '(sort: [{field: "env", order: ASC}])',
    };
    for (const [label, args] of Object.entries(attempts)) {
      it(`${label} is refused for a viewer`, async () => {
        const list = await run(`{ findContainers${args} { id } }`, 'viewer');
        expect(list.errors?.[0]?.message).toContain('not allowed');
        const count = await run(`{ findAndCountContainers${args} { totalCount } }`, 'viewer');
        expect(count.errors?.[0]?.message).toContain('not allowed');
      });
    }
  });

  it('a viewer can neither filter builds by their log nor start a build', async () => {
    const filter = '(filter: {singleFilter: {field: "log", operator: REGEX, value: "SECRET"}})';
    const list = await run(`{ findBuilds${filter} { id } }`, 'viewer');
    expect(list.errors?.[0]?.message).toContain('not allowed');

    const build = await run(`mutation { createBuild(input: {container: "${ids.container}"}) { id } }`, 'viewer');
    expect(build.errors?.[0]?.message).toContain('Missing role');
    expect(await db.collection('builds').countDocuments({ container: ids.container })).toBe(1);
  });

  it.each(['none', 'viewer', 'maintainer', 'owner'])('%s cannot change its own role or team', async (role) => {
    const { id } = users[role];
    const collection = db.collection('users');
    const before = await collection.findOne({ _id: new ObjectId(id) });
    for (const input of ['roles: ["admin"]', `team: "${new ObjectId()}"`]) {
      const result = await run(`mutation { updateUser(id: "${id}", input: { ${input} }) { id } }`, role);
      expect(result.errors?.[0]?.message).toContain('no access rights');
    }
    const after = await collection.findOne({ _id: new ObjectId(id) });
    expect([after.roles, after.team]).toEqual([before.roles, before.team]);
  });

  it('a viewer still changes its own name, an admin still changes roles', async () => {
    const { id } = users.viewer;
    const own = await run(`mutation { updateUser(id: "${id}", input: { firstName: "Neu" }) { firstName } }`, 'viewer');
    expect(own.data.updateUser.firstName).toBe('Neu');
    const byAdmin = await run(`mutation { updateUser(id: "${id}", input: { roles: ["owner"] }) { roles } }`, 'admin');
    expect(byAdmin.data.updateUser.roles).toEqual(['owner']);
  });
});
