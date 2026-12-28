import { Injectable } from '@nestjs/common';
import { MulterModuleOptions, MulterOptionsFactory } from '@nestjs/platform-express';
import { GridFsStorage } from '@lenne.tech/multer-gridfs-storage';
import envConfig from '../../../config.env';
import { UPLOAD_LIMITS } from '../../common/helpers/upload-limits.helper';

@Injectable()
export class GridFsMulterConfigService implements MulterOptionsFactory {
  gridFsStorage: any;

  constructor() {
    this.gridFsStorage = new GridFsStorage({
      url: envConfig.mongoose.uri,
      file: (req, file) => {
        return new Promise((resolve) => {
          const filename = file.originalname.trim();
          const fileInfo = {
            filename: filename,
          };
          resolve(fileInfo);
        });
      },
    });
  }

  createMulterOptions(): MulterModuleOptions {
    return {
      limits: UPLOAD_LIMITS,
      storage: this.gridFsStorage,
    };
  }
}
