import { containerImageName } from './registry-image.helper';

/**
 * A GitLab registry keeps images next to the project, so the image name is derived from the https URL of
 * the repository. An SSH remote (`git@host:group/repo.git`) is no such URL: deriving from it produced
 * `git@gitlab.example.com:group:5050/repo.git`, which Docker rejects ("invalid reference format").
 */
describe('image name of a container in its registry', () => {
  const id = '6b217d3138da96b698bcf451';

  it('keeps the GitLab registry path for https repositories, as before', () => {
    expect(containerImageName('https://gitlab.example.com/group/repo', 'registry.gitlab.example.com', id)).toBe(
      'gitlab.example.com:5050/group/repo',
    );
    expect(containerImageName('gitlab.example.com/group/repo', 'gitlab.example.com:5050', id)).toBe(
      'gitlab.example.com:5050/group/repo',
    );
  });

  it('uses <registry>/<container id> for SSH remotes, also on a GitLab registry', () => {
    for (const url of ['git@gitlab.example.com:group/repo.git', 'ssh://git@gitlab.example.com:2222/group/repo.git']) {
      expect(containerImageName(url, 'registry.gitlab.example.com', id)).toBe(`registry.gitlab.example.com/${id}`);
    }
  });

  it('uses <registry>/<container id> for every other registry, as before', () => {
    expect(containerImageName('https://github.com/acme/repo', 'localhost:5000', id)).toBe(`localhost:5000/${id}`);
    expect(containerImageName('https://gitlab.example.com/group/repo', 'localhost:5000', id)).toBe(`localhost:5000/${id}`);
    expect(containerImageName(undefined, 'localhost:5000', id)).toBe(`localhost:5000/${id}`);
  });
});
