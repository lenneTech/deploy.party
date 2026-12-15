import { isSshRepositoryUrl } from '../../modules/build/git-clone.helper';

/**
 * Image name of a container in its registry, without the tag.
 *
 * A GitLab registry keeps images next to the project (`gitlab.example.com:5050/group/repo`), so for a
 * GitLab repository pushed to a GitLab registry the name is derived from the repository's https URL.
 * An SSH remote (`git@host:group/repo.git`) has no such web path; those containers, like every other
 * registry, use `<registry>/<container id>`.
 */
export function containerImageName(repositoryUrl: string | undefined, registryUrl: string | undefined, containerId: string): string {
  if (repositoryUrl?.includes('gitlab') && registryUrl?.includes('gitlab') && !isSshRepositoryUrl(repositoryUrl)) {
    return repositoryUrl.replace(/^https?:\/\//, '').replace(/([^/]+)/, '$1:5050');
  }
  return `${registryUrl}/${containerId}`;
}
