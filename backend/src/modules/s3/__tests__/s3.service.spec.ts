import { describe, expect, it, mock } from 'bun:test'
import { S3Service, type S3ClientLike } from '@backend/modules/s3/s3.service'

function createMockClient() {
  const write = mock(async (_data: Buffer, _options?: { type?: string }) => 4)
  const del = mock(async () => {})
  const exists = mock(async () => true)
  const bytes = mock(async () => new Uint8Array([1, 2, 3, 4]))
  const stream = mock(
    () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3, 4]))
          controller.close()
        },
      }),
  )
  const file = mock((_key: string, _options?: { bucket?: string }) => ({
    write,
    delete: del,
    exists,
    bytes,
    stream,
  }))

  return { client: { file } satisfies S3ClientLike, file, write, del, exists, bytes, stream }
}

describe('S3Service', () => {
  it('uploads bytes to the target bucket with content-type', async () => {
    const { client, file, write } = createMockClient()
    const service = new S3Service(client)
    const payload = Buffer.from('hello')

    await service.uploadFile('images/poster.webp', payload, 'gmd', 'image/webp')

    expect(file).toHaveBeenCalledWith('images/poster.webp', { bucket: 'gmd' })
    expect(write).toHaveBeenCalledWith(payload, { type: 'image/webp' })
  })

  it('deletes a key from the target bucket', async () => {
    const { client, file, del } = createMockClient()
    const service = new S3Service(client)

    await service.deleteFile('avatars/avatar.webp', 'gmd')

    expect(file).toHaveBeenCalledWith('avatars/avatar.webp', { bucket: 'gmd' })
    expect(del).toHaveBeenCalledTimes(1)
  })

  it('checks file existence and reads bytes as Buffer', async () => {
    const { client, file, exists, bytes } = createMockClient()
    const service = new S3Service(client)

    expect(await service.fileExists('images/a.webp', 'gmd')).toBe(true)
    expect(file).toHaveBeenCalledWith('images/a.webp', { bucket: 'gmd' })
    expect(exists).toHaveBeenCalledTimes(1)

    const result = await service.getFileBytes('images/a.webp', 'gmd')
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

    expect(await service.getFileBytes('images/missing.webp', 'gmd')).toBeNull()
  })

  it('rethrows non-404 S3 errors from getFileBytes', async () => {
    const { client, bytes } = createMockClient()
    bytes.mockImplementationOnce(async () => {
      const err = new Error('Access Denied') as Error & { code?: string }
      err.code = 'AccessDenied'
      throw err
    })
    const service = new S3Service(client)

    await expect(service.getFileBytes('images/secret.webp', 'gmd')).rejects.toThrow('Access Denied')
  })

  it('streams bytes via getFileStream and returns null when missing', async () => {
    const { client, exists, stream } = createMockClient()
    const service = new S3Service(client)

    const readable = await service.getFileStream('prints/files/p1/f1.3mf', 'gmd')
    expect(readable).not.toBeNull()
    expect(stream).toHaveBeenCalledTimes(1)
    expect(await new Response(readable).bytes()).toEqual(new Uint8Array([1, 2, 3, 4]))

    exists.mockImplementationOnce(async () => false)
    expect(await service.getFileStream('prints/files/p1/missing.3mf', 'gmd')).toBeNull()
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
