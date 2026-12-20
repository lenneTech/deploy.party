import { HttpExceptionLogFilter, TestGraphQLType, TestHelper } from '@lenne.tech/nest-server';
import { NestExpressApplication } from '@nestjs/platform-express';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import { Test, TestingModule } from '@nestjs/testing';
import { createHash } from 'crypto';
import {
  GraphQLField,
  GraphQLInputType,
  getNamedType,
  isEnumType,
  isInputObjectType,
  isListType,
  isNonNullType,
  isScalarType,
  isLeafType,
} from 'graphql';
import { PubSub } from 'graphql-subscriptions';
import { Db, MongoClient, ObjectId } from 'mongodb';
import * as request from 'supertest';
import envConfig from '../src/config.env';
import { UserCreateInput } from '../src/server/modules/user/inputs/user-create.input';
import { InventoryProject } from '../src/server/modules/inventory/outputs/inventory-project.output';
import { UserService } from '../src/server/modules/user/user.service';
import { ServerModule } from '../src/server/server.module';

/**
 * Scoped read-only API key for inventory tools.
 *
 * An admin creates a key with the scope INVENTORY_READ and a mandatory expiry. The key is stored as a hash and shown
 * once. With it exactly one operation works, the `inventory` query, which returns projects, containers and the images
 * they run, but no configuration values. Every other GraphQL field and every REST route rejects the key.
 */
/** The fields the tests read from a GraphQL response; every other field stays unknown */
interface GqlData {
  createApiKey?: { id: string; key: string | null; scope: string | null; expiredAt: number | null };
  findApiKeys?: { id: string; name: string; key: string | null; scope: string | null }[];
  inventory?: InventoryProject[];
  [field: string]: unknown;
}

/** A GraphQL error; the status code sits in a different place depending on where the error was thrown */
interface GqlError {
  message: string;
  path?: (string | number)[];
  statusCode?: number;
  extensions?: { code?: string; originalError?: { statusCode?: number }; response?: { statusCode?: number } };
}

interface GqlResponse {
  data?: GqlData;
  errors?: GqlError[];
}

