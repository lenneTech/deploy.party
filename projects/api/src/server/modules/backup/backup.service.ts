import {ConfigService, CrudService, getStringIds, ServiceOptions} from '@lenne.tech/nest-server';
import {BadRequestException, Inject, Injectable, OnApplicationBootstrap} from '@nestjs/common';
import {InjectModel} from '@nestjs/mongoose';
import {PubSub} from 'graphql-subscriptions';
import {Model} from 'mongoose';
import {Backup, BackupDocument} from './backup.model';
import {BackupCreateInput} from './inputs/backup-create.input';
import {BackupInput} from './inputs/backup.input';
import {SchedulerRegistry} from "@nestjs/schedule";
import {CronJob, CronTime} from "cron";
import {DeleteObjectCommand, paginateListObjectsV2, S3Client} from "@aws-sdk/client-s3";
import {ProjectService} from "../project/project.service";
import {DockerService} from "../../common/services/docker.service";
import {Container} from "../container/container.model";
import {ContainerService} from "../container/container.service";
import {ContainerStatus} from "../container/enums/container-status.enum";
import {DatabaseType} from "../container/enums/database-type.enum";
import {execa} from "execa";
import envConfig from "../../../config.env";
import {ContainerKind} from "../container/enums/container-kind.enum";
import axios from "axios";
import {BackupStatus} from "./enum/backup-status.enum";
import {BackupType} from "./enum/backup-type.enum";
import {BackupTarget, SERVICE_BACKUP_CONFIGS, SupportedBackupServices} from "./types/service-backup-config.interface";
import {BackupTmpFiles, packFolder, withStagingCleanup, withTmpCleanup} from "../../common/helpers/backup-tmp-cleanup.helper";
import {postgresDiscardScript, postgresLoadScript, postgresSwapScript, restoreTargetOf, volumeRestoreScript} from "../../common/helpers/service-restore.helper";
import {mkdtemp, open, rm} from "fs/promises";
import {tmpdir} from "os";
import {dirname, join} from "path";
import {encryptCommands, ENCRYPTION_KEY_MISSING, encryptionTmpFiles, isEncryptedKey, parseAgeRecipient} from "../../common/helpers/backup-encryption.helper";
import {keepMongoUsersScript, MONGO_AUTH_ARGS} from "../../common/helpers/mongo-auth.helper";
import {downloadToFile, runInContainer, uploadFromContainer} from "../../common/helpers/backup-transfer.helper";

/**
 * A name or an error text must not look like the result of another backup in the log: no line breaks, and short enough that
 * Docker does not split the line (16 KB).
 */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 2000);

/**
 * Backup service
 */
@Injectable()
export class BackupService extends CrudService<Backup, BackupCreateInput, BackupInput> implements OnApplicationBootstrap {

  // ===================================================================================================================
  // Properties
  // ===================================================================================================================

  // ===================================================================================================================
  // Injections
  // ===================================================================================================================

  /**
   * Constructor for injecting services
   *
   * Hints:
   * To resolve circular dependencies, integrate services as follows:
   * @Inject(forwardRef(() => XxxService)) protected readonly xxxService: WrapperType<XxxService>
   */
  constructor(
    protected override readonly configService: ConfigService,
    @InjectModel('Backup') protected readonly backupModel: Model<BackupDocument>,
    @Inject('PUB_SUB') protected readonly pubSub: PubSub,
    protected schedulerRegistry: SchedulerRegistry,
    protected dockerService: DockerService,
    protected projectService: ProjectService,
    protected containerService: ContainerService,
  ) {
    super({configService: configService, mainDbModel: backupModel, mainModelConstructor: Backup});
  }

  // ===================================================================================================================
  // Constants
  // ===================================================================================================================

  private readonly LOG_LIMIT = 1000;

  // ===================================================================================================================
  // Methods
  // ===================================================================================================================

  /**
   * Push a log entry with slice limit to prevent document size overflow. Never throws: a failing log entry must not end
   * a backup, and as an unhandled rejection it would end the API process.
   */
  private async pushLog(backupId: string, logEntry: string, additionalSet?: Record<string, unknown>): Promise<void> {
    const update: Record<string, unknown> = {
      $push: { log: { $each: [logEntry], $slice: -this.LOG_LIMIT } },
    };
    if (additionalSet) {
      update.$set = additionalSet;
    }
    try {
      await this.mainDbModel.updateOne({ _id: backupId }, update).exec();
    } catch (e) {
      console.error(oneLine(`Backup log entry for ${backupId} failed: ${e.message}`));
    }
  }

  /**
   * Push a restore log entry with slice limit to prevent document size overflow. Never throws, like pushLog.
   */
  private async pushRestoreLog(backupId: string, logEntry: string): Promise<void> {
    try {
      await this.mainDbModel.updateOne(
        { _id: backupId },
        { $push: { restoreLog: { $each: [logEntry], $slice: -this.LOG_LIMIT } } }
      ).exec();
    } catch (e) {
      console.error(oneLine(`Restore log entry for ${backupId} failed: ${e.message}`));
    }
  }

  /** Working files of a backup in /tmp of the container, including those of the encryption. */
  private tmpFiles(backup: Backup, fileName: string, ...staging: string[]): BackupTmpFiles {
    const archive = `/tmp/${fileName}.tar.gz`;
    if (!parseAgeRecipient(backup.ageRecipient)) {
      if (backup.encryptedOnly) {
        throw new Error(ENCRYPTION_KEY_MISSING);
      }
      return {staging, archive};
    }
    const encryption = encryptionTmpFiles(fileName);
    return {staging: [...staging, ...encryption.staging], archive, encryptedArchive: encryption.encryptedArchive};
  }

