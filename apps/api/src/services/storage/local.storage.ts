import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { NotFoundError } from '../../utils/errors';
import { FileStorageService, StoredObject } from './storage.interface';

export class LocalDiskStorageService implements FileStorageService {
  public readonly isCloud = false;
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(process.cwd(), baseDir);
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
  }

  private resolveSafePath(key: string): string {
    const normalized = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.resolve(this.baseDir, normalized);
    if (!fullPath.startsWith(this.baseDir)) {
      throw new Error('Invalid storage key path');
    }
    return fullPath;
  }

  async putObject(params: {
    key: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<StoredObject> {
    const targetPath = this.resolveSafePath(params.key);
    await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.promises.writeFile(targetPath, params.buffer);
    const checksum = crypto.createHash('sha256').update(params.buffer).digest('hex');

    return {
      key: params.key,
      provider: 'LOCAL',
      sizeBytes: params.buffer.length,
      checksum,
      url: null,
    };
  }

  async getObjectStream(key: string): Promise<Readable> {
    const targetPath = this.resolveSafePath(key);
    if (!fs.existsSync(targetPath)) {
      throw new NotFoundError('Stored document file not found');
    }
    return fs.createReadStream(targetPath);
  }

  async getSignedDownloadUrl(): Promise<string | null> {
    return null;
  }

  async deleteObject(key: string): Promise<void> {
    const targetPath = this.resolveSafePath(key);
    if (fs.existsSync(targetPath)) {
      await fs.promises.unlink(targetPath);
    }
  }
}
