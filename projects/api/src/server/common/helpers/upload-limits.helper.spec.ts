import { INestApplication } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { existsSync, rmSync } from 'fs';
import * as request from 'supertest';
import envConfig from '../../../config.env';
import { BackupController } from '../../modules/backup/backup.controller';
import { BackupService } from '../../modules/backup/backup.service';
import { FileController } from '../../modules/file/file.controller';
import { FileService } from '../../modules/file/file.service';
import { GridFsMulterConfigService } from '../../modules/file/multer-config.service';
import { ProjectController } from '../../modules/project/project.controller';
import { ProjectService } from '../../modules/project/project.service';
import { AvatarController } from '../../modules/user/avatar.controller';
import { UserService } from '../../modules/user/user.service';
import { UPLOAD_LIMITS } from './upload-limits.helper';

// Everything behind the controllers is replaced: no database, no Docker, uploads stay in memory or in a temporary folder
jest.mock('../../../config.env', () => {
  const path = jest.requireActual('fs').mkdtempSync('/tmp/upload-limits-');
  return { __esModule: true, default: { mongoose: { uri: '' }, projectsDir: path, staticAssets: { path } } };
});
jest.mock('@lenne.tech/multer-gridfs-storage', () => ({ GridFsStorage: jest.fn(() => jest.requireActual('multer').memoryStorage()) }));
jest.mock('../../modules/backup/backup.service', () => ({ BackupService: class BackupService {} }));
jest.mock('../../modules/file/file.service', () => ({ FileService: class FileService {} }));
jest.mock('../../modules/project/project.service', () => ({ ProjectService: class ProjectService {} }));
jest.mock('../../modules/user/user.model', () => ({ User: class User {} }));
jest.mock('../../modules/user/user.service', () => ({ UserService: class UserService {} }));

describe('Upload routes limit the parts of a form', () => {
  let app: INestApplication;
  const services = {
    backup: { processUpload: jest.fn() },
    project: { importProjectTemplate: jest.fn(() => ({ id: '1' })) },
    user: { setAvatar: jest.fn((file) => String(existsSync(file.path))) },
  };
  const routes = [
    { content: 'dump', handled: services.backup.processUpload, name: 'backup.tar.gz', path: '/backup/upload/1' },
    { content: '{"name":"a"}', handled: services.project.importProjectTemplate, name: 'a.json', path: '/project/upload-template' },
    { content: 'image', handled: services.user.setAvatar, name: 'a.png', path: '/avatar/upload' },
    { content: 'text', handled: undefined, name: 'a.txt', path: '/files/upload' },
  ];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AvatarController, BackupController, FileController, ProjectController],
      imports: [MulterModule.registerAsync({ useClass: GridFsMulterConfigService } as any)],
      providers: [
        { provide: BackupService, useValue: services.backup },
        { provide: FileService, useValue: {} },
        { provide: ProjectService, useValue: services.project },
        { provide: UserService, useValue: services.user },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    rmSync(envConfig.projectsDir, { force: true, recursive: true });
  });

  beforeEach(() => jest.clearAllMocks());

  /** A form with the given number of parts, the file is the last one */
  const send = (route: (typeof routes)[number], parts: number) => {
    const form = request(app.getHttpServer()).post(route.path);
    for (let i = 1; i < parts; i++) {
      form.field(`field${i}`, 'x');
    }
    return form.attach('file', Buffer.from(route.content), route.name);
  };

  for (const route of routes) {
    it(`${route.path} takes a file alone and with a few fields`, async () => {
      for (const parts of [1, UPLOAD_LIMITS.parts - 1]) {
        const response = await send(route, parts);
        expect(response.status).toBeLessThan(300);
      }
      if (route.handled) {
        expect(route.handled).toHaveBeenCalledTimes(2);
      }
    });

    it(`${route.path} refuses a form with too many parts`, async () => {
      const response = await send(route, UPLOAD_LIMITS.parts + 1);
      expect(response.status).toBe(400);
      expect(response.body.message).toBe('Too many parts');
      if (route.handled) {
        expect(route.handled).not.toHaveBeenCalled();
      }
    });
  }
});
