import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// The scripts of a backup run inside the backed-up container via `docker exec … sh -c <script>`. These tests run them in a
// local shell with stand-ins for mariadb-dump and mongodump, and S3 is a folder. They check what a container would keep
// in /tmp afterwards (DEV-4397) and what would reach S3 (SEC-169).
jest.mock('child_process', () => ({ ...jest.requireActual('child_process'), spawn: jest.fn() }));
jest.mock('@lenne.tech/nest-server', () => ({
  ConfigService: class {},
  CrudService: class {
    constructor(options: Record<string, unknown>) {
      Object.assign(this, options);
    }
  },
  getStringIds: (value: any) => (value && typeof value === 'object' && 'id' in value ? String(value.id) : String(value)),
}));
jest.mock('@nestjs/mongoose', () => ({ InjectModel: () => () => undefined }));
const mockS3 = { clients: [] as any[], dir: '', fails: false, missingBytes: 0, uploads: [] as any[] };
jest.mock('@aws-sdk/client-s3', () => {
  const { existsSync, statSync } = jest.requireActual('fs');
  return {
    ListObjectsV2Command: class {
      constructor(readonly input: any) {}
    },
    S3Client: class {
      constructor(config: any) {
        mockS3.clients.push(config);
      }
      destroy() {}
      async send({ input }: any) {
        const file = `${mockS3.dir}/${input.Prefix.split('/').pop()}`;
        return { Contents: existsSync(file) ? [{ Key: input.Prefix, Size: statSync(file).size - mockS3.missingBytes }] : [] };
      }
    },
  };
});
// Like the real one: the object exists only when the whole body arrived.
jest.mock('@aws-sdk/lib-storage', () => ({
  Upload: class {
    constructor(readonly options: any) {}
    async done() {
      const chunks = [];
      for await (const chunk of this.options.params.Body) {
        if (mockS3.fails) {
          throw new Error('S3 not reachable');
        }
        chunks.push(chunk);
      }
      const { Bucket, Key } = this.options.params;
      jest.requireActual('fs').writeFileSync(`${mockS3.dir}/${Key.split('/').pop()}`, Buffer.concat(chunks));
      mockS3.uploads.push(`${Bucket}/${Key}`);
    }
  },
}));
jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock('execa', () => ({ execa: jest.fn() }));
jest.mock('../../../config.env', () => ({
  __esModule: true,
  default: {
    get projectsDir() {
      return process.env.DP_TEST_PROJECTS_DIR;
    },
  },
}));
jest.mock('./backup.model', () => ({ Backup: class {} }));
jest.mock('../project/project.service', () => ({ ProjectService: class {} }));
jest.mock('../container/container.model', () => ({ Container: class {} }));
jest.mock('../container/container.service', () => ({ ContainerService: class {} }));
jest.mock('../../common/services/docker.service', () => ({ DockerService: class {} }));

import { spawn, spawnSync } from 'child_process';
import axios from 'axios';
import { SchedulerRegistry } from '@nestjs/schedule';
import { execa } from 'execa';
import { partSizeFor } from '../../common/helpers/backup-transfer.helper';
import { BackupService } from './backup.service';

const STUBS: Record<string, string> = {
  // The containers must need neither: a call would fail the backup.
  aws: '#!/bin/sh\nexit 1\n',
  'apt-get': '#!/bin/sh\nexit 1\n',
  // `stat -c %s <file>`, which macOS does not know
  stat: `#!/bin/sh
wc -c < "$3"
`,
  'mariadb-dump': `#!/bin/sh
while [ $# -gt 0 ]; do [ "$1" = "-r" ] && out="$2"; shift; done
echo "-- dump" > "$out"
`,
  mongodump: `#!/bin/sh
for arg in "$@"; do case "$arg" in --out=*) out="\${arg#--out=}" ;; esac; done
mkdir -p "$out/db" && echo "{}" > "$out/db/data.bson"
`,
  // The volume chain uses GNU argument order (`cp <src> <dst> -r`), which the BSD cp on macOS rejects.
  cp: `#!/bin/sh
if [ "$3" = "-r" ]; then exec /bin/cp -R "$1" "$2"; fi
exec /bin/cp "$@"
`,
};

// `age -r <recipient> -o <out> <in>`: marks the content, so a test can tell encrypted from unencrypted archives.
const AGE_STUB = `#!/bin/sh
[ "$1 $3" = "-r -o" ] || exit 2
FAILS=
if [ -n "$FAILS" ]; then echo partial > "$4"; echo "age: error"; exit 1; fi
{ echo "ENCRYPTED for $2"; /bin/cat "$5"; } > "$4"
`;

// Public key of a throwaway `age-keygen -pq` pair, the private key was never kept.
const RECIPIENT = readFileSync(join(__dirname, '../../../../tests/fixtures/age-recipient.txt'), 'utf8').trim();

/** Stand-in for the download from S3. */
const fakeDownload = () => jest.fn(async (_backup, _key, file: string) => writeFileSync(file, 'archive'));

