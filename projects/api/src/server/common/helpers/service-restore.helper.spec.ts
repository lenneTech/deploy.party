import { spawnSync } from 'child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { postgresLoadScript, postgresSwapScript, restoreTargetOf, volumeRestoreScript } from './service-restore.helper';

const ID = '691d9888f2e3d6abb0798fb3';
const TARGETS = [{ containerName: 'database' }, { containerName: 'directus' }];

describe('restoreTargetOf', () => {
  it.each([
    [`live-DIRECTUS/database-${ID}-2026-12-23T03-00-00-000Z.tar.gz`, 'database'],
    [`live-DIRECTUS/directus-${ID}-2026-12-23T03-00-00-000Z.tar.gz`, 'directus'],
    [`live-DIRECTUS/directus-${ID}-2026-12-23T03-00-00-000Z.tar.gz.age`, undefined],
    [`live-DIRECTUS/${ID}-2026-12-23T03-00-00-000Z.tar.gz`, undefined],
    ['live-DIRECTUS/database.tar.gz', undefined],
    [undefined, undefined],
  ])('%s belongs to %s', (key, expected) => {
    expect(restoreTargetOf(TARGETS, key)?.containerName).toBe(expected);
  });
});

describe('restore scripts', () => {
  it.each(['', '../x', 'a b', 'a;id', '$(id)', '-rf'])('refuse the name %j', (name) => {
    expect(() => postgresLoadScript(name, '1')).toThrow('Refusing');
    expect(() => postgresSwapScript(name)).toThrow('Refusing');
    expect(() => volumeRestoreScript(name, '1', '/data')).toThrow('Refusing');
    expect(() => volumeRestoreScript('a', '1', name)).toThrow('Refusing');
  });

  it('remove only the newly created database, never the running one', () => {
    const scripts = `${postgresLoadScript('r', '1')}\n${postgresSwapScript('1')}`;
    const removed = [...scripts.matchAll(/dropdb --if-exists (\S+)/g)].map((match) => match[1]);

    expect(removed).toEqual(['restore_1', 'restore_1']);
    expect(scripts.match(/dropdb/g)).toHaveLength(removed.length);
  });
});

describe('volumeRestoreScript', () => {
  let work: string;
  let volume: string;
  let name: string;

  beforeEach(() => {
    work = realpathSync(mkdtempSync(join(tmpdir(), 'dp-restore-spec-')));
    volume = join(work, 'uploads');
    name = `dp-restore-spec-${process.pid}-${Date.now()}`;
    mkdirSync(volume);
    writeFileSync(join(volume, 'a.txt'), 'current');
    writeFileSync(join(volume, 'new.txt'), 'new');
    // GNU and busybox know `stat -c`, macOS does not.
    mkdirSync(join(work, 'bin'));
    stub('stat', 'echo "$(id -u):$(id -g)"');
  });

  afterEach(() => {
    rmSync(work, { force: true, recursive: true });
    rmSync(`/tmp/${name}.tar.gz`, { force: true });
  });

  function stub(command: string, body: string) {
    writeFileSync(join(work, 'bin', command), `#!/bin/sh\n${body}\n`);
    chmodSync(join(work, 'bin', command), 0o755);
  }

  function pack(folder: string) {
    mkdirSync(join(work, folder, 'with space'), { recursive: true });
    writeFileSync(join(work, folder, 'a.txt'), 'backup');
    writeFileSync(join(work, folder, 'with space', 'b.txt'), 'backup');
    spawnSync('tar', ['-czf', `/tmp/${name}.tar.gz`, '-C', work, folder]);
  }

  function run(stamp = '1') {
    return spawnSync('sh', ['-c', volumeRestoreScript(name, stamp, volume)], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${join(work, 'bin')}:${process.env.PATH}` },
    });
  }

  function expectUntouched() {
    expect(readdirSync(volume).sort()).toEqual(['a.txt', 'new.txt']);
    expect(readFileSync(join(volume, 'a.txt'), 'utf8')).toBe('current');
  }

  it('replaces the files, keeps the previous ones and leaves no working files', () => {
    pack('directus-x');
    const result = run();

    expect(result.status).toBe(0);
    expect(readdirSync(volume).sort()).toEqual(['.before-restore-1', 'a.txt', 'with space']);
    expect(readFileSync(join(volume, 'a.txt'), 'utf8')).toBe('backup');
    expect(readFileSync(join(volume, '.before-restore-1', 'new.txt'), 'utf8')).toBe('new');
    expect(readdirSync('/tmp').filter((file) => file.startsWith(name))).toEqual([]);

    pack('directus-x');
    expect(run('2').status).toBe(0);
    expect(readdirSync(join(volume, '.before-restore-2')).sort()).toEqual(['a.txt', 'with space']);
  });

  it('changes nothing when the archive is broken or belongs to the database', () => {
    writeFileSync(`/tmp/${name}.tar.gz`, 'broken');
    expect(run().status).not.toBe(0);
    expectUntouched();

    pack('tmp');
    expect(run().status).not.toBe(0);
    expectUntouched();
  });

  it('puts the previous files back when the restored ones cannot be moved in', () => {
    pack('directus-x');
    stub('mv', 'case "$1" in */directus-x/*) exit 1 ;; esac\nexec /bin/mv "$@"');
    const result = run();

    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('putting the previous ones back');
    expectUntouched();
  });

  it('changes nothing when the previous files cannot be set aside', () => {
    pack('directus-x');
    stub('mv', 'case "$1" in */uploads/new.txt) exit 1 ;; esac\nexec /bin/mv "$@"');
    const result = run();

    expect(result.status).not.toBe(0);
    expectUntouched();
  });
});