  /**
   * Creates an archive in the container and uploads it to S3. Resolves only when every step succeeded.
   *
   * The container only creates the archive and its encrypted version. This instance uploads them, so the container needs
   * neither the AWS CLI nor the S3 credentials. With an encryption key both archives are uploaded, the unencrypted one
   * first, with encryptedOnly just the encrypted one. An error never falls back to the unencrypted archive.
   */
  private async storeArchive(
    backup: Backup,
    job: {
      asRoot?: boolean;
      dockerId: string;
      fileName: string;
      folderName: string;
      logPrefix?: string;
      logStderr?: boolean;
      script: string;
      tmpFiles: BackupTmpFiles;
    },
  ): Promise<void> {
    const {asRoot, dockerId, fileName, folderName, logPrefix = '', tmpFiles} = job;
    const log = (line: string) => this.pushLog(getStringIds(backup.id), `${logPrefix}${line}`);
    const run = (script: string, ageFor?: string) => runInContainer(dockerId, script, {
      ageFor,
      asRoot,
      onStdout: (data) => data.toString().split('\n').forEach((line) => log(line)),
      onStderr: (data) => job.logStderr && data.toString().split('\n').forEach((line) => {
        this.pushLog(getStringIds(backup.id), `${logPrefix}ERROR: ${line}`);
      }),
    });
    const upload = (file: string) =>
      uploadFromContainer(backup, dockerId, file, `${folderName}/${file.replace('/tmp/', '')}`, {asRoot, log});

    try {
      // What a failed script leaves is no backup, even if it can be read, e.g. when a file is missing in it.
      await run(withStagingCleanup(`${job.script} || { rc=$?; rm -f ${tmpFiles.archive}; (exit $rc); }`, tmpFiles));
      if (!backup.encryptedOnly) {
        await upload(tmpFiles.archive);
      }
      if (tmpFiles.encryptedArchive) {
        await run(withStagingCleanup(encryptCommands(backup, fileName), tmpFiles), fileName);
        await upload(tmpFiles.encryptedArchive);
      }
    } catch (e) {
      await log(`Backup failed: ${e.message}`);
      // Ends with an error like the backup, its output names the archive that is kept.
      await run(withTmpCleanup('false', tmpFiles)).catch(() => undefined);
      throw e;
    }
    await run(withTmpCleanup('true', tmpFiles)).catch((e) => console.error(oneLine(`Cleanup after backup ${fileName} failed: ${e.message}`)));
  }

  /**
   * Loads the .env of the container if it is mounted. Usually it is not, the variables come from env_file. Without the
   * check `export` ran without arguments and printed every variable, passwords included, into the backup log.
   */
  private loadContainerEnv(container: Container): string {
    const file = `${envConfig.projectsDir}/${container.id}/.env`;
    return `if [ -f ${file} ]; then export $(grep -v '^#' ${file} | xargs); fi`;
  }

  /** The private key is not on this instance on purpose, so it cannot open encrypted backups. */
  private assertRestorable(key: string) {
    if (isEncryptedKey(key)) {
      throw new BadRequestException(
        'This backup is encrypted. Decrypt it with your private key first, see "Encrypted backups" in the administration docs.',
      );
    }
  }

  /** Checks the encryption settings as they will be stored: the input, for omitted fields the stored backup. */
  private checkEncryption(input: BackupInput, stored?: Backup) {
    let recipient: string | undefined;
    try {
      recipient = parseAgeRecipient(input.ageRecipient === undefined ? stored?.ageRecipient : input.ageRecipient);
    } catch (e) {
      throw new BadRequestException(e.message);
    }
    if (!recipient && (input.encryptedOnly ?? stored?.encryptedOnly)) {
      throw new BadRequestException(ENCRYPTION_KEY_MISSING);
    }
  }

  /** A backup that cannot start is noted in its log; an unhandled rejection would end the API process. */
  private async runScheduled(backup: Backup) {
    try {
      await this.backup(backup);
    } catch (e) {
      console.error(oneLine(`Backup ${backup.id} failed: ${e.message}`));
      await this.pushLog(getStringIds(backup.id), `Backup failed: ${e.message}`);
    }
  }

  /** Checks the schedule as it will be stored, like checkEncryption: an invalid one would only fail after saving. */
  private checkSchedule(input: BackupInput, stored?: Backup) {
    const cronExpression = input.cronExpression === undefined ? stored?.cronExpression : input.cronExpression;
    if (!(input.active ?? stored?.active) || !cronExpression) {
      return;
    }
    try {
      new CronTime(cronExpression, 'Europe/Berlin');
    } catch (e) {
      throw new BadRequestException(`Invalid cron expression: ${e.message}`);
    }
  }

  /** Without a path every run of a volume backup fails, so it must not become active. Checks what will be stored. */
  private checkPath(input: BackupInput, stored?: Backup) {
    // A new backup without a type is stored as a volume backup, see the model
    const type = input.type === undefined ? (stored ? stored.type : BackupType.VOLUME) : input.type;
    const path = input.path === undefined ? stored?.path : input.path;
    if ((input.active ?? stored?.active) && type === BackupType.VOLUME && !path?.trim()) {
      throw new BadRequestException('A volume backup needs a path, without one it cannot be active');
    }
  }

  /** Starts the cron job of a backup if it is active and has a cron expression. */
  private schedule(backup: Backup) {
    const id = getStringIds(backup.id);
    if (!backup.active || !backup.cronExpression) {
      console.debug(`CronJob for backup with id ${id} not initialized because it is not active or has no cron expression`);
      return;
    }
    console.debug(`CronJob for backup with id ${id} initialized with ${backup.cronExpression}`);
    this.schedulerRegistry.addCronJob(id, new CronJob(
      backup.cronExpression,
      () => {
        this.runScheduled(backup);
      },
      null,
      true,
      'Europe/Berlin',
      null,
      false
    ));
  }

  private unschedule(id: string) {
    if (this.schedulerRegistry.doesExist('cron', id)) {
      this.schedulerRegistry.deleteCronJob(id);
    }
  }

  async onApplicationBootstrap() {
    const backups = await this.findForce({filterQuery: {active: true}}, {populate: ['container']});

    for (const backup of backups) {
      // One invalid schedule must stop neither the API nor the schedules of the other backups.
      try {
        this.schedule(backup);
      } catch (e) {
        console.error(oneLine(`Schedule of backup ${backup.id} could not be started: ${e.message}`));
        await this.pushLog(getStringIds(backup.id), `ERROR: Schedule could not be started: ${e.message}`);
      }
    }

    await this.endInterruptedRestores();
  }

  /** A restore ends with this instance, so after a restart no container may stay in RESTORING. */
  private async endInterruptedRestores() {
    try {
      const containers = await this.containerService.findForce({filterQuery: {status: ContainerStatus.RESTORING}});
      for (const container of containers) {
        const containerId = getStringIds(container.id);
        console.error(`Restore for ${containerId} was interrupted by a restart`);
        const [backup] = await this.findForce({filterQuery: {container: containerId}});
        if (backup) {
          await this.pushRestoreLog(getStringIds(backup.id), 'ERROR: Restore interrupted by a restart, please check the data and start it again');
        }
        await this.containerService.updateForce(containerId, {status: ContainerStatus.DEPLOYED});
      }
    } catch (e) {
      console.error(oneLine(`Interrupted restores could not be ended: ${e.message}`));
    }
  }

