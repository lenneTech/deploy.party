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
 * SEC-57: the REST routes of ProjectController and BackupController had no @Roles. The global RolesGuard of
 * nest-server lets a route without roles through without a token, so anyone who knew an ID could read a project
 * template (env, basicAuth, customDockerfile), download a fresh database dump or restore one with --drop.
 *
 * The IDs below do not exist: a request that gets past the guard ends in the service with 404 or an error, it
 * never creates or restores a dump.
 */
describe('REST routes require a role (e2e, SEC-57)', () => {
  const port = 3031;
  const unknownId = '000000000000000000000000';
  let app: NestExpressApplication;
  let testHelper: TestHelper;
  let connection: MongoClient;
  let db: Db;
  const created: string[] = [];
  let userService: UserService;
  let userToken: string;
  let viewerToken: string;
  let maintainerToken: string;
  let adminToken: string;

  const routes: { method: 'GET' | 'POST'; path: string; label: string }[] = [
    { method: 'GET', path: `/project/${unknownId}/download-template`, label: 'GET /project/:id/download-template' },
    { method: 'POST', path: '/project/upload-template', label: 'POST /project/upload-template' },
    { method: 'GET', path: `/backup/download/${unknownId}`, label: 'GET /backup/download/:id' },
    { method: 'POST', path: `/backup/upload/${unknownId}`, label: 'POST /backup/upload/:id' },
  ];

  // signUp is disabled in deploy.party (ADMIN only), so the users are created through the service.
  async function createUserAndSignIn(roles: string[]): Promise<string> {
    const password = Math.random().toString(36).substring(7);
    const email = `sec57-${password}@testuser.com`;
    const user = await userService.create(UserCreateInput.map({ email, password, firstName: 'Sec57' }), { force: true });
    created.push(user.id);
    await db
      .collection('users')
      .updateOne({ _id: new ObjectId(user.id) }, { $set: { verified: true, roles } });
    const signIn: any = await testHelper.graphQl({
      name: 'signIn',
      type: TestGraphQLType.MUTATION,
      arguments: { input: { email, password } },
      fields: ['token'],
    });
    return signIn.token;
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
    db = await connection.db();
    userService = moduleFixture.get(UserService);
    userToken = await createUserAndSignIn([]);
    viewerToken = await createUserAndSignIn(['viewer']);
    maintainerToken = await createUserAndSignIn(['maintainer']);
    adminToken = await createUserAndSignIn(['admin']);
  });

  afterAll(async () => {
    if (db && created.length) {
      await db.collection('users').deleteMany({ _id: { $in: created.map((id) => new ObjectId(id)) } });
    }
    await connection?.close();
    await app?.close();
  });

  for (const route of routes) {
    it(`${route.label} without token is rejected with 401`, async () => {
      await testHelper.rest(route.path, { method: route.method, statusCode: 401 });
    });

    it(`${route.label} as signed-in user without ADMIN is rejected with 401`, async () => {
      await testHelper.rest(route.path, { method: route.method, statusCode: 401, token: userToken });
    });
  }

  it('GET /project/:id/download-template as viewer is rejected with 401', async () => {
    await testHelper.rest(routes[0].path, { method: 'GET', statusCode: 401, token: viewerToken });
  });

  // The UI shows the template download to owner and maintainer, so they keep it (unknown ID: 404 from the service).
  it('GET /project/:id/download-template as maintainer passes the guard', async () => {
    await testHelper.rest(routes[0].path, { method: 'GET', statusCode: 404, token: maintainerToken });
  });

  for (const route of routes.slice(1)) {
    it(`${route.label} as maintainer is rejected with 401`, async () => {
      await testHelper.rest(route.path, { method: route.method, statusCode: 401, token: maintainerToken });
    });
  }

  it('GET /project/:id/download-template as ADMIN passes the guard (unknown ID: 404 from the service)', async () => {
    await testHelper.rest(routes[0].path, { method: 'GET', statusCode: 404, token: adminToken });
  });
});
