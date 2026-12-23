import { ChildProcess, spawn } from 'child_process';
import { closeSync, openSync } from 'fs';

/** Archives encrypted with age carry this suffix behind the normal name, `<name>.tar.gz.age`. */
export const ENCRYPTED_SUFFIX = '.age';

/** HRP of a hybrid post-quantum recipient (ML-KEM-768 + X25519), created with `age-keygen -pq` (age 1.3 or newer). */
const HYBRID_RECIPIENT = /^age1pq1[02-9ac-hj-np-z]{100,}$/;
const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

/** Fields of a backup that the S3 transfer and the encryption need. */
export interface BackupTarget {
  ageRecipient?: string;
  bucket: string;
  encryptedOnly?: boolean;
  host: string;
  key: string;
  region: string;
  secret: string;
}

/** Refused instead of falling back to an unencrypted upload, which is what encryptedOnly rules out. */
export const ENCRYPTION_KEY_MISSING =
  'No encryption key is set. Switch off "Encrypted copy only" to store backups unencrypted.';

export function isEncryptedKey(key: string): boolean {
  return !!key?.endsWith(ENCRYPTED_SUFFIX);
}

/**
 * Checks a public age recipient including its Bech32 checksum and returns it trimmed.
 *
 * A mistyped key would encrypt backups that nobody can open, and the value becomes part of a shell script, so everything
 * but a complete hybrid recipient is refused. Returns undefined when no recipient is set (encryption off).
 */
export function parseAgeRecipient(recipient?: null | string): string | undefined {
  const value = recipient?.trim();
  if (!value) {
    return undefined;
  }
  if (!HYBRID_RECIPIENT.test(value) || !hasValidChecksum(value)) {
    throw new Error('Invalid encryption key: expected the public key of `age-keygen -pq` (age1pq1…)');
  }
  return value;
}

/** Bech32 checksum (BIP 173), without its length limit, as age uses it. */
function hasValidChecksum(value: string): boolean {
  const separator = value.lastIndexOf('1');
  const hrp = value.slice(0, separator).split('').map((char) => char.charCodeAt(0));
  const data = value.slice(separator + 1).split('').map((char) => BECH32_CHARSET.indexOf(char));
  const generator = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let checksum = 1;
  for (const part of [...hrp.map((code) => code >> 5), 0, ...hrp.map((code) => code & 31), ...data]) {
    const top = checksum >>> 25;
    checksum = ((checksum & 0x1ffffff) << 5) ^ part;
    generator.forEach((value, bit) => {
      checksum ^= (top >> bit) & 1 ? value : 0;
    });
  }
  return checksum === 1;
}

/**
 * Shell commands that bring `/tmp/<fileName>.tar.gz` to S3, joined with `&&`.
 *
 * Without a recipient the archive is uploaded as it is. With a recipient `<fileName>.tar.gz.age` is uploaded, and the
 * unencrypted archive as well unless encryptedOnly is set. An error never falls back to uploading the
 * unencrypted archive. The age binary comes from the API image over stdin (see dockerExecS3), because the containers do
 * not have one and most distributions ship a version without hybrid keys.
 */
export function uploadCommands(backup: BackupTarget, folderName: string, fileName: string): string {
  const recipient = parseAgeRecipient(backup.ageRecipient);
  const archive = `${fileName}.tar.gz`;
  const s3Options = `--region ${backup.region} --endpoint-url ${backup.host}`;
  const upload = (name: string) => [
    `echo 'Start uploading to S3...'`,
    `aws s3 cp /tmp/${name} s3://${backup.bucket}/${folderName}/${name} ${s3Options} && echo 'S3 upload successful' || (echo 'S3 upload failed' && exit 1)`,
    `echo 'Verifying S3 upload...'`,
    `aws s3 ls s3://${backup.bucket}/${folderName}/${name} ${s3Options} && echo 'File verified in S3' || (echo 'File not found in S3 after upload' && exit 1)`,
  ];
  if (!recipient) {
    if (backup.encryptedOnly) {
      throw new Error(ENCRYPTION_KEY_MISSING);
    }
    return upload(archive).join(' && ');
  }
  const encrypted = `${archive}${ENCRYPTED_SUFFIX}`;
  return [
    ...(backup.encryptedOnly ? [] : upload(archive)),
    `echo 'Encrypting archive...'`,
    // .part until age is done, so an existing .age file is always complete
    `(/tmp/${fileName}.age-bin -r ${recipient} -o /tmp/${encrypted}.part /tmp/${archive} 2>&1 && mv /tmp/${encrypted}.part /tmp/${encrypted} && echo 'Archive encrypted' || (echo 'Encryption failed' && exit 1))`,
    // frees the space of the unencrypted archive before the upload
    `rm -f /tmp/${archive}`,
    ...upload(encrypted),
  ].join(' && ');
}

/**
 * Runs a script in a container with the S3 credentials as environment variables of that one process.
 *
 * `-e NAME` without a value takes the value from the environment of the docker client. The credentials therefore appear
 * neither in the process list nor in ~/.aws of the container, where `aws configure set` had left them.
 *
 * With `ageFor` (the file name of a backup) the age binary is written to `/tmp/<ageFor>.age-bin` before the script runs.
 */
export function dockerExecS3(
  dockerId: string,
  script: string,
  backup: BackupTarget,
  options: { ageFor?: string; asRoot?: boolean } = {},
): ChildProcess {
  const withAge = !!options.ageFor && !!parseAgeRecipient(backup.ageRecipient);
  const ageBinary = withAge ? openSync(process.env.AGE_BINARY || '/usr/local/bin/age', 'r') : undefined;
  const ageFile = `/tmp/${options.ageFor}.age-bin`;
  try {
    return spawn(
      'docker',
      [
        'exec',
        ...(withAge ? ['-i'] : []),
        ...(options.asRoot ? ['-u', 'root'] : []),
        '-e',
        'AWS_ACCESS_KEY_ID',
        '-e',
        'AWS_SECRET_ACCESS_KEY',
        '-e',
        'AWS_DEFAULT_REGION',
        dockerId,
        'sh',
        '-c',
        withAge ? `cat > ${ageFile}; chmod 700 ${ageFile}; ${script}` : script,
      ],
      {
        env: {
          ...process.env,
          AWS_ACCESS_KEY_ID: backup.key || '',
          AWS_DEFAULT_REGION: backup.region || '',
          AWS_SECRET_ACCESS_KEY: backup.secret || '',
        },
        stdio: [withAge ? ageBinary : 'ignore', 'pipe', 'pipe'],
      },
    );
  } finally {
    if (ageBinary !== undefined) {
      closeSync(ageBinary);
    }
  }
}

/** Working files of the encryption in /tmp, next to the archive. */
export function encryptionTmpFiles(fileName: string): { encryptedArchive: string; staging: string[] } {
  const encryptedArchive = `/tmp/${fileName}.tar.gz${ENCRYPTED_SUFFIX}`;
  return { encryptedArchive, staging: [`/tmp/${fileName}.age-bin`, `${encryptedArchive}.part`] };
}
