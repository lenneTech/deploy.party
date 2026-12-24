import { GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { ChildProcess } from 'child_process';
import { createWriteStream } from 'fs';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { BackupTarget, dockerExec } from './backup-encryption.helper';

const MIB = 1024 * 1024;
/** Parts are held in memory while they are uploaded, PARALLEL_PARTS at a time. */
const MIN_PART_SIZE = 8 * MIB;
const PARALLEL_PARTS = 4;
/** S3 accepts at most this many parts per object. */
const MAX_PARTS = 10000;
/** A connection without any data for this long counts as broken. */
const IDLE_LIMIT = 5 * 60 * 1000;

/** Size of the parts for an archive: small, but large enough that MAX_PARTS are enough. */
export function partSizeFor(size: number): number {
  return Math.max(MIN_PART_SIZE, Math.ceil(size / MAX_PARTS / MIB) * MIB);
}

function createS3Client(backup: BackupTarget): S3Client {
  return new S3Client({
    endpoint: backup.host,
    region: backup.region,
    credentials: {
      accessKeyId: backup.key,
      secretAccessKey: backup.secret,
    },
    forcePathStyle: true,
    maxAttempts: 5,
    // Without limits a connection that hangs would keep the backup running forever. requestTimeout counts idle time.
    requestHandler: { connectionTimeout: 30 * 1000, requestTimeout: IDLE_LIMIT },
  } as any);
}

/** Resolves when the process succeeded, rejects with its exit code and the end of its error output otherwise. */
function finished(child: ChildProcess): Promise<void> {
  let errors = '';
  // Reading stderr is required: a full pipe would block the process.
  child.stderr.on('data', (data) => (errors = (errors + data).slice(-500)));
  const result = new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`exit code ${code}${errors.trim() ? `: ${errors.trim()}` : ''}`)),
    );
  });
  // Handled by the caller, but maybe later than the process ends.
  result.catch(() => undefined);
  return result;
}

/** Runs a script in the container and rejects when it does not exit with 0. */
export async function runInContainer(
  dockerId: string,
  script: string,
  options: {
    ageFor?: string;
    asRoot?: boolean;
    onStderr?: (data: Buffer) => void;
    onStdout?: (data: Buffer) => void;
  } = {},
): Promise<void> {
  const child = dockerExec(dockerId, script, options);
  child.stdout.on('data', (data) => options.onStdout?.(data));
  child.stderr.on('data', (data) => options.onStderr?.(data));
  await finished(child);
}

/**
 * The content of a file in the container. The stream ends normally only when `docker exec` succeeded and every byte
 * arrived. Otherwise it fails, so a broken connection can never look like the end of the file.
 */
async function* readFile(child: ChildProcess, size: number): AsyncGenerator<Buffer> {
  const done = finished(child);
  let bytes = 0;
  for await (const chunk of child.stdout) {
    bytes += chunk.length;
    yield chunk;
  }
  await done;
  if (bytes !== size) {
    throw new Error(`only ${bytes} of ${size} bytes were read from the container`);
  }
}

/**
 * Streams a file from the container to S3, without storing it on this instance or giving the container S3 credentials.
 * Resolves only when the object in S3 has the size of the file; a failed upload is aborted and leaves no object.
 */
export async function uploadFromContainer(
  backup: BackupTarget,
  dockerId: string,
  file: string,
  key: string,
  options: { asRoot?: boolean; log: (line: string) => Promise<void> },
): Promise<void> {
  const client = createS3Client(backup);
  try {
    await options.log('Start uploading to S3...');
    let output = '';
    await runInContainer(dockerId, `stat -c %s ${file}`, {
      asRoot: options.asRoot,
      onStdout: (data) => (output += data),
    });
    const size = Number(output.trim());
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw new Error(`${file} is empty or its size is unknown`);
    }

    const child = dockerExec(dockerId, `cat ${file}`, { asRoot: options.asRoot });
    try {
      await new Upload({
        client,
        params: { Body: Readable.from(readFile(child, size)), Bucket: backup.bucket, Key: key },
        partSize: partSizeFor(size),
        queueSize: PARALLEL_PARTS,
      }).done();
    } finally {
      // Closing stdout ends a `cat` that is still waiting for a reader.
      child.stdout.destroy();
      child.kill();
    }
    await options.log('S3 upload successful');

    await options.log('Verifying S3 upload...');
    // Listing needs no permission beyond those the backup list needs anyway.
    const { Contents } = await client.send(new ListObjectsV2Command({ Bucket: backup.bucket, Prefix: key }));
    const stored = Contents?.find((object) => object.Key === key)?.Size;
    if (stored !== size) {
      throw new Error(`expected ${size} bytes in S3, found ${stored ?? 'no object'}`);
    }
    await options.log(`File verified in S3 (${size} bytes)`);
  } catch (e) {
    await options.log(`S3 upload failed: ${e.message}`);
    throw e;
  } finally {
    client.destroy();
  }
}

/**
 * Writes a stream to a file and fails when no data arrives for `idleLimit` ms. The limits of the S3 client end with the
 * response header, so a download that stalls afterwards would keep the container in RESTORING, and no backup would run.
 */
export async function writeWithIdleLimit(body: Readable, file: string, idleLimit = IDLE_LIMIT): Promise<void> {
  const stalled = () => body.destroy(new Error(`no data for ${Math.round(idleLimit / 1000)} seconds`));
  let timer = setTimeout(stalled, idleLimit);
  const watch = async function* (source: AsyncIterable<Buffer>) {
    for await (const chunk of source) {
      clearTimeout(timer);
      yield chunk;
      timer = setTimeout(stalled, idleLimit);
    }
  };
  try {
    await pipeline(body, watch, createWriteStream(file, { mode: 0o600 }));
  } finally {
    clearTimeout(timer);
  }
}

/** Downloads an archive from S3 to a file of this instance. */
export async function downloadToFile(backup: BackupTarget, key: string, file: string): Promise<void> {
  const client = createS3Client(backup);
  try {
    const { Body } = await client.send(new GetObjectCommand({ Bucket: backup.bucket, Key: key }));
    await writeWithIdleLimit(Body as Readable, file);
  } finally {
    client.destroy();
  }
}
