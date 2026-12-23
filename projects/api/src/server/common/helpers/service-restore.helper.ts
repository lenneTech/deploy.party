import { basename } from 'path';

/**
 * Scripts that restore the backup of a service container (Directus). They run inside the container with
 * `docker exec -u root <id> sh -c <script>`; the archive has been copied to `/tmp/<name>.tar.gz` before.
 *
 * Every script stops at the first error, and nothing of the running service changes before the archive has been checked
 * and unpacked completely. Existing data is never deleted, only renamed, and the log says where it is.
 */

/** Names become part of shell scripts and database names, so only plain ones are accepted. */
const PLAIN_NAME = /^[a-z0-9][a-z0-9_-]*$/;
const PLAIN_PATH = /^(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/;

function assertPlain(value: string, pattern = PLAIN_NAME) {
  if (!pattern.test(value)) {
    throw new Error(`Refusing to restore with ${JSON.stringify(value)}`);
  }
}

/**
 * The backup target an archive belongs to. A service backup consists of one archive per target,
 * `<target>-<container id>-<timestamp>.tar.gz`, and each of them fits only its own target.
 */
export function restoreTargetOf<T extends { containerName: string }>(targets: T[], s3Key: string): T | undefined {
  const match = /^([a-z0-9_-]+)-[0-9a-f]{24}-[0-9TZ-]+\.tar\.gz$/.exec(basename(s3Key || ''));
  return match ? targets.find((target) => target.containerName === match[1]) : undefined;
}

/** Names of the databases of one restore: `restored` is the new one, `previous` keeps the data from before. */
export function restoreDatabaseNames(stamp: string) {
  assertPlain(stamp);
  return { previous: `before_restore_${stamp}`, restored: `restore_${stamp}` };
}

const POSTGRES_ENV = [
  'set -eu',
  'export PGPASSWORD="$POSTGRES_PASSWORD" PGHOST=localhost PGUSER="$POSTGRES_USER"',
  // The databases are renamed from a connection to this one.
  'if [ "$POSTGRES_DB" = postgres ]; then echo "The database postgres cannot be replaced"; exit 1; fi',
];

/** Checks the archive and loads its dump into a new database. The running database is not touched. */
export function postgresLoadScript(name: string, stamp: string): string {
  assertPlain(name);
  const { restored } = restoreDatabaseNames(stamp);
  const work = `/tmp/${name}`;
  return [
    ...POSTGRES_ENV,
    `loaded=`,
    `trap 'rm -rf ${work} ${work}.tar.gz; if [ -z "$loaded" ]; then dropdb --if-exists ${restored} || true; fi' EXIT`,
    `echo 'Checking archive...'`,
    `mkdir ${work}`,
    `tar -xzf ${work}.tar.gz -C ${work}`,
    `find ${work} -type f -name '*.sql' > ${work}/dumps`,
    `if [ "$(wc -l < ${work}/dumps)" -ne 1 ]; then echo 'The archive does not contain exactly one database dump'; exit 1; fi`,
    `dump=$(cat ${work}/dumps)`,
    // pg_dump writes this line last. Without it the dump broke off.
    `if ! tail -n 20 "$dump" | grep -q '^-- PostgreSQL database dump complete'; then echo 'The database dump is incomplete'; exit 1; fi`,
    `echo 'Loading dump into the new database ${restored}...'`,
    `createdb -T template0 ${restored}`,
    // The backup installs the newest pg_dump, which can be newer than this server and its psql. Its dump then contains a
    // setting and two psql commands that both do not know. Data rows never match: COPY doubles the backslash.
    `if [ -z "$(psql -At -d ${restored} -c "SELECT 1 FROM pg_settings WHERE name = 'transaction_timeout'")" ]; then`,
    `  sed -i -e '1,40{/^SET transaction_timeout = 0;$/d;}' "$dump"`,
    `fi`,
    `if ! printf '%s\\n' '\\restrict check' '\\unrestrict check' | psql -v ON_ERROR_STOP=1 -q -d ${restored} >/dev/null 2>&1; then`,
    `  sed -i -e '/^\\\\restrict /d' -e '/^\\\\unrestrict /d' "$dump"`,
    `fi`,
    `psql -v ON_ERROR_STOP=1 --single-transaction -q -o /dev/null -d ${restored} -f "$dump"`,
    `tables=$(psql -At -d ${restored} -c "SELECT count(*) FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')")`,
    `if [ "$tables" -eq 0 ]; then echo 'The restored database contains no tables'; exit 1; fi`,
    `loaded=1`,
    `echo "Dump loaded: $tables tables"`,
  ].join('\n');
}

/** Swaps the running database with the loaded one. Both renames happen in one transaction. */
export function postgresSwapScript(stamp: string): string {
  const { previous, restored } = restoreDatabaseNames(stamp);
  return [
    ...POSTGRES_ENV,
    `sql() { psql -v ON_ERROR_STOP=1 -q -o /dev/null -d postgres -v current="$POSTGRES_DB"; }`,
    `if ! sql <<'SQL'`,
    `ALTER DATABASE :"current" ALLOW_CONNECTIONS false;`,
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'current';`,
    `BEGIN;`,
    `ALTER DATABASE :"current" RENAME TO ${previous};`,
    `ALTER DATABASE ${restored} RENAME TO :"current";`,
    `COMMIT;`,
    `SQL`,
    `then`,
    `  echo 'ALTER DATABASE :"current" ALLOW_CONNECTIONS true;' | sql`,
    `  dropdb --if-exists ${restored}`,
    `  echo 'The databases could not be swapped, the previous one is still in use'`,
    `  exit 1`,
    `fi`,
    `echo 'ALTER DATABASE ${previous} ALLOW_CONNECTIONS true;' | sql`,
    `echo 'Restored database is in use. The previous data is kept in the database ${previous}'`,
  ].join('\n');
}

/** Removes a loaded database that is not needed any more because the swap never started. */
export function postgresDiscardScript(stamp: string): string {
  return [...POSTGRES_ENV, `dropdb --if-exists ${restoreDatabaseNames(stamp).restored}`].join('\n');
}

/**
 * Replaces the content of a volume. The folder is a mount point and cannot be renamed itself, so its content is moved.
 * Unpacking, previous files and restored files all stay in the volume: moving is a rename there and needs no space.
 */
export function volumeRestoreScript(name: string, stamp: string, path: string): string {
  assertPlain(name);
  assertPlain(stamp);
  assertPlain(path, PLAIN_PATH);
  const archive = `/tmp/${name}.tar.gz`;
  const work = `${path}/.restore-${stamp}`;
  const previous = `${path}/.before-restore-${stamp}`;
  return [
    'set -eu',
    `trap 'rm -rf ${work} ${archive} /tmp/${name}.list' EXIT`,
    `content() { find "$1" -mindepth 1 -maxdepth 1 ! -name '.restore-*' ! -name '.before-restore-*'; }`,
    // find ignores errors of -exec, so what is left decides
    `move() { find "$1" -mindepth 1 -maxdepth 1 ! -name '.restore-*' ! -name '.before-restore-*' -exec mv {} "$2"/ \\; && [ -z "$(content "$1")" ]; }`,
    `echo 'Checking archive...'`,
    `if [ ! -d ${path} ]; then echo 'Folder ${path} not found'; exit 1; fi`,
    `tar -tzf ${archive} > /tmp/${name}.list`,
    `root=$(sed -e 's#^\\./##' -e 's#/.*##' /tmp/${name}.list | sort -u)`,
    `if [ -z "$root" ] || [ "$(echo "$root" | wc -l)" -ne 1 ] || [ "$root" = tmp ]; then echo 'The archive is not a backup of a folder'; exit 1; fi`,
    `mkdir ${work}`,
    `tar -xzf ${archive} -C ${work}`,
    `if [ ! -d "${work}/$root" ]; then echo 'The archive is not a backup of a folder'; exit 1; fi`,
    // The backup copies the folder as root, the service needs its own files back.
    `chown -R "$(stat -c %u:%g ${path})" "${work}/$root"`,
    `echo 'Replacing files...'`,
    `mkdir ${previous}`,
    `if ! move ${path} ${previous}; then`,
    `  echo 'The previous files could not be set aside, nothing was replaced'`,
    `  move ${previous} ${path} && rmdir ${previous}`,
    `  exit 1`,
    `fi`,
    `if ! move "${work}/$root" ${path}; then`,
    `  echo 'The files could not be replaced, putting the previous ones back'`,
    // Everything in the folder comes from the archive at this point.
    `  mkdir ${work}/failed`,
    `  move ${path} ${work}/failed && move ${previous} ${path} && rmdir ${previous}`,
    `  exit 1`,
    `fi`,
    `echo "Files restored: $(find ${path} -type f ! -path '*/.before-restore-*' ! -path '*/.restore-*' | wc -l). The previous files are kept in ${previous}"`,
  ].join('\n');
}