describe('Inventory API key (e2e)', () => {
  const unknownId = '000000000000000000000000';
  const day = 24 * 60 * 60 * 1000;
  const marker = `do-not-leak-${Math.random().toString(36).substring(2)}`;

  let app: NestExpressApplication;
  let testHelper: TestHelper;
  let connection: MongoClient;
  let db: Db;
  let userService: UserService;
  let adminToken: string;
  let userToken: string;

  const createdUsers: string[] = [];
  const createdKeys: string[] = [];
  let projectId: ObjectId;
  const containerIds: ObjectId[] = [];

  let inventoryKey: string;
  let inventoryKeyId: string;
  let legacyKey: string;
  let legacyKeyId: string;

  // ===================================================================================================================
  // Helpers
  // ===================================================================================================================

  async function createUserAndSignIn(admin: boolean): Promise<string> {
    const password = Math.random().toString(36).substring(2) + 'Aa1!';
    const email = `inventory-${Math.random().toString(36).substring(2)}@testuser.com`;
    const user = await userService.create(UserCreateInput.map({ email, password, firstName: 'Inventory' }), {
      force: true,
    });
    createdUsers.push(user.id);
    await db
      .collection('users')
      .updateOne({ _id: new ObjectId(user.id) }, { $set: { verified: true, roles: admin ? ['admin'] : [] } });
    const signIn: { token: string } = await testHelper.graphQl({
      name: 'signIn',
      type: TestGraphQLType.MUTATION,
      arguments: { input: { email, password } },
      fields: ['token'],
    });
    return signIn.token;
  }

  /** GraphQL request with free headers (TestHelper only knows Bearer tokens) */
  async function gql(query: string, headers: Record<string, string> = {}): Promise<GqlResponse> {
    const res = await request(app.getHttpServer()).post('/graphql').set(headers).send({ query });
    return res.body;
  }

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const apiTokenHeader = (token: string) => ({ 'dp-api-token': token });

  const inventoryQuery =
    '{ inventory { id name identifier containers { id name kind type status images { image name tag digest role } } } }';

  async function createKey(input: string, token = adminToken) {
    return gql(`mutation { createApiKey(input: ${input}) { id name key scope expiredAt } }`, bearer(token));
  }

  /** The operation was valid and refused by the server (not by schema validation) */
  function expectRefused(res: GqlResponse, field: string) {
    expect(res.errors?.length).toBeGreaterThan(0);
    expect(res.errors[0].extensions?.code).not.toBe('GRAPHQL_VALIDATION_FAILED');
    expect(res.data?.[field] ?? null).toBeNull();
  }

  function statusOf(error: GqlError): number | undefined {
    return error?.extensions?.originalError?.statusCode ?? error?.extensions?.response?.statusCode ?? error?.statusCode;
  }

  function expectRejected(res: GqlResponse, field: string) {
    expect(res.errors?.length).toBeGreaterThan(0);
    expect(res.data?.[field] ?? null).toBeNull();
    expect([401, 403]).toContain(statusOf(res.errors[0]));
  }

  // ===================================================================================================================
  // Preparations
  // ===================================================================================================================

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
    testHelper = new TestHelper(app);
    connection = await MongoClient.connect(envConfig.mongoose.uri);
    db = connection.db();
    userService = moduleFixture.get(UserService);
    adminToken = await createUserAndSignIn(true);
    userToken = await createUserAndSignIn(false);

    // A project with one container of each kind. Every value that must never leave the server carries the marker.
    const now = new Date();
    const containers = [
      {
        name: 'api',
        kind: 'APPLICATION',
        type: 'NODE',
        status: 'DEPLOYED',
        buildImage: 'node:22.24.0-alpine',
        env: `JWT_SECRET=${marker}`,
        installCmd: `npm ci --token=${marker}`,
        buildCmd: `echo ${marker}`,
        customImageCommands: `ARG NPM_TOKEN=${marker}\nRUN echo ${marker}`,
        startCmd: `node dist/main.js ${marker}`,
        basicAuth: { username: 'admin', pw: marker },
        repositoryUrl: `https://${marker}@git.example.com/org/api.git`,
        logs: [marker],
      },
      {
        name: 'website',
        kind: 'CUSTOM',
        status: 'STOPPED',
        customDockerfile: `ARG TOKEN=${marker}\nFROM node:22-alpine AS build\nFROM nginx:1.27-alpine\nENV KEY=${marker}`,
        customDockerCompose: `services:\n  web:\n    image: nginx:1.27-alpine\n    environment:\n      PASSWORD: ${marker}\n`,
        env: `PASSWORD=${marker}`,
      },
      {
        name: 'db',
        kind: 'DATABASE',
        type: 'MONGO',
        status: 'DEPLOYED',
        buildImage: 'mongo:7.0',
        basicAuth: { username: 'root', pw: marker },
      },
      {
        name: 'cms',
        kind: 'SERVICE',
        type: 'DIRECTUS',
        status: 'DEPLOYED',
        buildImage: '11.3.0',
        env: `SECRET=${marker}`,
      },
    ];
    for (const c of containers) {
      const res = await db.collection('containers').insertOne({ ...c, createdAt: now, updatedAt: now });
      containerIds.push(res.insertedId);
    }
    projectId = (
      await db.collection('projects').insertOne({
        name: 'Inventory Test',
        identifier: 'inventory-test',
        containers: containerIds,
        createdAt: now,
        updatedAt: now,
      })
    ).insertedId;
  });

  afterAll(async () => {
    if (db) {
      await db.collection('users').deleteMany({ _id: { $in: createdUsers.map((id) => new ObjectId(id)) } });
      await db.collection('apikeys').deleteMany({ _id: { $in: createdKeys.map((id) => new ObjectId(id)) } });
      await db.collection('containers').deleteMany({ _id: { $in: containerIds } });
      if (projectId) {
        await db.collection('projects').deleteOne({ _id: projectId });
      }
    }
    await connection?.close();
    await app?.close();
  });

  // ===================================================================================================================
  // Creating keys
  // ===================================================================================================================

  describe('creating a scoped key', () => {
    it('requires an expiry', async () => {
      const res = await createKey('{ name: "inventory", scope: INVENTORY_READ }');
      expectRefused(res, 'createApiKey');
      expect(res.errors[0].message).toContain('expiry');
    });

    it('rejects an expiry in the past', async () => {
      const res = await createKey(`{ name: "inventory", scope: INVENTORY_READ, expiredAt: ${Date.now() - day} }`);
      expectRefused(res, 'createApiKey');
      expect(res.errors[0].message).toContain('future');
    });

    it('rejects an expiry more than a year ahead', async () => {
      const res = await createKey(`{ name: "inventory", scope: INVENTORY_READ, expiredAt: ${Date.now() + 400 * day} }`);
      expectRefused(res, 'createApiKey');
      expect(res.errors[0].message).toContain('one year');
    });

    it('is not possible for a user without admin role', async () => {
      const res = await createKey(
        `{ name: "inventory", scope: INVENTORY_READ, expiredAt: ${Date.now() + 30 * day} }`,
        userToken,
      );
      expectRefused(res, 'createApiKey');
    });

    it('returns the key once and stores only its hash', async () => {
      const expiredAt = Date.now() + 30 * day;
      const res = await createKey(`{ name: "inventory", scope: INVENTORY_READ, expiredAt: ${expiredAt} }`);
      expect(res.errors).toBeUndefined();
      const created = res.data.createApiKey;
      createdKeys.push(created.id);
      expect(created.key).toMatch(/^dp-[0-9a-f]{64}$/);
      expect(created.scope).toBe('INVENTORY_READ');
      expect(created.expiredAt).toBe(expiredAt);
      inventoryKey = created.key;
      inventoryKeyId = created.id;

      const stored = await db.collection('apikeys').findOne({ _id: new ObjectId(created.id) });
      expect(stored.key).toBeUndefined();
      expect(stored.keyHash).toBe(createHash('sha256').update(inventoryKey).digest('hex'));
      expect(JSON.stringify(stored)).not.toContain(inventoryKey);
    });

    it('lists the scoped key without its value', async () => {
      const res = await gql('{ findApiKeys { id name key scope } }', bearer(adminToken));
      expect(res.errors).toBeUndefined();
      const listed = res.data.findApiKeys.find((k) => k.id === inventoryKeyId);
      expect(listed).toEqual({ id: inventoryKeyId, name: 'inventory', key: null, scope: 'INVENTORY_READ' });
    });

    it('still creates unscoped keys as before', async () => {
      const res = await createKey('{ name: "legacy" }');
      expect(res.errors).toBeUndefined();
      const created = res.data.createApiKey;
      createdKeys.push(created.id);
      expect(created.key).toMatch(/^dp-[0-9a-f]+$/);
      expect(created.scope).toBeNull();
      legacyKey = created.key;
      legacyKeyId = created.id;
    });
  });

  // ===================================================================================================================
  // Inventory query
  // ===================================================================================================================

  describe('inventory query', () => {
    it('returns projects, containers and images with the key as bearer token', async () => {
      const res = await gql(inventoryQuery, bearer(inventoryKey));
      expect(res.errors).toBeUndefined();
      const project = res.data.inventory.find((p) => p.id === projectId.toHexString());
      expect(project).toBeDefined();
      expect(project.name).toBe('Inventory Test');
      expect(project.identifier).toBe('inventory-test');

      const byName = Object.fromEntries(project.containers.map((c) => [c.name, c]));
      expect(byName.api).toMatchObject({ kind: 'APPLICATION', type: 'NODE', status: 'DEPLOYED' });
      expect(byName.api.images).toEqual([
        { image: 'node:22.24.0-alpine', name: 'node', tag: '22.24.0-alpine', digest: null, role: 'BASE' },
      ]);
      expect(byName.website).toMatchObject({ kind: 'CUSTOM', type: null, status: 'STOPPED' });
      expect(byName.website.images.map((i) => [i.image, i.role])).toEqual([
        ['node:22-alpine', 'BUILD'],
        ['nginx:1.27-alpine', 'BASE'],
        ['nginx:1.27-alpine', 'SERVICE'],
      ]);
      expect(byName.db.images.map((i) => [i.image, i.role])).toEqual([['mongo:7.0', 'SERVICE']]);
      expect(byName.cms.images.map((i) => i.image)).toEqual([
        'postgis/postgis:13-master',
        'redis:6',
        'directus/directus:11.3.0',
      ]);
    });

    it('never returns configuration values', async () => {
      const res = await gql(inventoryQuery, bearer(inventoryKey));
      expect(res.errors).toBeUndefined();
      expect(JSON.stringify(res)).not.toContain(marker);
    });

    it('has no fields for configuration values', async () => {
      for (const field of ['env', 'basicAuth { pw }', 'customDockerfile', 'customDockerCompose', 'buildCmd', 'logs']) {
        const res = await gql(`{ inventory { containers { ${field} } } }`, bearer(inventoryKey));
        if (res.errors?.[0]?.extensions?.code !== 'GRAPHQL_VALIDATION_FAILED') {
          throw new Error(`${field} is selectable on the inventory: ${JSON.stringify(res).slice(0, 600)}`);
        }
        expect(res.errors[0].message).toContain('on type "InventoryContainer"');
        expect(JSON.stringify(res)).not.toContain(marker);
      }
    });

    it('works with the key in the dp-api-token header', async () => {
      const res = await gql('{ inventory { id } }', apiTokenHeader(inventoryKey));
      expect(res.errors).toBeUndefined();
      expect(res.data.inventory.map((p) => p.id)).toContain(projectId.toHexString());
    });

    it('works for an admin', async () => {
      const res = await gql('{ inventory { id } }', bearer(adminToken));
      expect(res.errors).toBeUndefined();
      expect(res.data.inventory.map((p) => p.id)).toContain(projectId.toHexString());
    });

    it('is rejected without credentials', async () => {
      expectRejected(await gql('{ inventory { id } }'), 'inventory');
    });

    it('is rejected for a user without admin role', async () => {
      expectRejected(await gql('{ inventory { id } }', bearer(userToken)), 'inventory');
    });

    it('is rejected with an unscoped key', async () => {
      expectRejected(await gql('{ inventory { id } }', bearer(legacyKey)), 'inventory');
      expectRejected(await gql('{ inventory { id } }', apiTokenHeader(legacyKey)), 'inventory');
    });

    it('is rejected with an unknown or malformed key', async () => {
      expectRejected(await gql('{ inventory { id } }', bearer(`dp-${'0'.repeat(64)}`)), 'inventory');
      expectRejected(await gql('{ inventory { id } }', apiTokenHeader('dp-')), 'inventory');
      expectRejected(await gql('{ inventory { id } }', apiTokenHeader(`${inventoryKey}x`)), 'inventory');
    });

    it('does not leak other data when combined with another field', async () => {
      const res = await gql('{ inventory { id } findProjects { id name } }', bearer(inventoryKey));
      // findProjects is not nullable, so its error turns the whole data into null; only findProjects is refused
      expect(res.data?.findProjects ?? null).toBeNull();
      expect(res.errors?.map((e) => e.path)).toEqual([['findProjects']]);
      expect([401, 403]).toContain(statusOf(res.errors[0]));
      expect(JSON.stringify(res)).not.toContain('Inventory Test');
    });
  });

  // ===================================================================================================================
  // Every other operation rejects the key
  // ===================================================================================================================

  describe('every other operation', () => {
    /** Literal for an argument, so that the operation is valid and only the guard can stop it */
    function literal(type: GraphQLInputType): string | undefined {
      if (isNonNullType(type)) {
        return literal(type.ofType);
      }
      if (isListType(type)) {
        const inner = literal(type.ofType);
        return inner === undefined ? undefined : `[${inner}]`;
      }
      if (isEnumType(type)) {
        return type.getValues()[0]?.name;
      }
      if (isInputObjectType(type)) {
        const parts: string[] = [];
        for (const f of Object.values(type.getFields())) {
          if (!isNonNullType(f.type)) {
            continue;
          }
          const value = literal(f.type);
          if (value === undefined) {
            return undefined;
          }
          parts.push(`${f.name}: ${value}`);
        }
        return `{ ${parts.join(', ')} }`;
      }
      if (isScalarType(type)) {
        switch (type.name) {
          case 'Int':
          case 'Float':
          case 'Date':
            return '0';
          case 'Boolean':
            return 'false';
          case 'Upload':
            return undefined;
          default:
            return `"${unknownId}"`;
        }
      }
      return undefined;
    }

    function operationFor(kind: 'query' | 'mutation', field: GraphQLField<unknown, unknown>): string | undefined {
      const args: string[] = [];
      for (const arg of field.args) {
        if (!isNonNullType(arg.type)) {
          continue;
        }
        const value = literal(arg.type);
        if (value === undefined) {
          return undefined;
        }
        args.push(`${arg.name}: ${value}`);
      }
      const selection = isLeafType(getNamedType(field.type)) ? '' : ' { __typename }';
      return `${kind} { ${field.name}${args.length ? `(${args.join(', ')})` : ''}${selection} }`;
    }

    function rootFields(kind: 'query' | 'mutation') {
      const schema = app.get(GraphQLSchemaHost).schema;
      const type = kind === 'query' ? schema.getQueryType() : schema.getMutationType();
      return Object.values(type.getFields());
    }

    for (const kind of ['query', 'mutation'] as const) {
      it(`every ${kind} except inventory rejects the key`, async () => {
        const fields = rootFields(kind).filter((f) => f.name !== 'inventory');
        expect(fields.length).toBeGreaterThan(5);
        const tested: string[] = [];
        for (const field of fields) {
          const operation = operationFor(kind, field);
          if (!operation) {
            // Only fields with a required file upload cannot be called with a literal
            expect(field.args.some((a) => getNamedType(a.type).name === 'Upload')).toBe(true);
            continue;
          }
          for (const headers of [bearer(inventoryKey), apiTokenHeader(inventoryKey)]) {
            const res = await gql(operation, headers);
            if (res.errors?.[0]?.extensions?.code === 'GRAPHQL_VALIDATION_FAILED') {
              throw new Error(`Invalid test operation for ${field.name}: ${operation}`);
            }
            try {
              expectRejected(res, field.name);
            } catch (e) {
              throw new Error(`${kind} ${field.name} did not reject the inventory key: ${JSON.stringify(res)}`);
            }
          }
          tested.push(field.name);
        }
        expect(tested.length).toBeGreaterThan(5);
      });
    }

    it('every REST route rejects the key', async () => {
      const router = app.getHttpAdapter().getInstance()._router;
      const routes: { method: string; path: string }[] = [];
      for (const layer of router.stack) {
        if (!layer.route) {
          continue;
        }
        for (const method of Object.keys(layer.route.methods)) {
          if (method === '_all') {
            continue;
          }
          routes.push({ method, path: String(layer.route.path).replace(/:[A-Za-z]+/g, unknownId) });
        }
      }
      expect(routes.length).toBeGreaterThan(10);
      expect(routes.map((r) => r.path)).toEqual(
        expect.arrayContaining(['/extern/migrate/traefik-middleware', '/metrics']),
      );

      for (const route of routes) {
        for (const headers of [bearer(inventoryKey), apiTokenHeader(inventoryKey)]) {
          const res = await request(app.getHttpServer())[route.method](route.path).set(headers).send({});
          if (![401, 403].includes(res.status)) {
            throw new Error(
              `${route.method.toUpperCase()} ${route.path} did not reject the inventory key: ${res.status}`,
            );
          }
        }
      }
    });
  });

  // ===================================================================================================================
  // Expiry
  // ===================================================================================================================

  describe('expiry', () => {
    const backups = `/extern/${unknownId}/backups`;

    it('an unscoped key without expiry keeps working on the extern routes', async () => {
      // The key is accepted: the request fails only because the project does not exist
      const res = await request(app.getHttpServer()).get(backups).set(apiTokenHeader(legacyKey));
      expect(res.status).toBe(404);
    });

    it('an unscoped key with an expiry in the future works', async () => {
      await db
        .collection('apikeys')
        .updateOne({ _id: new ObjectId(legacyKeyId) }, { $set: { expiredAt: new Date(Date.now() + day) } });
      const res = await request(app.getHttpServer()).get(backups).set(apiTokenHeader(legacyKey));
      expect(res.status).toBe(404);
    });

    it('an expired unscoped key is rejected', async () => {
      await db
        .collection('apikeys')
        .updateOne({ _id: new ObjectId(legacyKeyId) }, { $set: { expiredAt: new Date(Date.now() - 1000) } });
      const res = await request(app.getHttpServer()).get(backups).set(apiTokenHeader(legacyKey));
      expect(res.text).toBe('Invalid API Token');
    });

    it('an expired scoped key is rejected', async () => {
      await db
        .collection('apikeys')
        .updateOne({ _id: new ObjectId(inventoryKeyId) }, { $set: { expiredAt: new Date(Date.now() - 1000) } });
      expectRejected(await gql('{ inventory { id } }', bearer(inventoryKey)), 'inventory');
    });

    it('a deleted scoped key is rejected', async () => {
      await db
        .collection('apikeys')
        .updateOne({ _id: new ObjectId(inventoryKeyId) }, { $set: { expiredAt: new Date(Date.now() + day) } });
      expect((await gql('{ inventory { id } }', bearer(inventoryKey))).errors).toBeUndefined();

      const res = await gql(`mutation { deleteApiKey(id: "${inventoryKeyId}") { id } }`, bearer(adminToken));
      expect(res.errors).toBeUndefined();
      expectRejected(await gql('{ inventory { id } }', bearer(inventoryKey)), 'inventory');
    });
  });
});
