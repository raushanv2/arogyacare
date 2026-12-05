import { Readable } from 'stream';

export interface StoredObject {
  key: string;
  provider: 'LOCAL' | 'S3';
  sizeBytes: number;
  checksum: string;
  url?: string | null;
}

export interface FileStorageService {
  readonly isCloud: boolean;

  putObject(params: {
    key: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<StoredObject>;

  getObjectStream(key: string): Promise<Readable>;

  getSignedDownloadUrl(
    key: string,
    expiresInSeconds?: number,
    filename?: string
  ): Promise<string | null>;

  deleteObject(key: string): Promise<void>;
}
