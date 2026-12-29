import { HttpExceptionLogFilter, TestGraphQLType, TestHelper } from '@lenne.tech/nest-server';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { PubSub } from 'graphql-subscriptions';
import { Db, MongoClient, ObjectId } from 'mongodb';
import * as request from 'supertest';
import envConfig from '../src/config.env';
import { UserCreateInput } from '../src/server/modules/user/inputs/user-create.input';
import { UserService } from '../src/server/modules/user/user.service';
import { ServerModule } from '../src/server/server.module';

/**
 * Uploads through the real storage in the database: the file comes back unchanged and can be deleted.
 */
describe('File upload via REST (e2e)', () => {
  let app: NestExpressApplication;
  let connection: MongoClient;
  let db: Db;
  let token: string;
  let userId: string;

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
    connection = await MongoClient.connect(envConfig.mongoose.uri);
    db = connection.db();

    const password = Math.random().toString(36).substring(7);
    const email = `upload-${password}@testuser.com`;
    const user = await moduleFixture
      .get(UserService)
      .create(UserCreateInput.map({ email, password, firstName: 'Upload' }), { force: true });
    userId = user.id;
    await db
      .collection('users')
      .updateOne({ _id: new ObjectId(userId) }, { $set: { roles: ['admin'], verified: true } });
    const signIn: any = await new TestHelper(app).graphQl({
      name: 'signIn',
      type: TestGraphQLType.MUTATION,
      arguments: { input: { email, password } },
      fields: ['token'],
    });
    token = signIn.token;
  });

  afterAll(async () => {
    if (userId) {
      await db.collection('users').deleteOne({ _id: new ObjectId(userId) });
    }
    await connection?.close();
    await app?.close();
  });

  it('stores, returns and deletes a file', async () => {
    const server = app.getHttpServer();
    const upload = await request(server)
      .post('/files/upload')
      .auth(token, { type: 'bearer' })
      .attach('file', Buffer.from('content of the file'), 'upload.txt');
    expect(upload.status).toBe(201);
    expect(upload.body.filename).toBe('upload.txt');

    const download = await request(server).get(`/files/${upload.body.id}`).auth(token, { type: 'bearer' }).responseType('blob');
    expect(download.status).toBe(200);
    expect(download.body.toString()).toBe('content of the file');

    const removed = await request(server).delete(`/files/${upload.body.id}`).auth(token, { type: 'bearer' });
    expect(removed.body.id).toBe(upload.body.id);
  });
});