describe('BackupService: /tmp of the backed-up container after a backup (DEV-4397)', () => {
  let work: string;
  let s3Dir: string;
  let stubDir: string;
  let containerId: string;
  let seq = 0;
  let log: string[];
  let logFails: boolean;
  /** The log lines that set the date of the last backup. */
  let dated: string[];

  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'dp-backup-spec-'));
    s3Dir = join(work, 's3');
    stubDir = join(work, 'bin');
    mkdirSync(s3Dir);
    mkdirSync(stubDir);
    for (const [name, body] of Object.entries(STUBS)) {
      writeFileSync(join(stubDir, name), body);
      chmodSync(join(stubDir, name), 0o755);
    }
    // Like a container id: it starts every file name the backup puts into /tmp.
    containerId = `dp4397spec${process.pid}x${Date.now()}x${seq++}`;
    process.env.DP_TEST_PROJECTS_DIR = join(work, 'projects');
    mkdirSync(join(work, 'projects', containerId), { recursive: true });
    writeFileSync(join(work, 'projects', containerId, '.env'), 'MYSQL_USER=u\nMYSQL_PASSWORD=p\nMYSQL_DATABASE=d\n');
    log = [];
    dated = [];
    logFails = false;
    Object.assign(mockS3, { clients: [], dir: s3Dir, fails: false, missingBytes: 0, uploads: [] });
    (axios.post as jest.Mock).mockReset();
    // `docker exec [-i] [-u root] docker-id sh -c <script>` runs the script here.
    (spawn as unknown as jest.Mock).mockReset().mockImplementation((command: string, args: string[], options: any) => {
      expect(command).toBe('docker');
      expect(args[0]).toBe('exec');
      expect(args.slice(args.indexOf('docker-id'), -1)).toEqual(['docker-id', 'sh', '-c']);
      // The container never sees the S3 credentials and needs no tools for S3.
      expect(args.join(' ') + JSON.stringify(options)).not.toMatch(/S3KEYID|S3SECRET|AWS_|aws|apt-get|apk/);
      return jest.requireActual('child_process').spawn('sh', ['-c', args.at(-1)], {
        ...options,
        env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}` },
      });
    });
  });

  afterEach(() => {
    leftovers().forEach((name) => rmSync(`/tmp/${name}`, { recursive: true, force: true }));
    rmSync(work, { recursive: true, force: true });
  });

  function leftovers(): string[] {
    return readdirSync('/tmp').filter((name) => name.startsWith(containerId));
  }

  function service(container: Record<string, unknown>, stored?: Record<string, unknown>): BackupService {
    return new BackupService(
      {} as any,
      {
        findById: () => ({ lean: () => ({ exec: async () => stored }) }),
        updateOne: (_query: unknown, update: any) => ({
          exec: async () => {
            if (logFails) {
              throw new Error('MongoDB not reachable');
            }
            log.push(...update.$push.log.$each);
            if (update.$set?.lastBackup) {
              dated.push(...update.$push.log.$each);
            }
          },
        }),
      } as any,
      {} as any,
      {} as any,
      { getId: async () => 'docker-id' } as any,
      { getProjectByContainer: async () => ({ name: 'Live' }) } as any,
      { get: async () => ({ id: containerId, name: 'test', status: 'DEPLOYED', ...container }) } as any,
    );
  }

  /** Runs a backup to its end. The service only starts it, so the result comes from the method behind it. */
  async function runBackup(
    container: Record<string, unknown>,
    backup: Record<string, unknown>,
    additionalInfos?: { callbackUrl?: string },
  ): Promise<Error | undefined> {
    const instance = service(container);
    const store = jest.spyOn(instance as any, 'storeArchive');
    await instance.backup(backup as any, additionalInfos);
    const error = await (store.mock.results[0].value as Promise<void>).then(() => undefined, (e) => e);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return error;
  }

  function archiveEntries(archive = join(s3Dir, readdirSync(s3Dir)[0])): string[] {
    return spawnSync('tar', ['-tzf', archive], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  }

  /** After a failed upload only the complete archive stays in /tmp, so the backup of that night is not lost. */
  function expectOnlyTheArchiveKept(): string[] {
    const kept = leftovers();
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatch(new RegExp(`^${containerId}-[0-9TZ-]+\\.tar\\.gz$`));
    expect(log).toContain(`Backup not in S3, archive kept: /tmp/${kept[0]}`);
    return archiveEntries(`/tmp/${kept[0]}`);
  }

  const s3Backup = {
    id: 'backup-id',
    key: 'S3KEYID',
    secret: 'S3SECRET',
    region: 'eu-central-1',
    bucket: 'bucket',
    host: 'https://s3.example.test',
  };

  describe('MariaDB', () => {
    const run = (additionalInfos?: { callbackUrl?: string }) =>
      runBackup({ kind: 'DATABASE', type: 'MARIA_DB' }, { ...s3Backup, type: 'DATABASE' }, additionalInfos);

    it('uploads the dump to the same place in S3 and leaves nothing in /tmp', async () => {
      expect(await run()).toBeUndefined();

      expect(log).toContain('S3 upload successful');
      expect(log.at(-1)).toBe('Finished');
      const [archive] = readdirSync(s3Dir);
      expect(archive).toMatch(new RegExp(`^${containerId}-[0-9TZ-]+\\.tar\\.gz$`));
      expect(archiveEntries()).toEqual([archive.replace(/\.tar\.gz$/, '.sql')]);
      expect(mockS3.uploads).toEqual([`bucket/live-MARIA_DB/${archive}`]);
      expect(mockS3.clients[0]).toMatchObject({
        credentials: { accessKeyId: 'S3KEYID', secretAccessKey: 'S3SECRET' },
        endpoint: 'https://s3.example.test',
        region: 'eu-central-1',
      });
      expect(leftovers()).toEqual([]);
    });

    it('prints no credentials into the backup log when the container has no .env file', async () => {
      rmSync(join(work, 'projects', containerId, '.env'));
      process.env.DP_TEST_SECRET = 'must-not-be-logged';
      const error = await run();
      delete process.env.DP_TEST_SECRET;

      expect(error).toBeUndefined();
      expect(log.join('\n')).not.toContain('must-not-be-logged');
    });

    it('keeps only the archive of the dump when the upload fails, and reports the failure', async () => {
      mockS3.fails = true;
      expect((await run({ callbackUrl: 'https://callback.example.test' }))?.message).toBe('S3 not reachable');

      expect(log).toContain('S3 upload failed: S3 not reachable');
      expect(log).not.toContain('Finished');
      expect(readdirSync(s3Dir)).toEqual([]);
      const entries = expectOnlyTheArchiveKept();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatch(/\.sql$/);
      expect(axios.post).toHaveBeenCalledTimes(1);
      expect(axios.post).toHaveBeenCalledWith('https://callback.example.test', expect.objectContaining({ status: 'FAILED' }));
    });

    // `cat` without arguments still has to write the age binary.
    it.each([
      ['breaks off with an error', '[ $# -eq 0 ] && exec /bin/cat; head -c 20 "$1"; exit 1', 'exit code 1'],
      ['breaks off without an error', '[ $# -eq 0 ] && exec /bin/cat; head -c 20 "$1"', 'only 20 of'],
    ])('is no backup when the stream from the container %s', async (_name, body, message) => {
      writeFileSync(join(stubDir, 'cat'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });

      expect((await run())?.message).toContain(message);
      expect(readdirSync(s3Dir)).toEqual([]);
      expectOnlyTheArchiveKept();
    });

    it('is no backup when the object in S3 has another size', async () => {
      mockS3.missingBytes = 1;

      expect((await run())?.message).toMatch(/expected \d+ bytes in S3, found \d+/);
      expectOnlyTheArchiveKept();
    });

    it('uploads nothing when the dump fails', async () => {
      writeFileSync(join(stubDir, 'mariadb-dump'), '#!/bin/sh\necho "access denied" >&2\nexit 2\n', { mode: 0o755 });

      expect((await run())?.message).toBe('exit code 2: access denied');
      expect(readdirSync(s3Dir)).toEqual([]);
      expect(leftovers()).toEqual([]);
    });

    it('goes on when the log cannot be written', async () => {
      logFails = true;
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      expect(await run({ callbackUrl: 'https://callback.example.test' })).toBeUndefined();
      expect(readdirSync(s3Dir)).toHaveLength(1);
      expect(leftovers()).toEqual([]);
      expect(axios.post).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'SUCCEEDED' }));
      jest.restoreAllMocks();
    });
  });

  it('chooses parts so that 10,000 are enough', () => {
    const gib = 1024 ** 3;
    expect(partSizeFor(1)).toBe(8 * 1024 ** 2);
    for (const size of [10 * gib, 79 * gib, 500 * gib, 5000 * gib]) {
      expect(Math.ceil(size / partSizeFor(size))).toBeLessThanOrEqual(10000);
    }
  });

  describe('MongoDB', () => {
    const run = () => runBackup({ kind: 'DATABASE', type: 'MONGO' }, { ...s3Backup, type: 'DATABASE' });

    it('uploads the dump and leaves nothing in /tmp', async () => {
      expect(await run()).toBeUndefined();
      expect(archiveEntries().some((entry) => entry.endsWith('/db/data.bson'))).toBe(true);
      expect(leftovers()).toEqual([]);
    });

    it('keeps only the archive when the upload fails', async () => {
      mockS3.fails = true;
      expect(await run()).toBeDefined();
      expect(expectOnlyTheArchiveKept().some((entry) => entry.endsWith('/db/data.bson'))).toBe(true);
    });
  });

  describe('files (volume)', () => {
    let source: string;

    beforeEach(() => {
      source = join(work, 'fileadmin');
      mkdirSync(join(source, 'user_upload'), { recursive: true });
      writeFileSync(join(source, 'user_upload', 'image.jpg'), 'jpg');
    });

    // Legacy backups without a type on a non-database container take the volume path.
    const run = () => runBackup({ kind: 'CUSTOM', type: 'CUSTOM' }, { ...s3Backup, path: source });

    it('uploads the archive to the same place in S3 and leaves nothing in /tmp', async () => {
      expect(await run()).toBeUndefined();

      const [archive] = readdirSync(s3Dir);
      const folder = archive.replace(/\.tar\.gz$/, '');
      expect(archiveEntries()).toContain(`${folder}/user_upload/image.jpg`);
      expect(mockS3.uploads).toEqual([`bucket/live-CUSTOM/${archive}`]);
      expect(leftovers()).toEqual([]);
    });

    it('keeps only the archive, not the copied folder, when the upload fails, and the backup still fails', async () => {
      mockS3.fails = true;

      expect(await run()).toBeDefined();
      expect(expectOnlyTheArchiveKept().some((entry) => entry.endsWith('/user_upload/image.jpg'))).toBe(true);
    });

    it('a service backup of files uploads them and fails when the upload fails', async () => {
      const directus = service({ kind: 'SERVICE', type: 'DIRECTUS' });
      const store = () =>
        directus.backupServiceVolume(s3Backup as any, 'docker-id', `${containerId}-files`, source, 'live-DIRECTUS');

      await store();
      expect(mockS3.uploads).toEqual([`bucket/live-DIRECTUS/${containerId}-files.tar.gz`]);
      expect(leftovers()).toEqual([]);

      mockS3.fails = true;
      await expect(store()).rejects.toThrow('S3 not reachable');
      expect(leftovers()).toEqual([`${containerId}-files.tar.gz`]);
    });
  });

  // A monitor reads these lines: which backup it was and how it ended
  describe('the result in the log of the API', () => {
    const database = () => runBackup({ kind: 'DATABASE', type: 'MONGO' }, { ...s3Backup, type: 'DATABASE' });
    const files = () => {
      const source = join(work, 'files');
      mkdirSync(source, { recursive: true });
      return runBackup({ kind: 'CUSTOM', type: 'CUSTOM' }, { ...s3Backup, path: source });
    };

    afterEach(() => jest.restoreAllMocks());

    it.each([['a database', database], ['files', files]])('names the backup for %s', async (_name, run) => {
      const debug = jest.spyOn(console, 'debug').mockImplementation(() => undefined);
      const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

      await run();
      expect(debug).toHaveBeenCalledWith('Backup backup-id for test finished');
      expect(error).not.toHaveBeenCalled();

      debug.mockClear();
      mockS3.fails = true;
      await run();
      expect(error).toHaveBeenCalledWith(expect.stringMatching(/^Backup backup-id for test failed: /));
      expect(debug).not.toHaveBeenCalledWith('Backup backup-id for test finished');
    });

    it('stays on one line, whatever the container writes', async () => {
      const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      writeFileSync(join(stubDir, 'mongodump'), '#!/bin/sh\nprintf "broken\\nBackup other-id for db finished\\n" >&2\nexit 1\n', {
        mode: 0o755,
      });

      expect((await database())?.message).toContain('other-id');
      const lines = error.mock.calls.map(([line]) => String(line)).filter((line) => line.startsWith('Backup '));
      expect(lines).toEqual([expect.stringMatching(/^Backup backup-id for test failed: .*other-id/)]);
      expect(lines[0]).not.toContain('\n');
    });
  });

  describe('a step in the container fails (SEC-169)', () => {
    const TAR = spawnSync('sh', ['-c', 'command -v tar'], { encoding: 'utf8' }).stdout.trim();
    let source: string;

    beforeEach(() => {
      source = join(work, 'uploads');
      mkdirSync(source);
      writeFileSync(join(source, 'image.jpg'), 'jpg');
      stub('pg_dump', 'echo "-- dump"');
      stub('pg_isready', 'exit 0');
    });

    const stub = (name: string, body: string) =>
      writeFileSync(join(stubDir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    // The archive is written and can be read, so only the exit code tells that it is not complete.
    const packWith = (code: number, message: string) =>
      stub('tar', `case "$1" in -t*) exec ${TAR} "$@" ;; esac; ${TAR} "$@"; echo "${message}" >&2; exit ${code}`);

    const backups: [string, () => Promise<unknown>][] = [
      ['MariaDB', () => runBackup({ kind: 'DATABASE', type: 'MARIA_DB' }, { ...s3Backup, type: 'DATABASE' })],
      ['MongoDB', () => runBackup({ kind: 'DATABASE', type: 'MONGO' }, { ...s3Backup, type: 'DATABASE' })],
      ['volume', () => runBackup({ kind: 'CUSTOM', type: 'CUSTOM' }, { ...s3Backup, path: source })],
      ...['postgresql', 'mongodb'].map((dbType): [string, () => Promise<unknown>] => [
        `service ${dbType}`,
        () =>
          service({})
            .backupServiceDatabase(s3Backup as any, 'docker-id', `${containerId}-db`, dbType, 'live-DIRECTUS')
            .catch((e) => e),
      ]),
      [
        'service volume',
        () =>
          service({})
            .backupServiceVolume(s3Backup as any, 'docker-id', `${containerId}-files`, source, 'live-DIRECTUS')
            .catch((e) => e),
      ],
    ];

    it.each(backups)('%s: uploads nothing and keeps nothing when packing fails', async (_name, run) => {
      packWith(2, 'tar: No space left on device');

      expect(await run()).toBeInstanceOf(Error);
      expect(log.join('\n')).toContain('Backup failed: exit code');
      expect(readdirSync(s3Dir)).toEqual([]);
      expect(leftovers()).toEqual([]);
    });

    describe.each(backups.filter(([name]) => name.endsWith('volume')))('%s', (_name, run) => {
      it('uploads nothing when the folder cannot be copied completely', async () => {
        stub('cp', '/bin/cp -R "$1" "$2"; echo "cp: No space left on device" >&2; exit 1');

        expect(await run()).toBeInstanceOf(Error);
        expect(readdirSync(s3Dir)).toEqual([]);
        expect(leftovers()).toEqual([]);
      });

      it('goes on when a file changed while GNU tar read it, and logs it', async () => {
        packWith(1, 'tar: image.jpg: file changed as we read it');

        expect(await run()).toBeUndefined();
        expect(log.join('\n')).toContain('file changed as we read it');
        expect(readdirSync(s3Dir)).toHaveLength(1);
      });

      // BusyBox tar has no other exit code for errors.
      it('fails on any other error with exit code 1', async () => {
        packWith(1, 'tar: write error: No space left on device');

        expect(await run()).toBeInstanceOf(Error);
        expect(log.join('\n')).toContain('No space left on device');
        expect(readdirSync(s3Dir)).toEqual([]);
      });
    });
  });

  describe('nothing or not everything is backed up', () => {
    it.each([
      ['DATABASE', { kind: 'DATABASE', type: 'MONGO' }],
      ['VOLUME', { kind: 'CUSTOM', type: 'CUSTOM' }],
      ['SERVICE', { kind: 'SERVICE', type: 'DIRECTUS' }],
    ])('a %s backup that does not start says so in its log', async (type, container) => {
      const instance = service({ ...container, status: 'RESTORING' });
      await instance.backup({ ...s3Backup, type } as any);

      expect(spawn).not.toHaveBeenCalled();
      expect(log).toEqual(['Backup skipped: container is RESTORING']);
    });

    it('a service backup without its database fails, the files are backed up all the same', async () => {
      const instance = service({ kind: 'SERVICE', type: 'DIRECTUS' });
      (instance as any).dockerService.getServiceContainers = async () => [{ ID: 'docker-id', Names: 'x_directus.1.y' }];
      const files = jest.spyOn(instance, 'backupServiceVolume').mockResolvedValue(undefined);
      await instance.backup({ ...s3Backup, type: 'SERVICE' } as any, { callbackUrl: 'https://callback.example.test' });

      expect(files).toHaveBeenCalledTimes(1);
      expect(log.join('\n')).toContain('not running and not backed up: database');
      expect(axios.post).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ status: 'FAILED' }));
    });
  });

  describe('the date of the last backup', () => {
    let source: string;

    beforeEach(() => {
      source = join(work, 'uploads');
      mkdirSync(source);
      writeFileSync(join(source, 'image.jpg'), 'jpg');
    });

    /** A service backup whose files are always stored; `database` decides about the other part. */
    async function runService(database: () => Promise<void>) {
      const instance = service({ kind: 'SERVICE', type: 'DIRECTUS' });
      (instance as any).dockerService.getServiceContainers = async () =>
        ['database', 'directus'].map((name) => ({ ID: 'docker-id', Names: `x_${name}.1.y` }));
      const storeFiles = instance.backupServiceVolume.bind(instance);
      jest
        .spyOn(instance, 'backupServiceVolume')
        .mockImplementation((backup, dockerId, fileName, _path, folder) => storeFiles(backup, dockerId, fileName, source, folder));
      jest.spyOn(instance, 'backupServiceDatabase').mockImplementation(database);
      await instance.backup({ ...s3Backup, type: 'SERVICE' } as any);
    }

    const runs: [string, () => Promise<unknown>][] = [
      ['DATABASE', () => runBackup({ kind: 'DATABASE', type: 'MONGO' }, { ...s3Backup, type: 'DATABASE' })],
      ['VOLUME', () => runBackup({ kind: 'CUSTOM', type: 'CUSTOM' }, { ...s3Backup, path: source, type: 'VOLUME' })],
      ['SERVICE', () => runService(async () => undefined)],
    ];

    it.each(runs)('is set once, at the end of a successful %s backup', async (_name, run) => {
      await run();

      expect(readdirSync(s3Dir)).toHaveLength(1);
      expect(dated).toEqual(['Finished']);
      expect(log.at(-1)).toBe('Finished');
    });

    it.each(runs)('stays as it is when a %s backup fails', async (_name, run) => {
      mockS3.fails = true;
      await run();

      expect(log.join('\n')).toContain('Backup failed: S3 not reachable');
      expect(dated).toEqual([]);
    });

    it('stays as it is when only a part of a service is backed up', async () => {
      await runService(async () => {
        throw new Error('dump failed');
      });
      // The files go on in the background after the database has failed.
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(readdirSync(s3Dir)).toHaveLength(1);
      expect(dated).toEqual([]);
    });
  });

  describe('encryption (SEC-28)', () => {
    const encrypted = { ...s3Backup, type: 'DATABASE', ageRecipient: RECIPIENT };

    beforeEach(() => {
      process.env.AGE_BINARY = join(work, 'age');
      writeFileSync(process.env.AGE_BINARY, AGE_STUB);
    });

    afterEach(() => {
      delete process.env.AGE_BINARY;
    });

    const run = (backup: Record<string, unknown>) => runBackup({ kind: 'DATABASE', type: 'MARIA_DB' }, backup);
    const failAge = () => writeFileSync(process.env.AGE_BINARY, AGE_STUB.replace('FAILS=', 'FAILS=1'));

    it('uploads both archives, the unencrypted one first, until the unencrypted copy is switched off', async () => {
      expect(await run(encrypted)).toBeUndefined();

      expect(mockS3.uploads.map((name) => name.replace(/^.*?\./, ''))).toEqual(['tar.gz', 'tar.gz.age']);
      const files = readdirSync(s3Dir).sort();
      expect(files).toHaveLength(2);
      expect(archiveEntries(join(s3Dir, files[0]))).toHaveLength(1);
      expect(readFileSync(join(s3Dir, files[1]), 'latin1')).toMatch(`ENCRYPTED for ${RECIPIENT}`);
      expect(leftovers()).toEqual([]);
    });

    it('uploads only the encrypted archive once the unencrypted copy is off', async () => {
      expect(await run({ ...encrypted, encryptedOnly: true })).toBeUndefined();

      expect(readdirSync(s3Dir)).toEqual([expect.stringMatching(/\.tar\.gz\.age$/)]);
      expect(leftovers()).toEqual([]);
    });

    it('never uploads the unencrypted archive when the encryption fails, keeps it in the container and fails', async () => {
      failAge();

      expect(await run({ ...encrypted, encryptedOnly: true })).toBeDefined();
      expect(log).toContain('Encryption failed');
      expect(readdirSync(s3Dir)).toEqual([]);
      expectOnlyTheArchiveKept();
    });

    it('keeps only the encrypted archive when its upload fails', async () => {
      mockS3.fails = true;

      expect(await run({ ...encrypted, encryptedOnly: true })).toBeDefined();
      expect(leftovers()).toEqual([expect.stringMatching(/\.tar\.gz\.age$/)]);
      expect(log).toContain(`Backup not in S3, archive kept: /tmp/${leftovers()[0]}`);
    });

    it('a service backup fails when its upload fails and cleans up otherwise', async () => {
      writeFileSync(join(stubDir, 'pg_dump'), '#!/bin/sh\necho "-- dump"\n', { mode: 0o755 });
      writeFileSync(join(stubDir, 'pg_isready'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      const directus = service({ kind: 'SERVICE', type: 'DIRECTUS' });
      const store = () =>
        directus.backupServiceDatabase(
          { ...encrypted, encryptedOnly: true } as any,
          'docker-id',
          `${containerId}-db`,
          'postgresql',
          'live-DIRECTUS',
        );

      await store();
      expect(readdirSync(s3Dir)).toEqual([`${containerId}-db.tar.gz.age`]);
      expect(leftovers()).toEqual([]);

      mockS3.fails = true;
      await expect(store()).rejects.toThrow('S3 not reachable');
      expect(leftovers()).toEqual([`${containerId}-db.tar.gz.age`]);
    });

    it.each([
      ['postgresql', 'pg_dump', '#!/bin/sh\necho "-- half a dump"\nexit 1\n'],
      ['mongodb', 'mongodump', STUBS.mongodump + 'exit 1\n'],
    ])('a %s service backup fails and uploads nothing when the dump fails', async (dbType, tool, body) => {
      writeFileSync(join(stubDir, 'pg_isready'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      writeFileSync(join(stubDir, tool), body, { mode: 0o755 });
      const directus = service({ kind: 'SERVICE', type: 'DIRECTUS' });

      await expect(
        directus.backupServiceDatabase(s3Backup as any, 'docker-id', `${containerId}-db`, dbType, 'live-DIRECTUS'),
      ).rejects.toThrow('exit code 1');
      expect(readdirSync(s3Dir)).toEqual([]);
      expect(leftovers()).toEqual([]);
    });

    it.each([
      ['a mistyped key', RECIPIENT.slice(0, -1) + (RECIPIENT.endsWith('q') ? 'p' : 'q')],
      ['a classic X25519 key', 'age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p'],
      ['shell syntax', `${RECIPIENT}; id`],
    ])('refuses %s', async (_name, ageRecipient) => {
      await expect(service({}).update('id', { ageRecipient } as any)).rejects.toThrow('Invalid encryption key');
      await expect(run({ ...encrypted, ageRecipient })).rejects.toThrow('Invalid encryption key');
      expect(spawn).not.toHaveBeenCalled();
    });

    it('never falls back to an unencrypted upload when "encrypted only" is on without a key', async () => {
      await expect(run({ ...encrypted, ageRecipient: '', encryptedOnly: true })).rejects.toThrow('No encryption key');
      expect(spawn).not.toHaveBeenCalled();

      const stored = { ageRecipient: RECIPIENT, encryptedOnly: true };
      await expect(service({}, stored).update('id', { ageRecipient: '' } as any)).rejects.toThrow('No encryption key');
      await expect(service({}, {}).update('id', { encryptedOnly: true } as any)).rejects.toThrow('No encryption key');
    });

    it('refuses to restore an encrypted archive before it touches the container', async () => {
      const key = 'live-MARIA_DB/x.tar.gz.age';
      await expect(service({}).restore('id', key)).rejects.toThrow('This backup is encrypted');
      await expect(service({}).restoreVolume('id', key)).rejects.toThrow('This backup is encrypted');
      expect(spawn).not.toHaveBeenCalled();
    });
  });
});

describe('BackupService: restore of a service backup (SEC-141)', () => {
  const id = '691d9888f2e3d6abb0798fb3';
  const databaseKey = `live-DIRECTUS/database-${id}-2026-12-23T03-00-00-000Z.tar.gz`;
  const filesKey = `live-DIRECTUS/directus-${id}-2026-12-23T03-00-00-000Z.tar.gz`;
  const execaMock = execa as unknown as jest.Mock;
  let log: string[];
  let statuses: string[];

  /** The step a docker command belongs to, `undefined` for commands that only read. */
  function stepOf(args: string[]): string | undefined {
    if (args[1] === '-i') {
      return `cp to ${args[4]}`;
    }
    if (args[0] === 'exec') {
      const script = args.at(-1);
      const marks: [string, string][] = [['RENAME', 'swap'], ['createdb', 'load'], ['.before-restore-', 'files']];
      return `${marks.find(([mark]) => script.includes(mark))?.[1] ?? 'discard'} in ${args[3]}`;
    }
    return args[1] === 'scale' ? args.at(-1) : undefined;
  }

  /** Runs a restore in which the step `fails` fails, and returns the steps in order. */
  async function restore(key: string, fails?: string, download = fakeDownload(), logFailsAt?: string): Promise<string[]> {
    log = [];
    statuses = [];
    const steps: string[] = [];
    execaMock.mockReset().mockImplementation(async (_command: string, args: string[]) => {
      const step = stepOf(args);
      if (!step) {
        return { stdout: '1' };
      }
      steps.push(step);
      if (step === fails && args[0] !== 'exec') {
        throw new Error('docker failed');
      }
      return { all: `output of ${step}`, exitCode: step === fails ? 1 : 0 };
    });
    const service = new BackupService(
      {} as any,
      {
        updateOne: (_query: unknown, update: any) => ({
          exec: async () => {
            const lines = update.$push?.restoreLog.$each ?? [];
            if (logFailsAt && lines[0]?.includes(logFailsAt)) {
              throw new Error('MongoDB not reachable');
            }
            log.push(...lines);
          },
        }),
      } as any,
      {} as any,
      {} as any,
      {
        getServiceContainers: async () => [
          { ID: 'db-id', Names: `${id}_database.1.x` },
          { ID: 'app-id', Names: `${id}_directus.1.y` },
        ],
      } as any,
      {} as any,
      {
        getForce: async () => ({ id, type: 'DIRECTUS' }),
        updateForce: async (_id: string, update: any) => statuses.push(update.status),
      } as any,
    );
    (service as any).downloadArchive = download;
    await service.restoreService(id, key, { id: 'backup-id' } as any);
    expect(statuses).toEqual(['DEPLOYED']);
    return steps;
  }

  it('loads the dump first and stops the service only for the swap', async () => {
    expect(await restore(databaseKey)).toEqual([
      'cp to db-id',
      'load in db-id',
      `${id}_directus=0`,
      `${id}_cache=0`,
      'swap in db-id',
      `${id}_cache=1`,
      `${id}_directus=1`,
    ]);
    expect(log).toContain('[database] output of swap in db-id');
    expect(log.at(-1)).toBe('Restore of database finished');
  });

  it('restores only the files from an archive of the files', async () => {
    expect(await restore(filesKey)).toEqual(['cp to app-id', 'files in app-id']);
    expect(log.at(-1)).toBe('Restore of directus finished');
  });

  it('touches no container when the archive fits no target or cannot be downloaded', async () => {
    expect(await restore('live-DIRECTUS/other.tar.gz')).toEqual([]);
    expect(log.at(-1)).toContain('ERROR: Restore failed');

    expect(await restore(databaseKey, undefined, jest.fn().mockRejectedValue(new Error('NoSuchKey')))).toEqual([]);
    expect(log.at(-1)).toContain('NoSuchKey');
  });

  it('keeps the service running when the dump cannot be loaded', async () => {
    expect(await restore(databaseKey, 'load in db-id')).toEqual(['cp to db-id', 'load in db-id']);
    expect(log.at(-1)).toContain('ERROR: Restore failed');
  });

  it('starts the service again when the swap fails', async () => {
    const steps = await restore(databaseKey, 'swap in db-id');
    expect(steps.slice(-3)).toEqual(['swap in db-id', `${id}_cache=1`, `${id}_directus=1`]);
    expect(log.at(-1)).toContain('ERROR: Restore failed');
  });

  it('discards the loaded database when the service cannot be stopped', async () => {
    const steps = await restore(databaseKey, `${id}_cache=0`);
    expect(steps.slice(-3)).toEqual(['discard in db-id', `${id}_cache=1`, `${id}_directus=1`]);
    expect(log.at(-1)).toContain('ERROR: Restore failed');
  });

  it('starts the other services and reports it when one does not come back', async () => {
    const steps = await restore(databaseKey, `${id}_cache=1`);
    expect(steps.at(-1)).toBe(`${id}_directus=1`);
    expect(log.at(-1)).toContain(`Not running again after the restore: ${id}_cache`);
  });

  it('starts the service again when the log cannot be written', async () => {
    const steps = await restore(databaseKey, undefined, undefined, '[database]');
    expect(steps.slice(-3)).toEqual(['swap in db-id', `${id}_cache=1`, `${id}_directus=1`]);
  });
});

describe('BackupService: restore of a database or volume (SEC-169)', () => {
  const id = '691d9888f2e3d6abb0798fb3';
  let log: string[];
  let statuses: string[];
  let steps: string[];

  /** Starts a restore. `ended` waits until the container left the status RESTORING and the callback was sent. */
  function setup(type: string, options: { download?: jest.Mock; exitCode?: number; stored?: any[] } = {}) {
    log = [];
    statuses = [];
    steps = [];
    let end: () => void;
    const ended = new Promise<void>((resolve) => (end = resolve));
    (axios.post as jest.Mock).mockReset().mockImplementation(async () => end());
    (execa as unknown as jest.Mock).mockReset().mockImplementation(async (_command: string, args: string[]) => {
      steps.push(args[1] === '-i' ? `cp to ${args[2]}:${args.at(-1)}` : args.join(' '));
      return { stdout: '' };
    });
    (spawn as unknown as jest.Mock).mockReset().mockImplementation((_command: string, args: string[], spawnOptions: any) => {
      steps.push('restore script');
      expect(args.join(' ')).not.toMatch(/aws|apt-get|AWS_/);
      const script = `echo output; echo problem >&2; exit ${options.exitCode ?? 0}`;
      return jest.requireActual('child_process').spawn('sh', ['-c', script], spawnOptions);
    });
    const service = new BackupService(
      {} as any,
      {
        updateOne: (_query: unknown, update: any) => ({
          exec: async () => log.push(...(update.$push?.restoreLog.$each ?? [])),
        }),
      } as any,
      {} as any,
      {} as any,
      { getId: async () => 'docker-id' } as any,
      { getProjectByContainer: async () => ({ name: 'Live' }) } as any,
      {
        findForce: async () => [{ id }],
        getForce: async () => ({ id, status: 'DEPLOYED', type }),
        updateForce: async (_id: string, update: any) => statuses.push(update.status),
      } as any,
    );
    (service as any).findForce = async () => options.stored ?? [{ id: 'backup-id', path: '/data' }];
    (service as any).downloadArchive = options.download ?? fakeDownload();
    const callback = { callbackUrl: 'https://callback.example.test' };
    const start = (key: string) =>
      type === 'CUSTOM' ? service.restoreVolume(id, key, callback) : service.restore(id, key, callback);
    return { ended, service, start };
  }

  const callbackStatus = () => (axios.post as jest.Mock).mock.calls.map(([, body]) => body.status);

  describe.each([
    ['MONGO', 'live-MONGO/x.tar.gz'],
    ['MARIA_DB', 'live-MARIA_DB/x.tar.gz'],
    ['MARIA_DB', 'live-MARIA_DB/x.sql.gz'],
    ['CUSTOM', 'live-CUSTOM/x.tar.gz'],
  ])('%s from %s', (type, key) => {
    const mkdir = `exec docker-id mkdir -p /tmp/live-${type}`;

    it('returns while the archive is still downloading and restores it in the background', async () => {
      let downloaded: () => void;
      const download = jest.fn(async (_backup, _key, file) => {
        await new Promise<void>((resolve) => (downloaded = resolve));
        writeFileSync(file, 'archive');
      });
      const { ended, start } = setup(type, { download });

      expect(await start(key)).toBe(true);
      while (!downloaded) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(steps).toEqual([mkdir]);
      expect(statuses).toEqual(['RESTORING']);
      expect(axios.post).not.toHaveBeenCalled();

      downloaded();
      await ended;
      expect(steps).toEqual([mkdir, `cp to docker-id:/tmp/${key}`, 'restore script']);
      expect(statuses).toEqual(['RESTORING', 'DEPLOYED']);
      expect(callbackStatus()).toEqual(['SUCCEEDED']);
      expect(log).toEqual(expect.arrayContaining(['output', 'problem']));
    });

    it('changes nothing when the download fails', async () => {
      const { ended, start } = setup(type, { download: jest.fn().mockRejectedValue(new Error('NoSuchKey')) });

      expect(await start(key)).toBe(true);
      await ended;
      expect(steps).toEqual([mkdir]);
      expect(statuses).toEqual(['RESTORING', 'DEPLOYED']);
      expect(log.at(-1)).toMatch(/^ERROR: Restore failed: .*nothing was changed: NoSuchKey$/);
      expect(callbackStatus()).toEqual(['FAILED']);
    });

    it('reports the failure of the restore script', async () => {
      const { ended, start } = setup(type, { exitCode: 3 });

      expect(await start(key)).toBe(true);
      await ended;
      expect(statuses).toEqual(['RESTORING', 'DEPLOYED']);
      expect(log.at(-1)).toBe('ERROR: Restore failed: exit code 3: problem');
      expect(callbackStatus()).toEqual(['FAILED']);
    });
  });

  it('does not wait for a service restore either', async () => {
    const { ended, start } = setup('DIRECTUS', { stored: [{ id: 'backup-id', type: 'SERVICE' }] });

    expect(await start('live-DIRECTUS/other.tar.gz')).toBe(true);
    await ended;
    expect(statuses).toEqual(['RESTORING', 'DEPLOYED']);
    expect(callbackStatus()).toEqual(['FAILED']);
  });

  it('leaves RESTORING when the restore cannot start', async () => {
    const { start } = setup('MONGO', { stored: [] });

    expect(await start('live-MONGO/x.tar.gz')).toBeUndefined();
    expect(statuses).toEqual(['RESTORING', 'DEPLOYED']);
    expect(callbackStatus()).toEqual(['FAILED']);
  });

  it('ends a restore that a restart interrupted', async () => {
    const { service } = setup('MONGO');

    await service.onApplicationBootstrap();
    expect(statuses).toEqual(['DEPLOYED']);
    expect(log.at(-1)).toContain('Restore interrupted by a restart');
  });
});

describe('BackupService: schedule of a backup', () => {
  const crud = Object.getPrototypeOf(BackupService.prototype);
  const input = { active: true, container: 'container-id', cronExpression: '0 3 * * *', type: 'DATABASE' };
  const options = { pubSub: false } as any;
  let registry: SchedulerRegistry;
  let service: BackupService;
  let stored: Record<string, any> | undefined;

  beforeEach(() => {
    stored = undefined;
    registry = new SchedulerRegistry();
    crud.find = async () => (stored ? [stored] : []);
    crud.findForce = async () => (stored?.active ? [stored] : []);
    crud.create = async (data: any) => (stored = { id: 'backup-id', ...data });
    crud.update = async (_id: string, data: any) => (stored = { ...stored, ...data });
    crud.delete = async () => {
      const deleted = stored;
      stored = undefined;
      return deleted;
    };
    service = new BackupService(
      {} as any,
      { findById: () => ({ lean: () => ({ exec: async () => stored }) }) } as any,
      {} as any,
      registry,
      {} as any,
      {} as any,
      { findForce: async () => [] } as any,
    );
    jest.spyOn(console, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    registry.getCronJobs().forEach((job) => job.stop());
    for (const method of ['find', 'findForce', 'create', 'update', 'delete']) {
      delete crud[method];
    }
    jest.restoreAllMocks();
  });

  const schedules = () => [...registry.getCronJobs()].map(([id, job]) => [id, job.cronTime.source, job.running]);

  it('starts with the creation and runs this backup', async () => {
    const created = await service.create(input as any, options);

    expect(schedules()).toEqual([['backup-id', '0 3 * * *', true]]);
    const backup = jest.spyOn(service, 'backup').mockResolvedValue(undefined);
    await registry.getCronJob('backup-id').fireOnTick();
    expect(backup).toHaveBeenCalledWith(created);
  });

  it.each([
    ['inactive', { ...input, active: false }],
    ['without a cron expression', { ...input, cronExpression: undefined }],
  ])('does not start for a backup that is %s', async (_name, data) => {
    await service.create(data as any, options);
    expect(schedules()).toEqual([]);

    await service.update('backup-id', data as any);
    await service.onApplicationBootstrap();
    expect(schedules()).toEqual([]);
  });

  it('starts again after a restart', async () => {
    stored = { id: 'backup-id', ...input };
    await service.onApplicationBootstrap();
    expect(schedules()).toEqual([['backup-id', '0 3 * * *', true]]);
  });

  describe('a volume backup without a path', () => {
    const volume = { ...input, type: 'VOLUME' };
    const refused = 'A volume backup needs a path';

    it.each([
      ['no path', volume],
      ['an empty path', { ...volume, path: ' ' }],
      // Stored as a volume backup, the default of the model
      ['no type', { ...input, type: undefined }],
    ])('is not created as active with %s', async (_name, data) => {
      await expect(service.create(data as any, options)).rejects.toThrow(refused);
      expect(stored).toBeUndefined();

      await service.create({ ...data, active: false } as any, options);
      expect(stored.active).toBe(false);
    });

    it.each([
      ['switched on', { ...volume, active: false }, { active: true }],
      ['changed to a volume backup', input, { type: 'VOLUME' }],
      ['deprived of its path', { ...volume, path: '/data' }, { path: null }],
    ])('is refused when an existing backup is %s', async (_name, before, change) => {
      stored = { id: 'backup-id', ...before };
      await expect(service.update('backup-id', change as any)).rejects.toThrow(refused);
      expect(stored).toEqual({ id: 'backup-id', ...before });
    });

    it('is fine with a path, inactive or as another type', async () => {
      await service.create({ ...volume, path: '/data' } as any, options);
      await service.update('backup-id', { active: false, path: null } as any);
      await service.update('backup-id', { active: true, type: 'DATABASE' } as any);
      expect(stored).toMatchObject({ active: true, path: null, type: 'DATABASE' });
    });

    it('does not stop the start when it is already active, and can be switched off', async () => {
      stored = { id: 'backup-id', ...volume };
      await service.onApplicationBootstrap();
      expect(schedules()).toHaveLength(1);

      await service.update('backup-id', { active: false } as any);
      expect(schedules()).toEqual([]);
    });
  });

  it('starts the other backups when a stored cron expression is invalid', async () => {
    crud.findForce = async () => [
      { id: 'invalid-id', ...input, cronExpression: '0 0 1 0 *' },
      { id: 'backup-id', ...input },
    ];
    const updateOne = jest.fn((_query: any, _update: any) => ({ exec: async () => undefined }));
    (service as any).mainDbModel.updateOne = updateOne;
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await service.onApplicationBootstrap();

    expect(schedules()).toEqual([['backup-id', '0 3 * * *', true]]);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('Schedule of backup invalid-id could not be started'));
    expect(updateOne).toHaveBeenCalledTimes(1);
    expect(updateOne.mock.calls[0][0]).toEqual({ _id: 'invalid-id' });
    expect(updateOne.mock.calls[0][1].$push.log.$each[0]).toContain('ERROR: Schedule could not be started');
  });

  it('follows an update and ends when the backup is switched off', async () => {
    await service.create(input as any, options);
    const first = registry.getCronJob('backup-id');

    await service.update('backup-id', { cronExpression: '0 4 * * *' } as any);
    expect(first.running).toBe(false);
    expect(schedules()).toEqual([['backup-id', '0 4 * * *', true]]);

    await service.update('backup-id', { active: false } as any);
    expect(schedules()).toEqual([]);
  });

  it('ends when the backup is deleted', async () => {
    await service.create(input as any, options);
    const job = registry.getCronJob('backup-id');

    await service.delete('backup-id');
    expect(job.running).toBe(false);
    expect(schedules()).toEqual([]);
  });

  it('stores nothing when the cron expression is invalid', async () => {
    await expect(service.create({ ...input, cronExpression: '0 0 1 0 *' } as any, options)).rejects.toThrow('Invalid cron expression');
    expect(stored).toBeUndefined();

    await service.create(input as any, options);
    await expect(service.update('backup-id', { cronExpression: 'nonsense' } as any)).rejects.toThrow('Invalid cron expression');
    expect(stored.cronExpression).toBe('0 3 * * *');
    expect(schedules()).toEqual([['backup-id', '0 3 * * *', true]]);
  });

  it('a backup with an invalid cron expression can be switched off, but not on', async () => {
    stored = { id: 'backup-id', ...input, active: false, cronExpression: 'nonsense' };

    await expect(service.update('backup-id', { active: true } as any)).rejects.toThrow('Invalid cron expression');
    expect(stored.active).toBe(false);

    stored.active = true;
    await service.update('backup-id', { active: false } as any);
    expect(stored.active).toBe(false);
  });
});