  /**
   * Create new Backup
   * Overwrites create method from CrudService
   */
  override async create(input: BackupCreateInput, serviceOptions?: ServiceOptions): Promise<Backup> {
    this.checkEncryption(input);
    this.checkSchedule(input);
    this.checkPath(input);
    const result = await this.find({filterQuery: {container: getStringIds(input.container)}});

    if (result.length) {
      throw new Error('Backup for this container already exists');
    }

    // Get new Backup
    const createdBackup = await super.create(input, serviceOptions);
    this.schedule(createdBackup);

    // Inform subscriber
    if (serviceOptions?.pubSub === undefined || serviceOptions.pubSub) {
      await this.pubSub.publish('backupCreated', Backup.map(createdBackup));
    }

    // Return created Backup
    return createdBackup;
  }

  async getByContainer(containerId: string) {
    const result = await this.findForce({filterQuery: {container: getStringIds(containerId)}});
    if (!result.length) {
      throw new Error('No backup found');
    }

    return result[0];
  }

  override async update(id: string, input: BackupInput, serviceOptions?: ServiceOptions): Promise<Backup> {
    const stored = await this.mainDbModel.findById(id).lean<Backup>().exec();
    if (input.ageRecipient !== undefined || input.encryptedOnly !== undefined) {
      this.checkEncryption(input, stored);
    }
    this.checkSchedule(input, stored);
    this.checkPath(input, stored);
    const backup = await super.update(id, input, serviceOptions);
    this.unschedule(getStringIds(backup.id));
    this.schedule(backup);

    return backup;
  }

  /** The schedule ends with the backup, otherwise the deleted backup would run on until the next restart. */
  override async delete(id: string, serviceOptions?: ServiceOptions): Promise<Backup> {
    const backup = await super.delete(id, serviceOptions);
    this.unschedule(getStringIds(id));

    return backup;
  }

  async download(containerId: string): Promise<string> {
    const container = await this.containerService.getForce(getStringIds(containerId));

    if (!container || container.status !== ContainerStatus.DEPLOYED) {
      return;
    }

    const project = await this.projectService.getProjectByContainer(container);
    const result = await this.findForce({filterQuery: {container: getStringIds(containerId)}});
    if (!result.length) {
      throw new Error('No backup found');
    }

    const backup = result[0];
    const dockerId = await this.dockerService.getId(getStringIds(container.id));
    const fileName = `${project.name.toLowerCase().replace(/\s/g, "_")}-${container.type}_${new Date().toISOString().replace(/[:|.]/g, "-")}`;

    if (!dockerId) {
      return;
    }

    if (container.kind === ContainerKind.DATABASE) {
      if (container.type === DatabaseType.MONGO) {
        // Without a shell on the host: the container expands MONGO_AUTH_ARGS
        await execa('docker', ['exec', dockerId, 'sh', '-c', `mongodump --uri="mongodb://localhost:27017" ${MONGO_AUTH_ARGS} --out="/tmp/${fileName}" -v`]);
        await execa(`docker exec ${dockerId} sh -c "cd /tmp && tar -zcvf ${fileName}.tar.gz ${fileName}"`, {shell: true});
        await execa(`mkdir -p ${envConfig.projectsDir}/backups`, {shell: true});
        await execa(`docker cp ${dockerId}:/tmp/${fileName}.tar.gz ${envConfig.projectsDir}/backups/${fileName}.tar.gz`, {shell: true});
      } else if (container.type === DatabaseType.MARIA_DB) {
        await execa(`
          export $(grep -v '^#' ${envConfig.projectsDir}/${container.id}/.env | xargs) &&
          echo 'Start dumping' &&
          docker exec ${dockerId} sh -c "mariadb-dump -r /tmp/${fileName}.sql --no-tablespaces --add-drop-table --add-drop-database -u $MYSQL_USER -p$MYSQL_PASSWORD $MYSQL_DATABASE" &&
          docker exec ${dockerId} sh -c "cd /tmp && tar -zcvf ${fileName}.tar.gz ${fileName}.sql" &&
          mkdir -p ${envConfig.projectsDir}/backups &&
          docker cp ${dockerId}:/tmp/${fileName}.tar.gz ${envConfig.projectsDir}/backups/${fileName}.tar.gz &&
          echo 'Finished'`,
          {shell: true});
      }
    } else {
      await execa(`
          echo 'Start dumping' &&
          docker exec ${dockerId} sh -c "cp ${backup.path} /tmp/${fileName} -r" &&
          docker exec ${dockerId} sh -c "cd /tmp && tar -czvf ${fileName}.tar.gz ${fileName}" &&
          echo "Completed files dump at /tmp/${fileName}.tar.gz" &&
          mkdir -p ${envConfig.projectsDir}/backups &&
          docker cp ${dockerId}:/tmp/${fileName}.tar.gz ${envConfig.projectsDir}/backups/${fileName}.tar.gz &&
          echo 'Finished'`,
        {shell: true});
    }

    return `${envConfig.projectsDir}/backups/${fileName}.tar.gz`;
  }

  /** A run that does not start leaves a trace, otherwise missing backups go unnoticed. */
  private async logSkipped(backup: Backup, container?: Container): Promise<void> {
    await this.pushLog(getStringIds(backup.id), `Backup skipped: container is ${container?.status ?? 'missing'}`);
  }

