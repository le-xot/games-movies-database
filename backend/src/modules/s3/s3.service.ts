import { Logger } from '@backend/utils/logger'

export interface S3FileHandle {
  write(data: Buffer, options?: { type?: string }): Promise<number>
  delete(): Promise<void>
  exists(): Promise<boolean>
  bytes(): Promise<Uint8Array>
  stream(): ReadableStream<Uint8Array>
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

const S3_NOT_FOUND_CODES = new Set(['NoSuchKey', 'NotFound', 'ERR_S3_NOT_FOUND'])

function isS3NotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { code?: unknown; statusCode?: unknown; status?: unknown }
  if (typeof candidate.code === 'string' && S3_NOT_FOUND_CODES.has(candidate.code)) return true
  return candidate.statusCode === 404 || candidate.status === 404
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

  async getFileBytes(key: string, bucket: string): Promise<Buffer | null> {
    const file = this.client.file(key, { bucket })
    try {
      const bytes = await file.bytes()
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    } catch (error) {
      if (isS3NotFoundError(error)) return null
      throw error
    }
  }

  async getFileStream(key: string, bucket: string): Promise<ReadableStream<Uint8Array> | null> {
    const file = this.client.file(key, { bucket })
    try {
      if (!(await file.exists())) return null
      return file.stream()
    } catch (error) {
      if (isS3NotFoundError(error)) return null
      throw error
    }
  }
}
