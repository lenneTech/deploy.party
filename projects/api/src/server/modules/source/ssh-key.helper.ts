import { execa } from 'execa';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * Keys of SSH sources, for Git servers that only accept SSH with keys.
 *
 * deploy.party creates the key pair itself: the private key never leaves the API and is never shown,
 * the repository owner only gets the public key and grants it read access. The host key of the Git
 * server is stored on the source and is the only one a clone accepts (known_hosts format, as
 * `ssh-keyscan` prints it).
 */

export interface SshKeyPair {
  /** Private key in OpenSSH format, with the trailing newline ssh requires. */
  privateKey: string;
  /** `ssh-ed25519 <key> <comment>` on one line. */
  publicKey: string;
}

/** The comment the Git server shows next to the key; plain characters only. */
function keyComment(comment: string): string {
  const cleaned = String(comment ?? '')
    .replace(/[^A-Za-z0-9._@-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'deploy.party';
}

/**
 * Creates a new ed25519 key pair with ssh-keygen (package openssh-client in the API image). The key
 * files exist only in a private folder below `tempRoot` while ssh-keygen runs.
 */
export async function generateSshKeyPair(comment: string, tempRoot: string = tmpdir()): Promise<SshKeyPair> {
  const dir = await fs.mkdtemp(join(tempRoot, 'deploy-party-keygen-'));
  try {
    const file = join(dir, 'id_ed25519');
    await execa('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', keyComment(comment), '-f', file]);
    const [privateKey, publicKey] = await Promise.all([fs.readFile(file, 'utf8'), fs.readFile(`${file}.pub`, 'utf8')]);
    return { privateKey: privateKey.endsWith('\n') ? privateKey : `${privateKey}\n`, publicKey: publicKey.trim() };
  } finally {
    await fs.rm(dir, { force: true, recursive: true });
  }
}

/**
 * One known_hosts entry: optional marker, host pattern(s), key type, base64 key, optional comment.
 * Host patterns cover plain names, `[host]:port`, wildcards, lists and hashed hosts (`|1|salt|hash`).
 */
const KNOWN_HOSTS_LINE =
  /^(?:@(?:cert-authority|revoked) )?[A-Za-z0-9.*?!,:[\]|=+/_-]+ (?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(?:256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com|ssh-ed25519-cert-v01@openssh\.com|ssh-rsa-cert-v01@openssh\.com) [A-Za-z0-9+/]+={0,2}(?: [ -~]*)?$/;

/**
 * Checks and normalizes the known_hosts text of an SSH source. Returns `undefined` when nothing was
 * given (leave the stored value alone), `null` when the text holds no host key (clear it), and else
 * the lines with `\n` line ends and a final newline. Throws on the first line that is no host key.
 */
export function normalizeKnownHosts(text: string | null | undefined): string | null | undefined {
  if (text === undefined) {
    return undefined;
  }
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim());

  const kept: string[] = [];
  let keys = 0;
  lines.forEach((line, index) => {
    if (!line) {
      return;
    }
    if (line.startsWith('#')) {
      kept.push(line);
      return;
    }
    if (!KNOWN_HOSTS_LINE.test(line)) {
      throw new Error(`Invalid known_hosts line ${index + 1}: expected "<host> <key type> <key>" as ssh-keyscan prints it`);
    }
    kept.push(line);
    keys++;
  });

  return keys ? `${kept.join('\n')}\n` : null;
}