  async backup(backup: Backup, additionalInfos?: {callbackUrl?: string}) {
    console.debug(`Backup for ${backup.id} started at ${new Date().toISOString()}`);
    const startTime = new Date().getTime();
    const container = await this.containerService.get(getStringIds(backup.container));

    if (!container || container.status !== ContainerStatus.DEPLOYED) {
      await this.logSkipped(backup, container);
      return;
    }

    // Handle SERVICE type backups
    if (backup?.type === BackupType.SERVICE) {
      await this.backupService(backup, additionalInfos);
      return;
    }

    // Handle DATABASE type backups or legacy backups (no type) for database containers
    if (backup?.type === BackupType.DATABASE || (backup?.type == null && container.kind === ContainerKind.DATABASE)) {
      // Continue with existing database backup logic below
    } else if (backup?.type === BackupType.VOLUME || (backup?.type == null && container.kind !== ContainerKind.DATABASE)) {
      // Handle volume backups (including legacy backups for non-database containers)
      await this.backupVolume(backup);
      return;
    }

    const project = await this.projectService.getProjectByContainer(container);
    const dockerId = await this.dockerService.getId(getStringIds(container.id));
    const fileName = `${getStringIds(container.id)}-${new Date().toISOString().replace(/[:|.]/g, "-")}`;
    const folderName = `${project.name.toLowerCase().replace(/\s/g, "_")}-${container.type}`;

    if (!dockerId) {
      console.debug(oneLine(`Backup ${backup.id} for ${container.name} failed because no docker id was found`))
      return;
    }

    // Working files in /tmp of the container; storeArchive removes them at the end (archive kept if the upload failed).
    let commands = [];
    let tmpFiles: BackupTmpFiles | undefined;
    if (container.type === DatabaseType.MONGO) {
      tmpFiles = this.tmpFiles(backup, fileName, `/tmp/${fileName}`);
      commands = [
        `echo 'Start dumping'`,
        `mongodump --uri="mongodb://localhost:27017" ${MONGO_AUTH_ARGS} --out="/tmp/${fileName}"`,
        `echo 'Start zipping'`,
        `tar -zcvf /tmp/${fileName}.tar.gz /tmp/${fileName}`,
      ];
    } else if (container.type === DatabaseType.MARIA_DB) {
      tmpFiles = this.tmpFiles(backup, fileName, `/tmp/${fileName}.sql`);
      commands = [
        this.loadContainerEnv(container),
        `echo 'Start dumping'`,
        `mariadb-dump --no-tablespaces -r /tmp/${fileName}.sql --add-drop-table --add-drop-database -u $MYSQL_USER -p$MYSQL_PASSWORD $MYSQL_DATABASE`,
        `ls -al /tmp`,
        `cd /tmp && tar -zcvf ${fileName}.tar.gz ${fileName}.sql`,
        `ls -al /tmp`,
      ];
    }

    if (!tmpFiles) {
      throw new Error(`Backup of ${container.type} is not supported`);
    }

    // Not awaited: the caller only starts the backup, the callback reports the result.
    this.storeArchive(backup, {dockerId, fileName, folderName, script: commands.join(' && '), tmpFiles})
      .then(async () => {
        console.debug(oneLine(`Backup ${backup.id} for ${container.name} finished`));
        await this.pushLog(getStringIds(backup.id), 'Finished', { lastBackup: new Date() });
        return BackupStatus.SUCCEEDED;
      })
      .catch((e) => {
        console.error(oneLine(`Backup ${backup.id} for ${container.name} failed: ${e.message}`));
        return BackupStatus.FAILED;
      })
      .then(async (status) => {
        if (!additionalInfos?.callbackUrl) {
          return;
        }
        const endTime = new Date().getTime();
        // The list comes from S3, which may be what failed. The callback must be sent anyway.
        const backups = await this.listBackups(container.id, {force: true}).catch(() => undefined);
        const lastBackup = backups?.find((b) => b.key.includes(fileName));

        try {
          await axios.post(additionalInfos.callbackUrl, {
            status,
            duration: endTime - startTime,
            size: lastBackup?.size || undefined,
            name: lastBackup?.label || undefined,
            key: lastBackup?.key || undefined
          });
        } catch (e) {
          console.debug(oneLine(`Callback for ${container.name} failed with error ${e}`));
        }
      });
  }

  async backupService(backup: Backup, additionalInfos?: {callbackUrl?: string}) {
    console.debug(`Service backup for ${backup.id} started at ${new Date().toISOString()}`);
    const startTime = new Date().getTime();
    const container = await this.containerService.get(getStringIds(backup.container));

    if (!container || container.status !== ContainerStatus.DEPLOYED) {
      await this.logSkipped(backup, container);
      return;
    }

    const project = await this.projectService.getProjectByContainer(container);
    const serviceName = container.type as keyof typeof SupportedBackupServices;
    const serviceConfig = SERVICE_BACKUP_CONFIGS[serviceName];

    if (!serviceConfig) {
      console.error(`No backup configuration found for service type: ${container.type}`);
      return;
    }

    const fileName = `${getStringIds(container.id)}-${new Date().toISOString().replace(/[:|.]/g, "-")}`;
    const folderName = `${project.name.toLowerCase().replace(/\s/g, "_")}-${container.type}`;

    // Get all Docker service containers for this deployment
    const serviceContainers: any[] = await this.dockerService.getServiceContainers(getStringIds(container.id));
    const backupPromises = [];
    const missing: string[] = [];

    for (const target of serviceConfig.backupTargets) {
      // Find container by checking if the name contains the target container name
      const targetContainer = serviceContainers.find(sc =>
        sc.Names.includes(`_${target.containerName}`)
      );

      if (!targetContainer) {
        console.error(`Container ${target.containerName} not found for service ${serviceName}. Available containers: ${serviceContainers.map(c => c.Names).join(', ')}`);
        missing.push(target.containerName);
        continue;
      }

      const dockerId = targetContainer.ID;
      const targetFileName = `${target.containerName}-${fileName}`;

      if (target.type === 'DATABASE') {
        backupPromises.push(this.backupServiceDatabase(backup, dockerId, targetFileName, target.dbType, folderName));
      } else if (target.type === 'VOLUME' && target.path) {
        backupPromises.push(this.backupServiceVolume(backup, dockerId, targetFileName, target.path, folderName));
      }
    }

    try {
      await Promise.all(backupPromises);
      // The other targets are backed up all the same, but the backup as a whole is incomplete.
      if (missing.length) {
        await this.pushLog(getStringIds(backup.id), `ERROR: not running and not backed up: ${missing.join(', ')}`);
        throw new Error(`Containers not running: ${missing.join(', ')}`);
      }
      await this.pushLog(getStringIds(backup.id), 'Finished', { lastBackup: new Date() });
      console.debug(oneLine(`Backup ${backup.id} for ${container.name} finished`));

      if (additionalInfos?.callbackUrl) {
        const endTime = new Date().getTime();
        try {
          await axios.post(additionalInfos.callbackUrl, {
            status: BackupStatus.SUCCEEDED,
            duration: endTime - startTime
          });
        } catch (e) {
          console.debug(oneLine(`Callback for ${container.name} failed with error ${e}`));
        }
      }
    } catch (error) {
      console.error(oneLine(`Backup ${backup.id} for ${container.name} failed: ${error}`));

      if (additionalInfos?.callbackUrl) {
        const endTime = new Date().getTime();
        try {
          await axios.post(additionalInfos.callbackUrl, {
            status: BackupStatus.FAILED,
            duration: endTime - startTime
          });
        } catch (e) {
          console.debug(oneLine(`Callback for ${container.name} failed with error ${e}`));
        }
      }
    }
  }

