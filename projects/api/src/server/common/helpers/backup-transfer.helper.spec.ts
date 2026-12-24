import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import { writeWithIdleLimit } from './backup-transfer.helper';

describe('writeWithIdleLimit', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'dp-transfer-spec-'));
  });

  afterEach(() => rmSync(dir, { force: true, recursive: true }));

  it('writes a stream whose pauses stay below the limit, however long it takes in total', async () => {
    const slow = async function* () {
      for (const part of ['a', 'b', 'c', 'd']) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        yield Buffer.from(part);
      }
    };
    await writeWithIdleLimit(Readable.from(slow()), join(dir, 'archive'), 150);

    expect(readFileSync(join(dir, 'archive'), 'utf8')).toBe('abcd');
  });

  it('fails when a connection stays open without sending the rest', async () => {
    const body = new Readable({ read: () => undefined });
    body.push('first bytes');

    await expect(writeWithIdleLimit(body, join(dir, 'archive'), 100)).rejects.toThrow('no data for');
    expect(body.destroyed).toBe(true);
  });
});
