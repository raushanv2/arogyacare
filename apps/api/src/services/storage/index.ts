import { env } from '../../config/env';
import { LocalDiskStorageService } from './local.storage';
import { S3StorageService } from './s3.storage';
import { FileStorageService } from './storage.interface';

export const storageService: FileStorageService =
  env.STORAGE_PROVIDER === 's3'
    ? new S3StorageService()
    : new LocalDiskStorageService(env.LOCAL_UPLOAD_DIR);

export * from './storage.interface';