  async backupServiceDatabase(backup: Backup, dockerId: string, fileName: string, dbType: string, folderName: string) {
    let commands = [];
    // Neither a failed dump nor a failed archive may reach S3: this last step decides about the result of the script.
    const dumpOk = `if [ -n "$dp_failed" ]; then echo "ERROR: $dp_failed failed, nothing uploaded"; false; fi`;

    switch (dbType) {
      case 'postgresql':
        commands = [
          `echo "Starting PostgreSQL backup as root user"`,
          `whoami`,
          `echo "Checking environment variables..."`,
          `echo "POSTGRES_USER: $POSTGRES_USER"`,
          `echo "POSTGRES_DB: $POSTGRES_DB"`,
          `echo "POSTGRES_PASSWORD length: \${#POSTGRES_PASSWORD}"`,
          `which pg_dump && echo "pg_dump available" || echo "ERROR: pg_dump not available"`,
          `echo 'Testing PostgreSQL connection...'`,
          `PGPASSWORD=$POSTGRES_PASSWORD pg_isready -h localhost -U $POSTGRES_USER -d $POSTGRES_DB && echo "PostgreSQL connection OK" || echo "WARNING: PostgreSQL connection test failed"`,
          `echo 'Starting PostgreSQL dump...'`,
          `PGPASSWORD=$POSTGRES_PASSWORD pg_dump -h localhost -U $POSTGRES_USER -d $POSTGRES_DB > /tmp/${fileName}.sql || dp_failed='database dump'`,
          `ls -la /tmp/${fileName}.sql && echo "PostgreSQL dump created successfully" || echo "ERROR: PostgreSQL dump failed"`,
          `echo 'Start zipping'`,
          `tar -zcvf /tmp/${fileName}.tar.gz /tmp/${fileName}.sql || dp_failed="\${dp_failed:-packing}"`,
          `ls -la /tmp/${fileName}.tar.gz && echo "Archive created successfully" || echo "ERROR: Archive creation failed"`,
          dumpOk,
        ];
        break;
      case 'mongodb':
        commands = [
          `echo 'Start dumping'`,
          `mongodump --uri="mongodb://localhost:27017" ${MONGO_AUTH_ARGS} --out="/tmp/${fileName}" || dp_failed='database dump'`,
          `echo 'Start zipping'`,
          `tar -zcvf /tmp/${fileName}.tar.gz /tmp/${fileName} || dp_failed="\${dp_failed:-packing}"`,
          dumpOk,
        ];
        break;
      default:
        console.error(`Unsupported database type: ${dbType}`);
        return;
    }

    await this.storeArchive(backup, {
      asRoot: true,
      dockerId,
      fileName,
      folderName,
      logPrefix: `[${fileName}] `,
      logStderr: true,
      // Semicolons: the output of the steps after a failed one helps with debugging.
      script: commands.join(' ; '),
      tmpFiles: this.tmpFiles(backup, fileName, `/tmp/${fileName}`, `/tmp/${fileName}.sql`),
    });
    await this.pushLog(getStringIds(backup.id), `[${fileName}] Finished ${dbType} backup`);
  }

  async backupServiceVolume(backup: Backup, dockerId: string, fileName: string, path: string, folderName: string) {
    const commands = [
      `echo "Starting volume backup for ${path} as root user"`,
      `whoami`,
      `echo "Creating files dump for ${path}"`,
      `cp ${path} /tmp/${fileName} -r`,
      `cd /tmp`,
      packFolder(fileName),
      `echo "Completed files dump at /tmp/${fileName}.tar.gz"`,
    ];

    await this.storeArchive(backup, {
      asRoot: true,
      dockerId,
      fileName,
      folderName,
      logPrefix: `[${fileName}] `,
      logStderr: true,
      script: commands.join(' && '),
      tmpFiles: this.tmpFiles(backup, fileName, `/tmp/${fileName}`),
    });
    await this.pushLog(getStringIds(backup.id), `[${fileName}] Finished volume backup for ${path}`);
  }

  async backupVolume(backup: Backup) {
    const container = await this.containerService.get(getStringIds(backup.container));

    if (!container || container.status !== ContainerStatus.DEPLOYED) {
      await this.logSkipped(backup, container);
      return;
    }

    console.debug(oneLine(`Backup for ${container.name} started at ${new Date().toISOString()}`));

    const project = await this.projectService.getProjectByContainer(container);
    const dockerId = await this.dockerService.getId(getStringIds(container.id));
    const fileName = `${getStringIds(container.id)}-${new Date().toISOString().replace(/[:|.]/g, "-")}`;
    const folderName = `${project.name.toLowerCase().replace(/\s/g, "_")}-${container.type}`;

    if (!dockerId) {
      console.debug(oneLine(`Backup ${backup.id} for ${container.name} failed because no docker id was found`))
      return;
    }

    const commands = [
      `echo "Creating files dump"`,
      `cp ${backup.path} /tmp/${fileName} -r`,
      `cd /tmp`,
      packFolder(fileName),
      `echo "Completed files dump at /tmp/${fileName}.tar.gz"`,
    ];

    const tmpFiles = this.tmpFiles(backup, fileName, `/tmp/${fileName}`);
    // Not awaited: the caller only starts the backup.
    this.storeArchive(backup, {dockerId, fileName, folderName, script: commands.join(' && '), tmpFiles})
      .then(() => this.pushLog(getStringIds(backup.id), 'Finished', { lastBackup: new Date() }))
      .then(() => console.debug(oneLine(`Backup ${backup.id} for ${container.name} finished`)))
      .catch((e) => console.error(oneLine(`Backup ${backup.id} for ${container.name} failed: ${e.message}`)));
  }

  async restore(containerId: string, key: string, additionalInfos?: {callbackUrl?: string}) {
    return this.startRestore(containerId, key, additionalInfos, (container, backup, dockerId) =>
      this.restoreDatabase(container, key, backup, dockerId),
    );
  }

  async restoreVolume(containerId: string, key: string, additionalInfos?: {callbackUrl?: string}) {
    return this.startRestore(containerId, key, additionalInfos, (container, backup, dockerId) =>
      this.restoreFiles(container, key, backup, dockerId),
    );
  }

  /**
   * Starts a restore and returns true without waiting for its end: a large archive takes longer than a request may.
   * The restore log, the callback and the status of the container tell how it goes on.
   */
  private async startRestore(
    containerId: string,
    key: string,
    additionalInfos: {callbackUrl?: string} | undefined,
    run: (container: Container, backup: Backup, dockerId: string) => Promise<void>,
  ): Promise<boolean> {
    this.assertRestorable(key);
    console.debug(`Restore for ${containerId} started at ${new Date().toISOString()}`);
    const startTime = new Date().getTime();
    const container = await this.containerService.getForce(containerId);
    if (!container || container.status !== ContainerStatus.DEPLOYED) {
      return;
    }

    await this.containerService.updateForce(containerId, {status: ContainerStatus.RESTORING});
    let backup: Backup;
    let dockerId: string;
    try {
      backup = (await this.findForce({filterQuery: {container: getStringIds(containerId)}}))[0];
      if (!backup) {
        throw new Error('No backup found');
      }
      // The containers of a service are looked up by restoreService.
      if (backup.type !== BackupType.SERVICE) {
        dockerId = await this.dockerService.getId(getStringIds(container.id));
        if (!dockerId) {
          throw new Error('The container is not running');
        }
      }
      // Before the request ends: the app shows the log right after it.
      await this.mainDbModel.updateOne({_id: getStringIds(backup.id)}, {$set: {restoreLog: []}}).exec();
    } catch (e) {
      console.error(oneLine(`Restore for ${containerId} failed: ${e.message}`));
      await this.finishRestore(containerId, key, BackupStatus.FAILED, startTime, additionalInfos);
      return;
    }

    const restore = backup.type === BackupType.SERVICE
      ? this.restoreService(containerId, key, backup, additionalInfos)
      : this.runRestore(containerId, key, backup, startTime, additionalInfos, () => run(container, backup, dockerId));
    restore.catch((e) => console.error(oneLine(`Restore for ${containerId} failed: ${e.message}`)));
    return true;
  }

