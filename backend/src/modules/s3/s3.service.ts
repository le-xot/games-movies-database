import { Logger } from '@backend/utils/logger'

export interface S3FileHandle {
  write(data: Buffer, options?: { type?: string }): Promise<number>
  delete(): Promise<void>
  exists(): Promise<boolean>
  bytes(): Promise<Uint8Array>
}

export interface S3ClientLike {
  file(key: string, options?: { bucket?: string }): S3FileHandle
}

export interface S3Config {
  accessKeyId: string
  secretAccessKey: string
  endpoint: string
  region?: string
}

function isClientLike(input: S3Config | S3ClientLike): input is S3ClientLike {
  return 'file' in input && typeof input.file === 'function'
}

export class S3Service {
  private readonly logger = new Logger(S3Service.name)
  private readonly client: S3ClientLike

  constructor(configOrClient: S3Config | S3ClientLike) {
    this.client = isClientLike(configOrClient) ? configOrClient : new Bun.S3Client(configOrClient)
  }

  async uploadFile(
    key: string,
    buffer: Buffer,
    bucket: string,
    contentType: string,
  ): Promise<void> {
    const file = this.client.file(key, { bucket })
    await file.write(buffer, { type: contentType })
    this.logger.debug(`S3 upload: ${bucket}/${key}`)
  }

  async deleteFile(key: string, bucket: string): Promise<void> {
    const file = this.client.file(key, { bucket })
    await file.delete()
    this.logger.debug(`S3 delete: ${bucket}/${key}`)
  }

  async fileExists(key: string, bucket: string): Promise<boolean> {
    const file = this.client.file(key, { bucket })
    return await file.exists()
  }

  async getFileBytes(key: string, bucket: string): Promise<Buffer> {
    const file = this.client.file(key, { bucket })
    const bytes = await file.bytes()
    return Buffer.from(bytes)
  }
}
