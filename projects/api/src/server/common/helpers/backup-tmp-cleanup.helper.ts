/**
 * Only plain names directly in /tmp: the backups name their files `<container id>-<timestamp>[.sql|.tar.gz]`.
 * Anything else (an empty name, a subpath, a glob, whitespace, shell syntax) is refused, so a broken file name can
 * never turn the cleanup into `rm -rf /tmp/` or worse.
 */
const PLAIN_TMP_PATH = /^\/tmp\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Working files of one backup in /tmp of the container. */
export interface BackupTmpFiles {
  /** The dump or the copy of the folder: only needed to build the archive. */
  staging: string[];
  /** The .tar.gz that goes to S3: the backup itself. */
  archive: string;
  /** The encrypted archive (.tar.gz.age). It exists only when encryption is on, and only when it is complete. */
  encryptedArchive?: string;
}

function assertPlainTmpPaths(paths: string[]) {
  for (const path of paths) {
    if (!PLAIN_TMP_PATH.test(path)) {
      throw new Error(`Refusing to clean up ${JSON.stringify(path)}: only names directly in /tmp are removed`);
    }
  }
}

/**
 * Packs the copy of a folder in the current directory into `<fileName>.tar.gz` and fails when that fails.
 *
 * GNU tar ends with 1 when a file changed while it was read. Only that is accepted, its message goes to the log. The
 * message is checked as well, because BusyBox tar ends with 1 for every error.
 */
export function packFolder(fileName: string): string {
  return (
    `{ out=$(LC_ALL=C tar -czf ${fileName}.tar.gz ${fileName} 2>&1); rc=$?; [ -z "$out" ] || echo "$out" | tail -n 20; ` +
    `[ $rc -eq 0 ] || { [ $rc -eq 1 ] && echo "$out" | grep -q 'file changed as we read it'; }; }`
  );
}

/** Removes the staging files after a step of a backup, whether it succeeded or not, and keeps its exit code. */
export function withStagingCleanup(chain: string, files: BackupTmpFiles): string {
  assertPlainTmpPaths(files.staging);
  return files.staging.length ? `${chain}; rc=$?; rm -rf ${files.staging.join(' ')}; exit $rc` : chain;
}

/**
 * Appends the cleanup of a backup's working files to a shell chain (DEV-4397).
 *
 * A backup runs in steps: a script in the backed-up container (`docker exec <id> sh -c <script>`) stages the dump or the
 * copy of the folder in /tmp there and packs it into the .tar.gz, then this instance uploads it, see
 * BackupService.storeArchive. Leftovers would stay until the container restarts, on large sites about 10 GB per night.
 *
 * The cleanup runs last and with the result of all steps (`true` or `false` as the chain):
 * - The staging files are always removed.
 * - The archive is removed once the backup succeeded, that is after the upload and the check of its size in S3.
 * - When the backup failed, a complete archive stays in /tmp and the log says where, so the backup of that night is
 *   not lost. An archive that does not read back (packing failed, e.g. on a full disk) is no backup and is removed.
 * - With encryption the encrypted archive takes that place; the unencrypted one stays only if there is no encrypted one.
 * The script exits with the chain's exit code.
 */
export function withTmpCleanup(chain: string, files: BackupTmpFiles | undefined): string {
  if (!chain.trim() || !files) {
    return chain;
  }
  const encrypted = files.encryptedArchive;
  assertPlainTmpPaths([...files.staging, files.archive, ...(encrypted ? [encrypted] : [])]);
  const archive = files.archive;
  const staging = files.staging.length ? `rm -rf ${files.staging.join(' ')}; ` : '';
  return (
    `${chain}; rc=$?; ${staging}` +
    `if [ $rc -eq 0 ]; then rm -f ${archive}${encrypted ? ` ${encrypted}` : ''}; ` +
    (encrypted
      ? `elif [ -f ${encrypted} ]; then rm -f ${archive}; echo 'Backup not in S3, archive kept: ${encrypted}'; `
      : '') +
    `elif [ -f ${archive} ] && tar -tzf ${archive} >/dev/null 2>&1; then echo 'Backup not in S3, archive kept: ${archive}'; ` +
    `else rm -f ${archive}; fi; exit $rc`
  );
}