  /** Runs a restore to its end. Errors go to the restore log and the callback, and the container leaves RESTORING. */
  private async runRestore(
    containerId: string,
    key: string,
    backup: Backup,
    startTime: number,
    additionalInfos: {callbackUrl?: string} | undefined,
    run: () => Promise<void>,
  ) {
    let status = BackupStatus.SUCCEEDED;
    try {
      await run();
    } catch (error) {
      status = BackupStatus.FAILED;
      console.error(oneLine(`Restore for ${containerId} failed: ${error?.message ?? error}`));
      await this.pushRestoreLog(getStringIds(backup.id), `ERROR: Restore failed: ${error?.message ?? error}`);
    }
    await this.finishRestore(containerId, key, status, startTime, additionalInfos);
  }

  private async finishRestore(
    containerId: string,
    key: string,
    status: BackupStatus,
    startTime: number,
    additionalInfos?: {callbackUrl?: string},
  ) {
    try {
      await this.containerService.updateForce(containerId, {status: ContainerStatus.DEPLOYED});
    } catch (e) {
      console.error(oneLine(`Status of ${containerId} after the restore could not be set: ${e.message}`));
    }
    if (additionalInfos?.callbackUrl) {
      try {
        await axios.post(additionalInfos.callbackUrl, {status, key, duration: new Date().getTime() - startTime});
      } catch (e) {
        console.debug(oneLine(`Callback for ${containerId} failed with error ${e}`));
      }
    }
  }

  private async restoreDatabase(container: Container, key: string, backup: Backup, dockerId: string) {
    const project = await this.projectService.getProjectByContainer(container);
    const folderName = `${project.name.toLowerCase().replace(/\s/g, "_")}-${container.type}`;
    let commands = [];
    if (container.type === DatabaseType.MONGO) {
      commands = [
        `tar -xvf /tmp/${key}`,
        keepMongoUsersScript(`/tmp/${key.replace(`${folderName}/`, '').replace('.tar.gz', '')}`),
        `mongorestore --drop --uri="mongodb://localhost:27017" ${MONGO_AUTH_ARGS} /tmp/${key.replace(`${folderName}/`, '').replace('.tar.gz', '')}`,
        `rm -rf /tmp/${folderName}`,
        `rm -rf /tmp/${key}`,
        `rm -rf /tmp/${key.replace('.tar.gz', '')}`,
        `echo 'Finished'`,
      ];
    } else if (container.type === DatabaseType.MARIA_DB) {
      if (key.endsWith('.sql.gz')) {
        const file = `${key.replace(`${folderName}/`, '').replace('.sql.gz', '')}`;
        commands = [
          this.loadContainerEnv(container),
          `zcat /tmp/${key} > /tmp/${folderName}/${file}.sql`,
          `ls -al /tmp/${folderName}`,
          `echo 'Start importing ${file}.sql'`,
          `mariadb -u $MYSQL_USER -p$MYSQL_PASSWORD $MYSQL_DATABASE < '/tmp/${folderName}/${file}.sql'`,
          `echo 'Imported ${file}.sql'`,
          `rm -rf /tmp/${folderName}`,
          `rm -rf /tmp/${key}`,
          `rm -rf /tmp/${key.replace('.sql.gz', '')}`,
          `echo 'Finished'`,
        ];
      } else if (key.endsWith('.sql')) {
        const file = `${key.replace(`${folderName}/`, '').replace('.sql', '')}`;
        commands = [
          this.loadContainerEnv(container),
          `cp /tmp/${key} /tmp/${folderName}/${file}.sql`,
          `ls -al /tmp/${folderName}`,
          `echo 'Start importing ${file}.sql'`,
          `mariadb -u $MYSQL_USER -p$MYSQL_PASSWORD $MYSQL_DATABASE < '/tmp/${folderName}/${file}.sql'`,
          `echo 'Imported ${file}.sql'`,
          `rm -rf /tmp/${folderName}`,
          `rm -rf /tmp/${key}`,
          `rm -rf /tmp/${key.replace('.sql', '')}`,
          `echo 'Finished'`,
        ];
      } else {
        const file = `${key.replace(`${folderName}/`, '').replace('.tar.gz', '')}`;
        commands = [
          this.loadContainerEnv(container),
          `tar -xvf /tmp/${key}`,
          `tar -xvf /tmp/${folderName}/${file}.tar.gz -C /tmp/${folderName}`,
          `echo 'Show dir /tmp/${folderName}'`,
          `ls -al /tmp/${folderName}`,
          `echo 'Start importing ${file}.sql'`,
          `mariadb -u $MYSQL_USER -p$MYSQL_PASSWORD $MYSQL_DATABASE < '/tmp/${folderName}/${file}.sql'`,
          `echo 'Imported ${file}.sql'`,
          `rm -rf /tmp/${folderName}`,
          `rm -rf /tmp/${key}`,
          `rm -rf /tmp/${key.replace('.tar.gz', '')}`,
          `echo 'Finished'`,
        ];
      }
    } else {
      throw new Error(`Restore of ${container.type} is not supported`);
    }

    await this.runRestoreCommands(key, backup, dockerId, commands);
  }

  private async restoreFiles(container: Container, key: string, backup: Backup, dockerId: string) {
    const project = await this.projectService.getProjectByContainer(container);
    const folderName = `${project.name.toLowerCase().replace(/\s/g, "_")}-${container.type}`;
    const file = key.replace('.tar.gz', '').replace(`${folderName}/`, '');
    await this.runRestoreCommands(key, backup, dockerId, [
      `echo "Extract files dump"`,
      `tar -xvf /tmp/${folderName}/${file}.tar.gz -C /tmp/${folderName} 1>/dev/null`,
      `ls -al /tmp/${folderName}`,
      `echo "Copy files to volume"`,
      `cp -a /tmp/${folderName}/${file}/. ${backup.path}`,
      `echo "Remove files"`,
      `rm -rf ./tmp/${key}`,
      `rm -rf ./tmp/${folderName}`,
      `echo 'Finished'`,
    ]);
  }

