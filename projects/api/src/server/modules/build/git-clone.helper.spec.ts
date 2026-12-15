import { assertSshRepositoryUrl, buildGitCloneArgs, buildGitCredentialEnv, buildGitSshCloneArgs, buildGitSshEnv } from './git-clone.helper';

/**
 * DEV-4027: the clone token must never end up in the cloned repository.
 *
 * deploy.party used to clone `https://gitlab-ci-token:<token>@host/repo`. Git stores that URL in
 * `.git/config`, the Dockerfile templates copy `.git` into the image, and the registry served the
 * image. That is how a token leaked from an open registry on 05.11.2026. The token now travels as
 * an HTTP header through environment variables: it is neither part of the URL nor of the command.
 *
 * DEV-4081: the clone runs without a shell. A tag name arrives through the (until then unauthenticated)
 * webhook, and `git clone -b <tag>` inside a shell string executed whatever the tag carried.
 */
describe('git clone without the token in the URL and without a shell', () => {
  const token = 'glpat-secret-token-value';

  it('builds clone arguments that contain no credentials', () => {
    const args = buildGitCloneArgs({
      branch: 'main',
      repositoryUrl: 'https://gitlab.example.com/group/repo.git',
      target: '/data/projects/abc/code',
    });

    expect(args).toEqual(['clone', '-b', 'main', '--', 'https://gitlab.example.com/group/repo.git', '/data/projects/abc/code']);
    expect(args.join(' ')).not.toContain('@');
    expect(args.join(' ')).not.toContain(token);
  });

  it('keeps accepting repository URLs without a scheme or with http', () => {
    expect(buildGitCloneArgs({ branch: 'dev', repositoryUrl: 'gitlab.example.com/a/b', target: '/x' })[4]).toBe(
      'https://gitlab.example.com/a/b',
    );
    expect(buildGitCloneArgs({ branch: 'dev', repositoryUrl: 'http://gitlab.example.com/a/b', target: '/x' })[4]).toBe(
      'https://gitlab.example.com/a/b',
    );
  });

  it('accepts every branch and tag name in use on the instances (inventory 06.11.2026)', () => {
    for (const ref of ['main', 'dev', 'test', 'develop', 'v1', 'v2', 'v1.0.0-dev.45', 'hotfix/dev-4054-plausible-main', 'release+1']) {
      expect(buildGitCloneArgs({ branch: ref, repositoryUrl: 'gitlab.example.com/a/b', target: '/x' })[2]).toBe(ref);
    }
  });

  it('rejects branch and tag names that a shell or git would read as something else', () => {
    for (const ref of ['v1$(id)', 'main; rm -rf /', 'main && curl x', '`id`', 'a|b', 'a b', '-x', '--upload-pack=x', 'a..b', 'a//b', 'x.lock', 'x/', 'x.', '']) {
      expect(() => buildGitCloneArgs({ branch: ref, repositoryUrl: 'gitlab.example.com/a/b', target: '/x' })).toThrow(
        'Invalid branch or tag name',
      );
    }
  });

  it('passes the token as a basic-auth header with the same user name as before', () => {
    const env = buildGitCredentialEnv(token);
    const expected = Buffer.from(`gitlab-ci-token:${token}`).toString('base64');

    expect(env).toEqual({
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.extraHeader',
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${expected}`,
      GIT_TERMINAL_PROMPT: '0',
    });
  });

  it('never prompts for credentials, so a wrong token fails the build instead of hanging it', () => {
    expect(buildGitCredentialEnv(token).GIT_TERMINAL_PROMPT).toBe('0');
  });
});

/**
 * Sources that only allow SSH (a GitLab that is closed to the outside except for SSH with keys).
 * deploy.party clones them with the source's own key and accepts only the host key stored on the
 * source: an unknown or changed host key stops the clone instead of building code from an unknown
 * server.
 */
describe('git clone over SSH', () => {
  it('clones the SSH URL unchanged, without a shell and without credentials in the arguments', () => {
    expect(buildGitSshCloneArgs({ branch: 'main', repositoryUrl: 'git@git.example.com:group/repo.git', target: '/data/x/code' })).toEqual([
      'clone',
      '-b',
      'main',
      '--',
      'git@git.example.com:group/repo.git',
      '/data/x/code',
    ]);
    expect(buildGitSshCloneArgs({ branch: 'main', repositoryUrl: 'ssh://git@git.example.com:2222/group/repo.git', target: '/x' })[4]).toBe(
      'ssh://git@git.example.com:2222/group/repo.git',
    );
  });

  it('accepts the URL forms GitLab shows for SSH', () => {
    for (const url of [
      'git@git.example.com:group/repo.git',
      'git@git.example.com:group/sub-group/repo_name.git',
      'git@git.example.com:/srv/git/repo.git',
      'ssh://git@git.example.com/group/repo.git',
      'ssh://git@git.example.com:2222/group/repo.git',
      'ssh://git.example.com/group/repo',
    ]) {
      expect(assertSshRepositoryUrl(url)).toBe(url);
    }
  });

  it('rejects anything that is not a plain SSH remote', () => {
    for (const url of [
      'https://git.example.com/group/repo.git',
      'git.example.com/group/repo.git',
      'file:///etc',
      '/etc/passwd',
      'ext::sh -c id',
      'git@-oProxyCommand=id:repo',
      '-oProxyCommand=id',
      'git@git.example.com:-repo',
      'ssh://-oProxyCommand=id/repo',
      'git@git.example.com:group/repo.git; id',
      'git@git.example.com:group/repo.git id',
      'git@git.example.com:../repo',
      '',
    ]) {
      expect(() => assertSshRepositoryUrl(url)).toThrow('Invalid SSH repository URL');
    }
  });

  it('validates the branch like the https clone', () => {
    expect(() => buildGitSshCloneArgs({ branch: 'v1$(id)', repositoryUrl: 'git@git.example.com:a/b.git', target: '/x' })).toThrow(
      'Invalid branch or tag name',
    );
  });

  it('runs ssh with the source key only, the stored host key only and never interactively', () => {
    const env = buildGitSshEnv({ identityFile: '/tmp/deploy-party-ssh-a1/id', knownHostsFile: '/tmp/deploy-party-ssh-a1/known_hosts' });
    const command = env.GIT_SSH_COMMAND;

    expect(command).toContain("-i '/tmp/deploy-party-ssh-a1/id'");
    expect(command).toContain('-o IdentitiesOnly=yes');
    expect(command).toContain('-o IdentityAgent=none');
    expect(command).toContain("-o UserKnownHostsFile='/tmp/deploy-party-ssh-a1/known_hosts'");
    expect(command).toContain('-o GlobalKnownHostsFile=/dev/null');
    expect(command).toContain('-o StrictHostKeyChecking=yes');
    expect(command).toContain('-o BatchMode=yes');
    expect(command).toContain('-F /dev/null');
    expect(env.GIT_TERMINAL_PROMPT).toBe('0');
  });

  it('refuses file paths that would break out of the quoted ssh command', () => {
    expect(() => buildGitSshEnv({ identityFile: "/tmp/a'; id; '", knownHostsFile: '/tmp/k' })).toThrow('Invalid path');
    expect(() => buildGitSshEnv({ identityFile: '/tmp/a', knownHostsFile: 'relative/known_hosts' })).toThrow('Invalid path');
  });
});
