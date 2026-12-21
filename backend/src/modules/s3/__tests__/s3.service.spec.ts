import { describe, expect, it, mock } from 'bun:test'
import { S3Service, type S3ClientLike } from '@backend/modules/s3/s3.service'

function createMockClient() {
  const write = mock(async (_data: Buffer, _options?: { type?: string }) => 4)
  const del = mock(async () => {})
  const exists = mock(async () => true)
  const bytes = mock(async () => new Uint8Array([1, 2, 3, 4]))
  const file = mock((_key: string, _options?: { bucket?: string }) => ({
    write,
    delete: del,
    exists,
    bytes,
  }))

  return { client: { file } satisfies S3ClientLike, file, write, del, exists, bytes }
}

describe('S3Service', () => {
  it('uploads bytes to the target bucket with content-type', async () => {
    const { client, file, write } = createMockClient()
    const service = new S3Service(client)
    const payload = Buffer.from('hello')

    await service.uploadFile('poster.webp', payload, 'images', 'image/webp')

    expect(file).toHaveBeenCalledWith('poster.webp', { bucket: 'images' })
    expect(write).toHaveBeenCalledWith(payload, { type: 'image/webp' })
  })

  it('deletes a key from the target bucket', async () => {
    const { client, file, del } = createMockClient()
    const service = new S3Service(client)

    await service.deleteFile('avatar.webp', 'avatars')

    expect(file).toHaveBeenCalledWith('avatar.webp', { bucket: 'avatars' })
    expect(del).toHaveBeenCalledTimes(1)
  })

  it('checks file existence and reads bytes as Buffer', async () => {
    const { client, file, exists, bytes } = createMockClient()
    const service = new S3Service(client)

    expect(await service.fileExists('a.webp', 'images')).toBe(true)
    expect(file).toHaveBeenCalledWith('a.webp', { bucket: 'images' })
    expect(exists).toHaveBeenCalledTimes(1)

    const result = await service.getFileBytes('a.webp', 'images')
    expect(Buffer.isBuffer(result)).toBe(true)
    expect([...result!]).toEqual([1, 2, 3, 4])
    expect(bytes).toHaveBeenCalledTimes(1)
  })

  it('returns null from getFileBytes when the object does not exist', async () => {
    const { client, bytes } = createMockClient()
    bytes.mockImplementationOnce(async () => {
      const err = new Error('The specified key does not exist.') as Error & { code?: string }
      err.code = 'NoSuchKey'
      throw err
    })
    const service = new S3Service(client)

    expect(await service.getFileBytes('missing.webp', 'images')).toBeNull()
  })

  it('rethrows non-404 S3 errors from getFileBytes', async () => {
    const { client, bytes } = createMockClient()
    bytes.mockImplementationOnce(async () => {
      const err = new Error('Access Denied') as Error & { code?: string }
      err.code = 'AccessDenied'
      throw err
    })
    const service = new S3Service(client)

    await expect(service.getFileBytes('secret.webp', 'images')).rejects.toThrow('Access Denied')
  })

  it('initializes Bun.S3Client with Cloudflare R2 endpoint and region config', () => {
    const service = new S3Service({
      accessKeyId: 'r2-access-key',
      secretAccessKey: 'r2-secret-key',
      endpoint: 'https://account123.r2.cloudflarestorage.com',
      region: 'auto',
    })

    expect(service).toBeInstanceOf(S3Service)
  })
})