  /**
   * Restores one archive of a service backup.
   *
   * A service backup has one archive per target (database, files). The name of the archive decides which target is
   * restored, the others stay as they are. Success is reported only when every step succeeded.
   */
  async restoreService(containerId: string, key: string, backup: Backup, additionalInfos?: {callbackUrl?: string}) {
    console.debug(`Service restore for ${containerId} started at ${new Date().toISOString()}`);
    const startTime = new Date().getTime();
    const backupId = getStringIds(backup.id);

    await this.runRestore(containerId, key, backup, startTime, additionalInfos, async () => {
      await this.mainDbModel.updateOne({_id: backupId}, {$set: {restoreLog: []}}).exec();
      const container = await this.containerService.getForce(containerId);
      const config = SERVICE_BACKUP_CONFIGS[container?.type as unknown as SupportedBackupServices];
      if (!config) {
        throw new Error(`Restore is not supported for ${container?.type}`);
      }
      const target = restoreTargetOf(config.backupTargets, key);
      if (!target) {
        throw new Error(`The archive ${key} belongs to none of: ${config.backupTargets.map((t) => t.containerName).join(', ')}`);
      }
      await this.restoreServiceTarget(getStringIds(container.id), key, backup, target);
      await this.pushRestoreLog(backupId, `Restore of ${target.containerName} finished`);
    });
  }

  /** Copies the archive into the container of the target and restores it there. */
  private async restoreServiceTarget(containerId: string, key: string, backup: Backup, target: BackupTarget) {
    const log = (line: string) => this.pushRestoreLog(getStringIds(backup.id), `[${target.containerName}] ${line}`);
    const serviceContainers: any[] = await this.dockerService.getServiceContainers(containerId);
    const dockerId = serviceContainers.find((sc) => sc.Names.includes(`_${target.containerName}`))?.ID;
    if (!dockerId) {
      throw new Error(`Container ${target.containerName} is not running`);
    }

    const stamp = new Date().toISOString().replace(/\D/g, '');
    const name = `restore-${target.containerName}-${stamp}`;
    await log('Downloading archive...');
    await this.copyArchive(backup, key, dockerId, `/tmp/${name}.tar.gz`, {asRoot: true});

    if (target.type === 'VOLUME') {
      await this.runRestoreScript(dockerId, volumeRestoreScript(name, stamp, target.path), log);
      return;
    }
    if (target.dbType !== 'postgresql') {
      throw new Error(`Unsupported database type for restore: ${target.dbType}`);
    }

    await this.runRestoreScript(dockerId, postgresLoadScript(name, stamp), log);
    const services = (target.stopForRestore ?? []).map((service) => `${containerId}_${service}`);
    const stopped: { name: string; replicas: string }[] = [];
    let swapStarted = false;
    try {
      for (const service of services) {
        const {stdout} = await execa('docker', ['service', 'inspect', '--format', '{{.Spec.Mode.Replicated.Replicas}}', service]);
        stopped.push({name: service, replicas: stdout.trim()});
        await log(`Stopping ${service}...`);
        await execa('docker', ['service', 'scale', '--detach=false', `${service}=0`]);
      }
      swapStarted = true;
      await this.runRestoreScript(dockerId, postgresSwapScript(stamp), log);
    } catch (error) {
      if (!swapStarted) {
        await this.runRestoreScript(dockerId, postgresDiscardScript(stamp), log).catch((e) => console.error(oneLine(`${e}`)));
      }
      throw error;
    } finally {
      await this.startServices(stopped.reverse(), log);
    }
  }

  /** Starts every service again, also when one of them fails: none may stay stopped because of another. */
  private async startServices(services: { name: string; replicas: string }[], log: (line: string) => Promise<void>) {
    const failed: string[] = [];
    for (const service of services) {
      try {
        await log(`Starting ${service.name}...`);
        await execa('docker', ['service', 'scale', '--detach=false', `${service.name}=${service.replicas}`], {timeout: 5 * 60 * 1000});
      } catch (e) {
        failed.push(service.name);
        console.error(oneLine(`Starting ${service.name} failed: ${e.message}`));
      }
    }
    if (failed.length) {
      throw new Error(`Not running again after the restore: ${failed.join(', ')}`);
    }
  }

  /** Puts the archive to `/tmp/<key>` in the container and runs the commands there. Without the archive none of them runs. */
  private async runRestoreCommands(key: string, backup: Backup, dockerId: string, commands: string[]) {
    const log = (line: string) => this.pushRestoreLog(getStringIds(backup.id), line);
    const logLines = (data: Buffer) => data.toString().split('\n').forEach((line) => log(line));
    await log('Downloading archive...');
    try {
      // Created by the user of the container, who runs the commands and removes the folder at their end.
      await execa('docker', ['exec', dockerId, 'mkdir', '-p', dirname(`/tmp/${key}`)]);
      await this.copyArchive(backup, key, dockerId, `/tmp/${key}`);
    } catch (e) {
      throw new Error(`the archive could not be downloaded, nothing was changed: ${e.message}`);
    }
    await log('Archive downloaded');
    await runInContainer(dockerId, commands.join(' && '), {onStderr: logLines, onStdout: logLines});
  }

  /**
   * Copies an archive from S3 into the container. This instance downloads it: not every image can install the AWS CLI.
   * The file is written by a process in the container, because `docker cp` cannot write to a /tmp that is a tmpfs.
   */
  private async copyArchive(backup: Backup, key: string, dockerId: string, path: string, options: {asRoot?: boolean} = {}) {
    const dir = await mkdtemp(join(tmpdir(), 'dp-restore-'));
    try {
      await this.downloadArchive(backup, key, join(dir, 'archive'));
      const archive = await open(join(dir, 'archive'), 'r');
      try {
        await execa(
          'docker',
          ['exec', '-i', ...(options.asRoot ? ['-u', 'root'] : []), dockerId, 'sh', '-c', 'cat > "$0"', path],
          {stdin: archive.fd},
        );
      } finally {
        await archive.close();
      }
    } finally {
      await rm(dir, {force: true, recursive: true});
    }
  }

  private downloadArchive(backup: Backup, key: string, file: string): Promise<void> {
    return downloadToFile(backup, key, file);
  }

  /** Runs a restore script as root in the container and writes its output to the restore log. */
  private async runRestoreScript(dockerId: string, script: string, log: (line: string) => Promise<void>) {
    const result = await execa('docker', ['exec', '-u', 'root', dockerId, 'sh', '-c', script], {all: true, reject: false});
    for (const line of (result.all ?? '').split('\n').filter(Boolean)) {
      await log(line);
    }
    if (result.exitCode !== 0) {
      throw new Error(`Step failed with exit code ${result.exitCode}, see the lines above`);
    }
  }

