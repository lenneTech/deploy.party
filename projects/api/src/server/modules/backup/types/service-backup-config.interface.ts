export interface ServiceBackupConfig {
  serviceName: string;
  backupTargets: BackupTarget[];
}

export interface BackupTarget {
  containerName: string;
  type: 'DATABASE' | 'VOLUME';
  path?: string;
  dbType?: 'postgresql' | 'mongodb' | 'mariadb';
  /** Services that are stopped while a restored database replaces the running one. */
  stopForRestore?: string[];
}

export enum SupportedBackupServices {
  DIRECTUS = 'DIRECTUS',
}

export const SERVICE_BACKUP_CONFIGS: Record<SupportedBackupServices, ServiceBackupConfig> = {
  [SupportedBackupServices.DIRECTUS]: {
    serviceName: 'DIRECTUS',
    backupTargets: [
      {
        containerName: 'database',
        type: 'DATABASE',
        dbType: 'postgresql',
        // The cache holds schema and content of the previous database and starts empty.
        stopForRestore: ['directus', 'cache'],
      },
      {
        containerName: 'directus',
        type: 'VOLUME',
        path: '/directus/uploads'
      }
    ]
  }
};
