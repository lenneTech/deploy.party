import { HttpExceptionLogFilter, TestGraphQLType, TestHelper } from '@lenne.tech/nest-server';
import { NestExpressApplication } from '@nestjs/platform-express';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test, TestingModule } from '@nestjs/testing';
import { PubSub } from 'graphql-subscriptions';
import { Db, MongoClient, ObjectId } from 'mongodb';
import envConfig from '../src/config.env';
import { UserCreateInput } from '../src/server/modules/user/inputs/user-create.input';
import { UserService } from '../src/server/modules/user/user.service';
import { ServerModule } from '../src/server/server.module';
// After the server module: the models import each other and load only in this order
import { BackupService } from '../src/server/modules/backup/backup.service';

/**
 * A new backup ran only after it was changed or the API was restarted, and a deleted one ran on until the restart.
 */
describe('Schedule of a backup (e2e)', () => {
  const port = 3035;
  const container = new ObjectId();

  let app: NestExpressApplication;
  let connection: MongoClient;
  let db: Db;
  let registry: SchedulerRegistry;
  let token: string;
  let userId: string;

  async function run(query: string): Promise<any> {
    const response = await fetch(`http://127.0.0.1:${port}/graphql`, {
      body: JSON.stringify({ query }),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      method: 'POST',
    });
    return response.json();
  }

  const create = (cronExpression: string, fields = 'id') =>
    run(`mutation { createBackup(input: {
      active: true, bucket: "bucket", container: "${container}", cronExpression: "${cronExpression}", host: "https://s3.example.test",
      key: "S3KEYID", region: "eu-central-1", secret: "S3SECRET", type: DATABASE
    }) { ${fields} } }`);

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
    const testHelper = new TestHelper(app, 'ws://127.0.0.1:' + port + '/graphql');
    await app.listen(port, '127.0.0.1');
    connection = await MongoClient.connect(envConfig.mongoose.uri);
    db = connection.db();
    registry = app.get(SchedulerRegistry, { strict: false });

    const password = Math.random().toString(36).substring(7);
    const email = `backup-${password}@testuser.com`;
    const user = await moduleFixture
      .get(UserService)
      .create(UserCreateInput.map({ email, password, firstName: 'Backup' }), { force: true });
    userId = user.id;
    await db.collection('users').updateOne({ _id: new ObjectId(userId) }, { $set: { roles: ['admin'], verified: true } });
    const signIn: any = await testHelper.graphQl({
      name: 'signIn',
      type: TestGraphQLType.MUTATION,
      arguments: { input: { email, password } },
      fields: ['token'],
    });
    token = signIn.token;
    await db.collection('containers').insertOne({ _id: container, kind: 'DATABASE', name: 'backup', status: 'DRAFT', type: 'MONGO' });
  });

  afterEach(async () => {
    for (const { _id } of await db.collection('backups').find({ container }).toArray()) {
      if (registry.doesExist('cron', _id.toString())) {
        registry.deleteCronJob(_id.toString());
      }
    }
    await db.collection('backups').deleteMany({ container });
  });

  afterAll(async () => {
    await db?.collection('containers').deleteOne({ _id: container });
    if (userId) {
      await db.collection('users').deleteOne({ _id: new ObjectId(userId) });
    }
    await connection?.close();
    await app?.close();
  });

  it.each(['id', 'id container { id name }'])('starts with the creation (response: %s) and ends with the deletion', async (fields) => {
    const { id } = (await create('0 3 * * *', fields)).data.createBackup;
    const job = registry.getCronJob(id);
    expect(job.running).toBe(true);

    // The job gets everything a backup needs, whatever the response contained.
    const backup = jest.spyOn(app.get(BackupService, { strict: false }), 'backup').mockResolvedValue(undefined);
    await job.fireOnTick();
    const [scheduled] = backup.mock.calls[0];
    backup.mockRestore();
    expect(scheduled).toMatchObject({
      bucket: 'bucket', host: 'https://s3.example.test', id, key: 'S3KEYID', region: 'eu-central-1', secret: 'S3SECRET', type: 'DATABASE',
    });
    expect((scheduled.container as any).id ?? scheduled.container).toBe(container.toString());

    // The container is a draft, so the real run ends with a note in the log.
    await job.fireOnTick();
    const log = async () => (await db.collection('backups').findOne({ _id: new ObjectId(id) })).log;
    for (let i = 0; i < 50 && !(await log()).length; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(await log()).toEqual(['Backup skipped: container is DRAFT']);

    expect((await run(`mutation { deleteBackup(id: "${id}") { id } }`)).data.deleteBackup.id).toBe(id);
    expect(job.running).toBe(false);
    expect(registry.doesExist('cron', id)).toBe(false);
  });

  it('an invalid cron expression stores nothing, so the next attempt works', async () => {
    expect((await create('0 0 1 0 *')).errors[0].message).toContain('Invalid cron expression');
    expect(await db.collection('backups').countDocuments({ container })).toBe(0);
    expect((await create('0 0 1 1 *')).errors).toBeUndefined();
  });
});
