import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

// The backup chains run inside the backed-up container via `docker exec … sh -c <script>`. These tests take the script
// the service hands to `docker exec`, run it in a local shell with stand-ins for aws, mariadb-dump and mongodump, and
// check what a container would keep in /tmp afterwards (DEV-4397) and what would reach S3.
jest.mock('child_process', () => {
  const actual = jest.requireActual('child_process');
  return {
    ...actual,
    spawn: jest.fn(() => ({ stdout: { on: jest.fn() }, stderr: { on: jest.fn() }, on: jest.fn() })),
  };
});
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
jest.mock('@aws-sdk/client-s3', () => ({}));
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
import { execa } from 'execa';
import { BackupService } from './backup.service';

const STUBS: Record<string, string> = {
  // `aws s3 cp <local> <s3-uri>` copies into the fake bucket, `aws s3 ls <s3-uri>` looks there.
  aws: `#!/bin/sh
echo "aws $*" >> "$DP_TEST_S3_DIR/../aws.log"
case "$1 $2" in
  "s3 cp") [ -n "$DP_TEST_S3_FAIL" ] && exit 1; /bin/cp "$3" "$DP_TEST_S3_DIR/$(basename "$4")" ;;
  "s3 ls") [ -f "$DP_TEST_S3_DIR/$(basename "$3")" ] && echo "1 $(basename "$3")" || exit 1 ;;
esac
exit 0
`,
  'apt-get': '#!/bin/sh\nexit 0\n',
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
if [ -n "$DP_TEST_AGE_FAIL" ]; then echo partial > "$4"; echo "age: error"; exit 1; fi
{ echo "ENCRYPTED for $2"; /bin/cat "$5"; } > "$4"
`;

// Public key of a throwaway `age-keygen -pq` pair, the private key was never kept.
const RECIPIENT = readFileSync(join(__dirname, '../../../../tests/fixtures/age-recipient.txt'), 'utf8').trim();

describe('BackupService: /tmp of the backed-up container after a backup (DEV-4397)', () => {
  let work: string;
  let s3Dir: string;
  let stubDir: string;
  let containerId: string;
  let seq = 0;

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
    (spawn as unknown as jest.Mock).mockClear();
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
        updateOne: () => ({ exec: async () => undefined }),
      } as any,
      {} as any,
      {} as any,
      { getId: async () => 'docker-id' } as any,
      { getProjectByContainer: async () => ({ name: 'Live' }) } as any,
      { get: async () => ({ id: containerId, name: 'test', status: 'DEPLOYED', ...container }) } as any,
    );
  }

  /** The script the service handed to `docker exec <id> sh -c`. */
  function dockerExecScript(): string {
    const calls = (spawn as unknown as jest.Mock).mock.calls;
    expect(calls).toHaveLength(1);
    const [command, args, options] = calls[0];
    expect(command).toBe('docker');
    const flags = args.slice(0, args.indexOf('docker-id'));
    expect(flags[0]).toBe('exec');
    // The S3 credentials reach only this process: by name in the arguments, by value in the environment of the client.
    expect(flags.join(' ')).toContain('-e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION');
    expect(options.env).toMatchObject({ AWS_ACCESS_KEY_ID: 'S3KEYID', AWS_SECRET_ACCESS_KEY: 'S3SECRET' });
    expect(args.join(' ')).not.toMatch(/S3KEYID|S3SECRET|aws configure/);
    expect(args.slice(flags.length, -1)).toEqual(['docker-id', 'sh', '-c']);
    return args.at(-1);
  }

  function runInContainer(script: string, options: { ageFails?: boolean; s3Fails?: boolean } = {}) {
    return spawnSync('sh', ['-c', script], {
      encoding: 'utf8',
      // Stand-in for the age binary, which the service passes over stdin.
      input: AGE_STUB,
      env: {
        ...process.env,
        DP_TEST_AGE_FAIL: options.ageFails ? '1' : '',
        PATH: `${stubDir}:${process.env.PATH}`,
        DP_TEST_S3_DIR: s3Dir,
        DP_TEST_S3_FAIL: options.s3Fails ? '1' : '',
      },
    });
  }

  function archiveEntries(archive = join(s3Dir, readdirSync(s3Dir)[0])): string[] {
    return spawnSync('tar', ['-tzf', archive], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  }

  /** After a failed upload only the complete archive stays in /tmp, so the backup of that night is not lost. */
  function expectOnlyTheArchiveKept(stdout: string): string[] {
    const kept = leftovers();
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatch(new RegExp(`^${containerId}-[0-9TZ-]+\\.tar\\.gz$`));
    expect(stdout).toContain(`Backup not in S3, archive kept: /tmp/${kept[0]}`);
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
    const run = async (options?: { s3Fails?: boolean }) => {
      await service({ kind: 'DATABASE', type: 'MARIA_DB' }).backup({ ...s3Backup, type: 'DATABASE' } as any);
      return runInContainer(dockerExecScript(), options);
    };

    it('uploads the dump to the same place in S3 and leaves nothing in /tmp', async () => {
      const result = await run();

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('File verified in S3');
      expect(result.stdout).toContain('Finished');
      const [archive] = readdirSync(s3Dir);
      expect(archive).toMatch(new RegExp(`^${containerId}-[0-9TZ-]+\\.tar\\.gz$`));
      expect(archiveEntries()).toEqual([archive.replace(/\.tar\.gz$/, '.sql')]);
      expect(readFileSync(join(work, 'aws.log'), 'utf8')).toContain(
        `s3 cp /tmp/${archive} s3://bucket/live-MARIA_DB/${archive} --region eu-central-1 --endpoint-url https://s3.example.test`,
      );
      expect(leftovers()).toEqual([]);
    });

    it('prints no credentials into the backup log when the container has no .env file', async () => {
      rmSync(join(work, 'projects', containerId, '.env'));
      process.env.DP_TEST_SECRET = 'must-not-be-logged';
      const result = await run();
      delete process.env.DP_TEST_SECRET;

      expect(result.status).toBe(0);
      expect(result.stdout + result.stderr).not.toContain('must-not-be-logged');
    });

    it('keeps only the archive of the dump when the upload fails, and the backup still fails', async () => {
      const result = await run({ s3Fails: true });

      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('S3 upload failed');
      expect(readdirSync(s3Dir)).toEqual([]);
      const entries = expectOnlyTheArchiveKept(result.stdout);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatch(/\.sql$/);
    });
  });

  describe('MongoDB', () => {
    it('uploads the dump and leaves nothing in /tmp; when the upload fails only the archive stays', async () => {
      await service({ kind: 'DATABASE', type: 'MONGO' }).backup({ ...s3Backup, type: 'DATABASE' } as any);
      const script = dockerExecScript();

      expect(runInContainer(script).status).toBe(0);
      expect(archiveEntries().some((entry) => entry.endsWith('/db/data.bson'))).toBe(true);
      expect(leftovers()).toEqual([]);

      rmSync(s3Dir, { recursive: true, force: true });
      mkdirSync(s3Dir);
      const failed = runInContainer(script, { s3Fails: true });
      expect(failed.status).not.toBe(0);
      expect(expectOnlyTheArchiveKept(failed.stdout).some((entry) => entry.endsWith('/db/data.bson'))).toBe(true);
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
    const run = async (options?: { s3Fails?: boolean }) => {
      await service({ kind: 'CUSTOM', type: 'CUSTOM' }).backup({ ...s3Backup, path: source } as any);
      return runInContainer(dockerExecScript(), options);
    };

    it('uploads the archive to the same place in S3 and leaves nothing in /tmp', async () => {
      const result = await run();

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('File verified in S3');
      const [archive] = readdirSync(s3Dir);
      const folder = archive.replace(/\.tar\.gz$/, '');
      expect(archiveEntries()).toContain(`${folder}/user_upload/image.jpg`);
      expect(readFileSync(join(work, 'aws.log'), 'utf8')).toContain(
        `s3 cp /tmp/${archive} s3://bucket/live-CUSTOM/${archive} --region eu-central-1 --endpoint-url https://s3.example.test`,
      );
      expect(leftovers()).toEqual([]);
    });

    it('keeps only the archive, not the copied folder, when the upload fails, and the backup still fails', async () => {
      const result = await run({ s3Fails: true });

      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('S3 upload failed');
      expect(expectOnlyTheArchiveKept(result.stdout).some((entry) => entry.endsWith('/user_upload/image.jpg'))).toBe(true);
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

    const run = async (backup: Record<string, unknown>, options?: { ageFails?: boolean; s3Fails?: boolean }) => {
      await service({ kind: 'DATABASE', type: 'MARIA_DB' }).backup(backup as any);
      return runInContainer(dockerExecScript(), options);
    };

    it('uploads both archives until the unencrypted copy is switched off', async () => {
      const result = await run(encrypted);

      expect(result.status).toBe(0);
      const files = readdirSync(s3Dir).sort();
      expect(files.map((name) => name.replace(/^.*?\./, ''))).toEqual(['tar.gz', 'tar.gz.age']);
      expect(archiveEntries(join(s3Dir, files[0]))).toHaveLength(1);
      expect(readFileSync(join(s3Dir, files[1]), 'latin1')).toMatch(`ENCRYPTED for ${RECIPIENT}`);
      expect(leftovers()).toEqual([]);
    });

    it('uploads only the encrypted archive once the unencrypted copy is off', async () => {
      const result = await run({ ...encrypted, encryptedOnly: true });

      expect(result.status).toBe(0);
      expect(readdirSync(s3Dir)).toEqual([expect.stringMatching(/\.tar\.gz\.age$/)]);
      expect(leftovers()).toEqual([]);
    });

    it('never uploads the unencrypted archive when the encryption fails, keeps it in the container and fails', async () => {
      const result = await run({ ...encrypted, encryptedOnly: true }, { ageFails: true });

      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain('Encryption failed');
      expect(readdirSync(s3Dir)).toEqual([]);
      expectOnlyTheArchiveKept(result.stdout);
    });

    it('keeps only the encrypted archive when its upload fails', async () => {
      const result = await run({ ...encrypted, encryptedOnly: true }, { s3Fails: true });

      expect(result.status).not.toBe(0);
      expect(leftovers()).toEqual([expect.stringMatching(/\.tar\.gz\.age$/)]);
      expect(result.stdout).toContain(`Backup not in S3, archive kept: /tmp/${leftovers()[0]}`);
    });

    it('a service backup fails when its upload fails and cleans up otherwise', async () => {
      writeFileSync(join(stubDir, 'pg_dump'), '#!/bin/sh\necho "-- dump"\n', { mode: 0o755 });
      writeFileSync(join(stubDir, 'pg_isready'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      const directus = service({ kind: 'SERVICE', type: 'DIRECTUS' });
      directus.backupServiceDatabase(
        { ...encrypted, encryptedOnly: true } as any,
        'docker-id',
        `${containerId}-db`,
        'postgresql',
        'live-DIRECTUS',
      );
      const script = dockerExecScript();

      expect(runInContainer(script).status).toBe(0);
      expect(readdirSync(s3Dir)).toEqual([`${containerId}-db.tar.gz.age`]);
      expect(leftovers()).toEqual([]);

      expect(runInContainer(script, { s3Fails: true }).status).not.toBe(0);
      expect(leftovers()).toEqual([`${containerId}-db.tar.gz.age`]);
    });

    it.each([
      ['postgresql', 'pg_dump', '#!/bin/sh\necho "-- half a dump"\nexit 1\n'],
      ['mongodb', 'mongodump', STUBS.mongodump + 'exit 1\n'],
    ])('a %s service backup fails and uploads nothing when the dump fails', (dbType, tool, body) => {
      writeFileSync(join(stubDir, 'pg_isready'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      writeFileSync(join(stubDir, tool), body, { mode: 0o755 });
      const directus = service({ kind: 'SERVICE', type: 'DIRECTUS' });
      directus.backupServiceDatabase(s3Backup as any, 'docker-id', `${containerId}-db`, dbType, 'live-DIRECTUS');

      expect(runInContainer(dockerExecScript()).status).not.toBe(0);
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
    if (args[0] === 'cp') {
      return `cp to ${args[2].split(':')[0]}`;
    }
    if (args[0] === 'exec') {
      const script = args.at(-1);
      const marks: [string, string][] = [['RENAME', 'swap'], ['createdb', 'load'], ['.before-restore-', 'files']];
      return `${marks.find(([mark]) => script.includes(mark))?.[1] ?? 'discard'} in ${args[3]}`;
    }
    return args[1] === 'scale' ? args.at(-1) : undefined;
  }

  /** Runs a restore in which the step `fails` fails, and returns the steps in order. */
  async function restore(key: string, fails?: string, download = jest.fn(), logFailsAt?: string): Promise<string[]> {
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
