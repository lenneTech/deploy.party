import { execa } from 'execa';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { generateSshKeyPair, normalizeKnownHosts } from './ssh-key.helper';

/**
 * SSH sources: deploy.party creates the key pair itself, so the private key never travels, and pins
 * the host key of the Git server, so a clone never builds code from a server nobody checked.
 */
describe('SSH key pair of a source', () => {
  it('creates an ed25519 key pair whose halves belong together', async () => {
    const { privateKey, publicKey } = await generateSshKeyPair('deploy.party example');

    expect(publicKey).toMatch(/^ssh-ed25519 [A-Za-z0-9+/=]+ deploy\.party-example$/);
    expect(privateKey).toContain('-----BEGIN OPENSSH PRIVATE KEY-----');
    expect(privateKey.endsWith('\n')).toBe(true);

    const dir = await fs.mkdtemp(join(tmpdir(), 'ssh-key-spec-'));
    try {
      await fs.writeFile(join(dir, 'id'), privateKey, { mode: 0o600 });
      const { stdout } = await execa('ssh-keygen', ['-y', '-f', join(dir, 'id')]);
      expect(publicKey.startsWith(stdout.trim())).toBe(true);
    } finally {
      await fs.rm(dir, { force: true, recursive: true });
    }
  });

  it('creates a new key on every call', async () => {
    const [a, b] = await Promise.all([generateSshKeyPair('a'), generateSshKeyPair('a')]);
    expect(a.publicKey).not.toBe(b.publicKey);
  });

  it('keeps only harmless characters of the comment the Git server shows next to the key', async () => {
    const { publicKey } = await generateSshKeyPair("Example (team) $(id) 'x'");
    expect(publicKey.split(' ')[2]).toBe('Example-team-id-x');
  });

  it('leaves no key file behind', async () => {
    // A temp root of its own: other test runs or a local API create key folders in the shared one.
    const root = await fs.mkdtemp(join(tmpdir(), 'ssh-key-spec-'));
    try {
      await generateSshKeyPair('x', root);
      expect(await fs.readdir(root)).toEqual([]);
    } finally {
      await fs.rm(root, { force: true, recursive: true });
    }
  });
});

describe('known host keys of an SSH source', () => {
  const ed25519 = 'git.example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPh6dZmK2a5y8l0G4n3lYQm3VZ6h0j0pS0sYqQ1g7a7b';

  it('accepts what ssh-keyscan prints, including its comment lines', () => {
    const scan = [
      '# git.example.com:22 SSH-2.0-OpenSSH_9.6',
      ed25519,
      '[git.example.com]:2222 ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEm9',
      '|1|c2FsdA==|aGFzaA== ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC7',
      '@cert-authority *.example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPh6dZmK2a5y8l0G4n3lYQm3',
      '',
    ].join('\r\n');

    expect(normalizeKnownHosts(scan)).toBe(
      [
        '# git.example.com:22 SSH-2.0-OpenSSH_9.6',
        ed25519,
        '[git.example.com]:2222 ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEm9',
        '|1|c2FsdA==|aGFzaA== ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC7',
        '@cert-authority *.example.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPh6dZmK2a5y8l0G4n3lYQm3',
      ].join('\n') + '\n',
    );
  });

  it('treats an empty value as "no host key stored"', () => {
    expect(normalizeKnownHosts('')).toBeNull();
    expect(normalizeKnownHosts('  \n\n ')).toBeNull();
    expect(normalizeKnownHosts(null)).toBeNull();
    expect(normalizeKnownHosts(undefined)).toBeUndefined();
  });

  it('accepts only comments as no host key at all', () => {
    expect(normalizeKnownHosts('# nothing here')).toBeNull();
  });

  it('rejects lines that are no host key', () => {
    for (const line of [
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPh6',
      'git.example.com',
      'git.example.com ssh-ed25519',
      'git.example.com nonsense AAAAC3NzaC1lZDI1NTE5AAAAIPh6',
      'git.example.com ssh-ed25519 AAAA$(id)',
      'git.example.com ssh-ed25519 AAAAC3Nz\u0000',
      '-----BEGIN OPENSSH PRIVATE KEY-----',
    ]) {
      expect(() => normalizeKnownHosts(`${ed25519}\n${line}`)).toThrow('Invalid known_hosts line 2');
    }
  });
});
