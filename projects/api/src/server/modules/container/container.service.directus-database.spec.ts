jest.mock('../build/build.service', () => ({ BuildService: class BuildService {} }));
jest.mock('../project/project.service', () => ({ ProjectService: class ProjectService {} }));
jest.mock('../../common/services/docker.service', () => ({ DockerService: class DockerService {} }));
jest.mock('../../common/services/file.service', () => ({ FileService: class FileService {} }));

import { ConfigService } from '@lenne.tech/nest-server';
import { BadRequestException } from '@nestjs/common';
// The models import each other and only load in this order
import '../user/user.model';
import { ContainerService } from './container.service';

const id = '65f000000000000000000001';
const created = { cacheImage: 'redis:8', databaseImage: 'postgis/postgis:17-3.7', databaseVolume: 'database17' };

/** The real service on a stored container; model, Docker and files are replaced. */
function setup(fields: object) {
  const stored: any = { _id: id, buildImage: '11', kind: 'SERVICE', name: 'cms', type: 'DIRECTUS', url: 'cms.example.com', ...fields };
  const save = (_: unknown, values: object) => ({ exec: async () => Object.assign(stored, values) });
  const findById = () => ({ exec: async () => ({ ...stored, id, populate: async () => undefined }), lean: async () => ({ ...stored }) });
  const model = { findById, findByIdAndUpdate: jest.fn(save), updateOne: jest.fn(save) };
  const docker = { createDockerComposeFile: jest.fn(), createDockerfile: jest.fn(), deploy: jest.fn() };
  const files = { checkProjectExist: async () => true };
  const service = new ContainerService(model as any, null, docker as any, null, null, files as any);
  return { docker, model, service, stored };
}

describe('ContainerService database settings of a Directus service', () => {
  beforeAll(() => new ConfigService({}));

  it('stores the database of a new service, so that every later start uses it again', async () => {
    const { docker, service, stored } = setup({ status: 'DRAFT' });

    await service.deploy(id);
    expect(stored).toMatchObject({ ...created, status: 'DEPLOYED' });

    await service.deploy(id);
    expect(docker.createDockerComposeFile).toHaveBeenCalledTimes(2);
    for (const [container] of docker.createDockerComposeFile.mock.calls) {
      expect(container).toMatchObject(created);
    }
  });

  it('leaves a service from before on its previous database', async () => {
    const { docker, service, stored } = setup({ status: 'STOPPED' });

    await service.deploy(id);

    expect(stored.databaseImage).toBeUndefined();
    expect(docker.createDockerComposeFile.mock.calls[0][0].databaseImage).toBeUndefined();
  });

  it.each([{ databaseImage: null, databaseVolume: null }, { databaseImage: '' }, { databaseVolume: null }])(
    'refuses to empty the settings of a service that was created with them (%p)',
    async (input) => {
      const { model, service } = setup({ ...created, status: 'DEPLOYED' });
      const update = service.update(id, input);

      await expect(update).rejects.toThrow(BadRequestException);
      await expect(update).rejects.toThrow('cannot be removed');
      expect(model.findByIdAndUpdate).not.toHaveBeenCalled();
    },
  );

  it('lets a service that was moved later go back', async () => {
    const { service, stored } = setup({ databaseImage: created.databaseImage, databaseVolume: 'moved', status: 'DEPLOYED' });

    await service.update(id, { databaseImage: null, databaseVolume: null });

    expect(stored).toMatchObject({ databaseImage: null, databaseVolume: null });
  });
});
