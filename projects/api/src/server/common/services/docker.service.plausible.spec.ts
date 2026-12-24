jest.mock('execa', () => ({ execa: jest.fn().mockResolvedValue({}) }));
jest.mock('../../modules/build/build.service', () => ({ BuildService: class BuildService {} }));
jest.mock('../../modules/container/container.service', () => ({ ContainerService: class ContainerService {} }));

import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { execa } from 'execa';
import { DockerService } from './docker.service';

describe('DockerService.clonePlausibleRepo', () => {
  let dir: string;

  beforeEach(() => {
    (execa as unknown as jest.Mock).mockClear();
    dir = mkdtempSync(join(tmpdir(), 'plausible-'));
  });

  afterEach(() => rmSync(dir, { force: true, recursive: true }));

  // `latest` is what ContainerService.deploy() stores without a version; plausible/community-edition has no such branch
  it.each([
    [undefined, 'v3.2.2'],
    ['latest', 'v3.2.2'],
    ['v3.2.3', 'v3.2.3'],
  ])('clones for buildImage %s the branch %s', async (buildImage, branch) => {
    const service = new DockerService(null, null, null);
    jest.spyOn(service, 'getPath').mockReturnValue(dir);

    await service.clonePlausibleRepo({ buildImage } as any);

    const [command, args] = (execa as unknown as jest.Mock).mock.calls[0];
    expect(command).toBe('git');
    expect(args[args.indexOf('--branch') + 1]).toBe(branch);
  });
});
