import crypto from 'crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable } from 'stream';
import { env } from '../../config/env';
import { NotFoundError } from '../../utils/errors';
import { FileStorageService, StoredObject } from './storage.interface';

export class S3StorageService implements FileStorageService {
  public readonly isCloud = true;
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor() {
    this.bucket = env.S3_BUCKET;
    this.client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials:
        env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY
          ? {
              accessKeyId: env.S3_ACCESS_KEY_ID,
              secretAccessKey: env.S3_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
  }

  async putObject(params: {
    key: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<StoredObject> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
        Body: params.buffer,
        ContentType: params.mimeType,
      })
    );

    const checksum = crypto.createHash('sha256').update(params.buffer).digest('hex');
    const url = await this.getSignedDownloadUrl(params.key);

    return {
      key: params.key,
      provider: 'S3',
      sizeBytes: params.buffer.length,
      checksum,
      url,
    };
  }

  async getObjectStream(key: string): Promise<Readable> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
    if (!response.Body) {
      throw new NotFoundError('Document body not found in S3');
    }
    return response.Body as Readable;
  }

  async getSignedDownloadUrl(
    key: string,
    expiresInSeconds = env.S3_SIGNED_URL_EXPIRES_SECONDS,
    filename?: string
  ): Promise<string | null> {
    if (env.S3_PUBLIC_URL_BASE) {
      const base = env.S3_PUBLIC_URL_BASE.replace(/\/+$/, '');
      return `${base}/${key}`;
    }

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ...(filename
        ? { ResponseContentDisposition: `inline; filename="${encodeURIComponent(filename)}"` }
        : {}),
    });

    return getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
  }
}
