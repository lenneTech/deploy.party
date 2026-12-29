import { BasicAuth } from '../../modules/container/basic-auth.model';
import { Container } from '../../modules/container/container.model';
import { ContainerKind } from '../../modules/container/enums/container-kind.enum';
import { InventoryImageRole } from '../../modules/inventory/enums/inventory-image-role.enum';
import { composeImages, containerImages, dockerfileImages, parseImageReference } from './inventory-images.helper';

/**
 * The inventory reports which images a container runs or is built from. Dockerfiles and compose files are read on
 * the server and only the image references leave it, never the text around them (ARG and ENV values, environment,
 * labels, commands).
 */
describe('inventory images', () => {
  /** A container fixture; type and basic auth as plain values, the way they are stored */
  const container = (
    values: Omit<Partial<Container>, 'type' | 'basicAuth'> & { type?: string; basicAuth?: Partial<BasicAuth> },
  ): Container => values as unknown as Container;

  describe('parseImageReference', () => {
    it('splits name, tag and digest', () => {
      expect(parseImageReference('node:22-alpine')).toEqual({
        image: 'node:22-alpine',
        name: 'node',
        tag: '22-alpine',
      });
      expect(parseImageReference('nginx')).toEqual({ image: 'nginx', name: 'nginx' });
      expect(parseImageReference('registry.example.com:5000/team/app:1.2.3')).toEqual({
        image: 'registry.example.com:5000/team/app:1.2.3',
        name: 'registry.example.com:5000/team/app',
        tag: '1.2.3',
      });
      const digest = `sha256:${'a'.repeat(64)}`;
      expect(parseImageReference(`ghcr.io/org/tool:v1@${digest}`)).toEqual({
        image: `ghcr.io/org/tool:v1@${digest}`,
        name: 'ghcr.io/org/tool',
        tag: 'v1',
        digest,
      });
    });

    it('rejects everything that is not an image reference', () => {
      for (const ref of [
        '',
        '${IMAGE}',
        'node:$VERSION',
        'node 22',
        'user:password@registry.example.com/app:1',
        'https://registry.example.com/app:1',
        'Node:22',
        `node:${'1'.repeat(200)}`,
        'a'.repeat(300),
        'undefined',
        'null',
      ]) {
        expect(parseImageReference(ref)).toBeUndefined();
      }
    });
  });

  describe('dockerfileImages', () => {
    it('reports the last stage as base and earlier stages as build stages', () => {
      const dockerfile = [
        '# syntax=docker/dockerfile:1',
        'ARG NODE_VERSION=22.12.0',
        'FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-alpine AS build',
        'ARG SECRET_TOKEN=do-not-leak',
        'ENV API_KEY=do-not-leak',
        'RUN npm ci && \\',
        '  npm run build',
        'FROM build AS test',
        'from nginx:1.27-alpine',
        'COPY --from=build /app/dist /usr/share/nginx/html',
      ].join('\n');

      expect(dockerfileImages(dockerfile)).toEqual([
        { image: 'node:22.12.0-alpine', name: 'node', tag: '22.12.0-alpine', role: InventoryImageRole.BUILD },
        { image: 'nginx:1.27-alpine', name: 'nginx', tag: '1.27-alpine', role: InventoryImageRole.BASE },
      ]);
    });

    it('skips scratch, unresolved variables and duplicates', () => {
      const dockerfile = ['FROM golang:1.23 AS build', 'FROM $RUNTIME', 'FROM golang:1.23', 'FROM scratch'].join('\n');

      expect(dockerfileImages(dockerfile)).toEqual([
        { image: 'golang:1.23', name: 'golang', tag: '1.23', role: InventoryImageRole.BUILD },
      ]);
    });

    it('returns nothing for empty or oversized text', () => {
      expect(dockerfileImages('')).toEqual([]);
      expect(dockerfileImages(undefined)).toEqual([]);
      expect(dockerfileImages(`FROM node:22\n${'#'.repeat(1024 * 1024)}`)).toEqual([]);
    });

    it('reads long lines with unusual line separators in linear time', () => {
      const line = `RUN${' '.repeat(100000)}${'x'.repeat(100000)}\u2028x`;
      const start = Date.now();

      expect(dockerfileImages(`FROM node:22-alpine\n${line}\nARG X=${' '.repeat(400)}\u2028x`)).toEqual([
        { image: 'node:22-alpine', name: 'node', tag: '22-alpine', role: InventoryImageRole.BASE },
      ]);
      expect(Date.now() - start).toBeLessThan(1000);
    });
  });

  describe('composeImages', () => {
    it('reads the image of each service and resolves defaults', () => {
      const compose = [
        'services:',
        '  app:',
        '    image: ghcr.io/org/app:${APP_TAG:-2.0.1}',
        '    environment:',
        '      DATABASE_PASSWORD: do-not-leak',
        '  cache:',
        '    image: "redis:7.4"',
        '  worker:',
        '    image: ${WORKER_IMAGE}',
        '  built:',
        '    build: .',
        '    image: my-own-app:latest',
      ].join('\n');

      expect(composeImages(compose)).toEqual([
        { image: 'ghcr.io/org/app:2.0.1', name: 'ghcr.io/org/app', tag: '2.0.1', role: InventoryImageRole.SERVICE },
        { image: 'redis:7.4', name: 'redis', tag: '7.4', role: InventoryImageRole.SERVICE },
      ]);
    });

    it('returns nothing for text that is no compose file', () => {
      expect(composeImages('services: [')).toEqual([]);
      expect(composeImages('just text')).toEqual([]);
      expect(composeImages(undefined)).toEqual([]);
    });
  });

  describe('containerImages', () => {
    it('NODE: the build image is the base', async () => {
      expect(
        await containerImages(
          container({ kind: ContainerKind.APPLICATION, type: 'NODE', buildImage: 'node:22.24.0-alpine' }),
        ),
      ).toEqual([{ image: 'node:22.24.0-alpine', name: 'node', tag: '22.24.0-alpine', role: InventoryImageRole.BASE }]);
    });

    it('NODE without build image: nothing', async () => {
      expect(await containerImages(container({ kind: ContainerKind.APPLICATION, type: 'NODE' }))).toEqual([]);
    });

    it('STATIC: nginx is the base', async () => {
      expect(await containerImages(container({ kind: ContainerKind.APPLICATION, type: 'STATIC' }))).toEqual([
        { image: 'nginx:alpine', name: 'nginx', tag: 'alpine', role: InventoryImageRole.BASE },
      ]);
    });

    it('CUSTOM: images of the own Dockerfile and compose file, nothing else', async () => {
      const images = await containerImages(
        container({
          kind: ContainerKind.CUSTOM,
          customDockerfile: 'ARG TOKEN=do-not-leak\nFROM php:8.3-fpm-alpine\nENV PASSWORD=do-not-leak',
          customDockerCompose:
            'services:\n  db:\n    image: mariadb:11.4\n    environment:\n      MARIADB_PASSWORD: do-not-leak\n',
          env: 'SECRET=do-not-leak',
        }),
      );

      expect(images).toEqual([
        { image: 'php:8.3-fpm-alpine', name: 'php', tag: '8.3-fpm-alpine', role: InventoryImageRole.BASE },
        { image: 'mariadb:11.4', name: 'mariadb', tag: '11.4', role: InventoryImageRole.SERVICE },
      ]);
      expect(JSON.stringify(images)).not.toContain('do-not-leak');
    });

    it('DATABASE: the configured image', async () => {
      expect(
        await containerImages(container({ kind: ContainerKind.DATABASE, type: 'MONGO', buildImage: 'mongo:7.0' })),
      ).toEqual([{ image: 'mongo:7.0', name: 'mongo', tag: '7.0', role: InventoryImageRole.SERVICE }]);
      expect(
        await containerImages(
          container({ kind: ContainerKind.DATABASE, type: 'MARIA_DB', buildImage: 'mariadb:11.4' }),
        ),
      ).toEqual([{ image: 'mariadb:11.4', name: 'mariadb', tag: '11.4', role: InventoryImageRole.SERVICE }]);
    });

    it('SERVICE: the images of the service template, with the configured tag', async () => {
      const composeImageNames = (list: { image: string }[]) => list.map((i) => i.image);
      const images = async (type: string, buildImage?: string) =>
        (
          await containerImages(
            container({
              kind: ContainerKind.SERVICE,
              type,
              buildImage,
              basicAuth: { username: 'admin', pw: 'do-not-leak' },
              env: 'KEY=do-not-leak',
            }),
          )
        ).map((i) => i.image);

      expect(await images('DIRECTUS', '11.3.0')).toEqual([
        'postgis/postgis:13-master',
        'redis:6',
        'directus/directus:11.3.0',
      ]);
      expect(await images('DIRECTUS')).toEqual(['postgis/postgis:13-master', 'redis:6', 'directus/directus:latest']);
      expect(
        composeImageNames(
          await containerImages(
            container({
              cacheImage: 'redis:8',
              databaseImage: 'postgis/postgis:17-3.7',
              databaseVolume: 'database17',
              kind: ContainerKind.SERVICE,
              type: 'DIRECTUS',
            }),
          ),
        ),
      ).toEqual(['postgis/postgis:17-3.7', 'redis:8', 'directus/directus:latest']);
      expect(await images('PLAUSIBLE')).toEqual([
        'postgres:16-alpine',
        'clickhouse/clickhouse-server:24.12-alpine',
        'ghcr.io/plausible/community-edition:v3.2.2',
      ]);
      // deploy() stores `latest` for services without a version
      expect((await images('PLAUSIBLE', 'latest')).at(-1)).toBe('ghcr.io/plausible/community-edition:v3.2.2');
      expect((await images('PLAUSIBLE', 'v3.2.3')).at(-1)).toBe('ghcr.io/plausible/community-edition:v3.2.3');
      expect(await images('ADMINER')).toEqual(['dockette/adminer:full']);
      expect(await images('MONGO_EXPRESS', '1.0.2')).toEqual(['mongo-express:1.0.2']);
      expect(await images('REDIS_UI')).toEqual(['patrikx3/p3x-redis-ui:latest']);
      expect(await images('ROCKET_ADMIN')).toEqual(['postgis/postgis:13-master', 'rocketadmin/rocketadmin:latest']);
      expect(await images('CHOUSE_UI')).toEqual(['ghcr.io/daun-gatal/chouse-ui:latest']);
      expect(await images('CLICKHOUSE_UI')).toEqual(['ghcr.io/caioricciuti/ch-ui:latest']);
    });

    it('unknown types: nothing', async () => {
      expect(
        await containerImages(container({ kind: ContainerKind.DATABASE, type: 'POSTGRES', buildImage: 'postgres:17' })),
      ).toEqual([]);
      expect(await containerImages(container({}))).toEqual([]);
    });
  });
});
