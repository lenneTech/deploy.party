import { HttpExceptionLogFilter, TestGraphQLType, TestHelper } from '@lenne.tech/nest-server';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { PubSub } from 'graphql-subscriptions';
import * as jwt from 'jsonwebtoken';
import { Db, MongoClient, ObjectId } from 'mongodb';
import envConfig from '../src/config.env';
import { DockerService } from '../src/server/common/services/docker.service';
import { UserCreateInput } from '../src/server/modules/user/inputs/user-create.input';
import { UserService } from '../src/server/modules/user/user.service';
import { ServerModule } from '../src/server/server.module';
import { TerminalGateway } from '../src/terminal.gateway';

/**
 * SEC-64: the terminal WebSocket accepted any token whose payload named an existing user (decodeJwt, no signature,
 * no expiry) and startTerminal checked no role, so a forged token opened a shell in every container of the
 * instance. The gateway now verifies the token like the HTTP routes, requires ADMIN and makes startTerminal wait for
 * that check.
 *
 * The gateway is called with a stand-in socket. DockerService.getId is spied on: a rejected request must never reach
 * docker. The admin case uses an ObjectId no container carries, so no shell is ever started.
 */
describe('Terminal gateway requires a valid admin token (e2e, SEC-64)', () => {
  const port = 3032;
  const unknownContainerId = '000000000000000000000000';
  let app: NestExpressApplication;
  let testHelper: TestHelper;
  let connection: MongoClient;
  let db: Db;
  const created: string[] = [];
  let userService: UserService;
  let gateway: TerminalGateway;
  let getId: jest.SpyInstance;
  let adminToken: string;
  let maintainerToken: string;
  let viewerToken: string;

  async function createUserAndSignIn(roles: string[]): Promise<string> {
    const password = Math.random().toString(36).substring(7);
    const email = `sec64-${password}@testuser.com`;
    const user = await userService.create(UserCreateInput.map({ email, password, firstName: 'Sec64' }), { force: true });
    created.push(user.id);
    await db.collection('users').updateOne({ _id: new ObjectId(user.id) }, { $set: { verified: true, roles } });
    const signIn: any = await testHelper.graphQl({
      name: 'signIn',
      type: TestGraphQLType.MUTATION,
      arguments: { input: { email, password } },
      fields: ['token'],
    });
    return signIn.token;
  }

  function socket(authorization?: string) {
    return {
      id: 'sec64-test',
      data: {},
      handshake: { headers: authorization ? { authorization } : {} },
      emit: jest.fn(),
      disconnect: jest.fn(),
      on: jest.fn(),
    } as any;
  }

  /** Re-signs the payload of a real admin token, optionally with another secret or another expiry. */
  function resign(secret: string, expiresIn: number): string {
    const { exp, iat, ...payload } = jwt.decode(adminToken) as any;
    return jwt.sign(payload, secret, { expiresIn });
  }

  async function expectRejected(authorization?: string) {
    const client = socket(authorization);
    await gateway.handleConnection(client);
    expect(client.disconnect).toHaveBeenCalled();

    const early = socket(authorization);
    // Like the app: startTerminal arrives while handleConnection is still running.
    const connecting = gateway.handleConnection(early);
    await gateway.handleStartTerminal(early, { containerId: unknownContainerId });
    await connecting;
    expect(early.emit).toHaveBeenCalledWith('terminalError', 'Unauthorized');
    expect(early.emit).not.toHaveBeenCalledWith('terminalStarted');
    expect(getId).not.toHaveBeenCalled();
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
    gateway = moduleFixture.get(TerminalGateway);
    // Spy on the gateway's own DockerService: other modules hold further instances of it.
    const dockerService: DockerService = (gateway as any).dockerService;
    expect(dockerService).toBeInstanceOf(DockerService);
    getId = jest.spyOn(dockerService, 'getId');
    adminToken = await createUserAndSignIn(['admin']);
    maintainerToken = await createUserAndSignIn(['maintainer']);
    viewerToken = await createUserAndSignIn(['viewer']);
  });

  beforeEach(() => {
    getId.mockClear();
  });

  afterAll(async () => {
    if (db && created.length) {
      await db.collection('users').deleteMany({ _id: { $in: created.map((id) => new ObjectId(id)) } });
    }
    await connection?.close();
    await app?.close();
  });

  it('rejects a connection without a token', async () => {
    await expectRejected();
  });

  it('rejects a token signed with a foreign secret', async () => {
    await expectRejected(`Bearer ${resign('not-the-secret-of-this-instance', 3600)}`);
  });

  it('rejects an unsigned token (alg none)', async () => {
    const { exp, iat, ...payload } = jwt.decode(adminToken) as any;
    await expectRejected(`Bearer ${jwt.sign(payload, '', { algorithm: 'none' })}`);
  });

  it('rejects an expired token with a valid signature', async () => {
    await expectRejected(`Bearer ${resign(envConfig.jwt.secret as string, -60)}`);
  });

  it('rejects a maintainer', async () => {
    await expectRejected(`Bearer ${maintainerToken}`);
  });

  it('rejects a viewer', async () => {
    await expectRejected(`Bearer ${viewerToken}`);
  });

  // validateUser binds the token to its session: after sign-out (the app calls logout) the token must stop working,
  // even though its signature and expiry are still valid. A fresh admin keeps the shared adminToken alive.
  it('rejects the token of a signed-out session', async () => {
    const token = await createUserAndSignIn(['admin']);
    const before = socket(`Bearer ${token}`);
    await gateway.handleConnection(before);
    expect(before.disconnect).not.toHaveBeenCalled();

    const loggedOut = await testHelper.graphQl({ name: 'logout', type: TestGraphQLType.MUTATION }, { token });
    expect(loggedOut).toBe(true);

    await expectRejected(`Bearer ${token}`);
  });

  it('lets an admin through and refuses an invalid container ID before docker', async () => {
    const client = socket(`Bearer ${adminToken}`);
    await gateway.handleConnection(client);
    expect(client.disconnect).not.toHaveBeenCalled();

    await gateway.handleStartTerminal(client, { containerId: '--all' });
    expect(client.emit).toHaveBeenCalledWith('terminalError', 'Invalid container');
    expect(getId).not.toHaveBeenCalled();
  });

  it('lets an admin through to the container lookup, unknown container ends there', async () => {
    const client = socket(`Bearer ${adminToken}`);
    const connecting = gateway.handleConnection(client);
    await gateway.handleStartTerminal(client, { containerId: unknownContainerId });
    await connecting;
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(getId).toHaveBeenCalledWith(unknownContainerId);
    expect(client.emit).toHaveBeenCalledWith('terminalError', 'Container not found');
    expect(client.emit).not.toHaveBeenCalledWith('terminalStarted');
  });
});