  async processUpload(id: string) {
    const container = await this.containerService.get(getStringIds(id));

    if (!container || container.status !== ContainerStatus.DEPLOYED) {
      return;
    }

    console.debug(oneLine(`process import of backup for ${container.name} started at ${new Date().toISOString()}`));
    const dockerId = await this.dockerService.getId(getStringIds(container.id));
    const result = await this.findForce({filterQuery: {container: getStringIds(id)}});
    if (!result.length) {
      return;
    }

    const backup = result[0];

    if (container.kind === ContainerKind.DATABASE) {
      if (container.type === DatabaseType.MONGO) {
        await execa(`docker cp ${envConfig.projectsDir}/backups/backup.tar.gz ${dockerId}:/tmp/backup.tar.gz`, {shell: true});
        await execa(`docker exec ${dockerId} sh -c "mkdir -p /tmp/backup && tar -xvf /tmp/backup.tar.gz -C /tmp/backup --strip-components=1"`, {shell: true});
        await execa('docker', ['exec', dockerId, 'sh', '-c', keepMongoUsersScript('/tmp/backup')]);
        await execa('docker', ['exec', dockerId, 'sh', '-c', `mongorestore --drop --uri="mongodb://localhost:27017" ${MONGO_AUTH_ARGS} /tmp/backup`]);
        await execa(`docker exec ${dockerId} sh -c "rm -rf /tmp/backup"`, {shell: true});
        await execa(`docker exec ${dockerId} sh -c "rm -rf /tmp/backup.tar.gz"`, {shell: true});
        await execa(`rm -rf ${envConfig.projectsDir}/backups/backup.tar.gz`, {shell: true});
      } else if (container.type === DatabaseType.MARIA_DB) {
        await execa(`
          export $(grep -v '^#' ${envConfig.projectsDir}/${container.id}/.env | xargs) &&
          docker cp ${envConfig.projectsDir}/backups/backup.tar.gz ${dockerId}:/tmp/backup.tar.gz &&
          docker exec ${dockerId} sh -c "tar -xvf /tmp/backup.tar.gz" &&
          echo 'Start import' &&
          docker exec ${dockerId} sh -c "mariadb -u $MYSQL_USER -p$MYSQL_PASSWORD $MYSQL_DATABASE < '/tmp/backup.sql'" &&
          docker exec ${dockerId} sh -c "rm -rf /tmp/backup.tar.gz" &&
          echo 'Finished import' &&
          rm -rf ${envConfig.projectsDir}/backups/backup.tar.gz`,
          {shell: true});
      }
    } else {
      if (!backup) {
        throw new Error('No backup found');
      }

      await execa(`
          docker cp ${envConfig.projectsDir}/backups/backup.tar.gz ${dockerId}:/tmp/backup.tar.gz &&
          docker exec ${dockerId} sh -c "ls -al /tmp"
          docker exec ${dockerId} sh -c "tar -xvf /tmp/backup.tar.gz" &&
          echo 'Start import' &&
          docker exec ${dockerId} sh -c "ls -al /tmp" &&
          docker exec ${dockerId} sh -c "cp -a /tmp/backup/. ${backup.path}" &&
          rm -rf ${envConfig.projectsDir}/backups/backup.tar.gz &&
          rm -rf ${envConfig.projectsDir}/backups/backup &&
          echo 'Finished'`,

        {shell: true});
    }
  }

  async listBackups(containerId: string, serviceOptions?: ServiceOptions): Promise<{ encrypted: boolean; label: string, key: string; size?: number }[]> {
    let files: { encrypted: boolean; label: string, key: string }[] = [];
    const result = await this.find({filterQuery: {container: getStringIds(containerId)}}, serviceOptions);

    if (!result.length) {
      return;
    }

    const backup = result[0];
    const container = await this.containerService.get(getStringIds(backup.container));
    if (!container || container.status !== ContainerStatus.DEPLOYED) {
      return;
    }

    const project = await this.projectService.getProjectByContainer(container);
    const dockerId = await this.dockerService.getId(getStringIds(container.id));
    if (!dockerId) {
      return;
    }

    const s3Client = new S3Client({
      endpoint: backup.host,
      region: backup.region,
      credentials: {
        accessKeyId: backup.key,
        secretAccessKey: backup.secret,
      },
      forcePathStyle: true,
    } as any);

    // Read the object.
    // Create an async iterator over lists of objects in a bucket.
    const folderName = `${project.name.toLowerCase().replace(/\s/g, "_")}-${container.type}/`;
    const paginator = paginateListObjectsV2(
      {client: s3Client},
      {
        Bucket: backup.bucket,
        Delimiter: "/",
        Prefix: folderName,
        StartAfter: folderName,
      }
    );

    for await (const page of paginator) {
      const objects = page.Contents;

      if (!objects?.length) {
        continue;
      }

      files = [...files, ...objects.map((object) => {
        const encrypted = isEncryptedKey(object.Key);
        return {
          encrypted,
          label: object.Key.replace(folderName, '').replace(`${containerId}-`, `${container.name} - `).replace(/\.tar\.gz(\.age)?/, '') + (encrypted ? ' (encrypted)' : ''),
          key: object.Key,
          size: object.Size, // in bytes
        }
      })];
    }

    files = files.sort((a, b) => {
      const aString = a.label.replace(`${container.name} - `, '');
      const aDate = new Date(aString);
      const bString = b.label.replace(`${container.name} - `, '');
      const bDate = new Date(bString);
      return bDate.getTime() - aDate.getTime();
    })

    return files;
  }

  async deleteBackupInS3(containerId: string, key: string, serviceOptions?: ServiceOptions) {
    const result = await this.find({filterQuery: {container: getStringIds(containerId)}}, serviceOptions);

    if (!result.length) {
      return;
    }

    const backup = result[0];
    const container = await this.containerService.get(getStringIds(containerId));
    if (!container || container.status !== ContainerStatus.DEPLOYED) {
      return;
    }

    const project = await this.projectService.getProjectByContainer(container);
    const dockerId = await this.dockerService.getId(getStringIds(container.id));
    if (!dockerId) {
      return;
    }

    const folderName = `${project.name.toLowerCase().replace(/\s/g, "_")}-${container.type}`;
    const s3Client = new S3Client({
      endpoint: backup.host,
      region: backup.region,
      credentials: {
        accessKeyId: backup.key,
        secretAccessKey: backup.secret,
      },
      forcePathStyle: true,
    } as any);

    console.debug(`Deleting backup ${key} in S3`);

    s3Client.send(new DeleteObjectCommand({
      Bucket: backup.bucket,
      Key: `${folderName}/${key}`,
    }), (err, data) => {
      console.debug('Deleted', err, data);
    });
  }
}
