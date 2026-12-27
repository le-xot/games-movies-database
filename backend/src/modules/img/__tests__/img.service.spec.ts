import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { ImageVariant } from '@gmdb/contract'
import {
  makeOversizedPngHeaderFixture,
  makePngFixture,
} from '@backend/__tests__/helpers/image-fixtures'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { S3Service } from '@backend/modules/s3/s3.service'
import { BadRequestError } from '@backend/utils/errors'
import { MAX_IMAGE_BYTES } from '../img-url-safety'
import { ImgService } from '../img.service'

const TEST_BUCKET = 'test-gmd'

function makeImageFixture(): Promise<Buffer> {
  return new Bun.Image(makePngFixture(120, 180)).jpeg({ quality: 92 }).buffer()
}

function installFetch(
  bytes: Buffer,
  contentType = 'image/jpeg',
  contentLength: string | null = null,
) {
  const originalFetch = globalThis.fetch
  const fetchMock = mock(() =>
    Promise.resolve({
      ok: true,
      status: 200,
      headers: {
        get: (name: string) => {
          if (name === 'content-type') return contentType
          if (name === 'content-length') return contentLength
          return null
        },
      },
      arrayBuffer: () => Promise.resolve(bytes),
    } as any),
  )
  globalThis.fetch = fetchMock as any
  return {
    fetchMock,
    restore: () => {
      globalThis.fetch = originalFetch
    },
  }
}

const toBase64 = (url: string) => Buffer.from(url).toString('base64')
const cacheKey = (url: string) => `images/${createHash('sha256').update(url).digest('hex')}.webp`

describe('ImgService', () => {
  let service: ImgService
  let mockS3: S3Service
  let fixture: Buffer

  beforeEach(async () => {
    mockS3 = createMock(S3Service)
    service = new ImgService(mockS3, { bucket: TEST_BUCKET }, { exists: async () => true })
    fixture = await makeImageFixture()
  })

  describe('getImageContent', () => {
    it('returns the cached image from S3 without fetching the source or running a HEAD check', async () => {
      const cached = Buffer.from('cached-webp-bytes')
      mockS3.fileExists = mock(() => Promise.resolve(true))
      mockS3.getFileBytes = mock(() => Promise.resolve(cached))
      const { fetchMock, restore } = installFetch(fixture)

      try {
        const url = 'https://93.184.216.34/a.jpg'
        const result = await service.getImageContent(toBase64(url))

        expect(result).toEqual({ buffer: cached, contentType: 'image/webp' })
        expect(mockS3.getFileBytes).toHaveBeenCalledWith(cacheKey(url), TEST_BUCKET)
        expect(mockS3.fileExists).not.toHaveBeenCalled()
        expect(fetchMock).not.toHaveBeenCalled()
        expect(mockS3.uploadFile).not.toHaveBeenCalled()
      } finally {
        restore()
      }
    })

    it('re-encodes a fetched poster to a 300x450 webp under the images/ prefix', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      mockS3.uploadFile = mock(() => Promise.resolve()) as any
      const url = 'https://93.184.216.34/poster.jpg'
      const { restore } = installFetch(fixture)

      try {
        const result = await service.getImageContent(toBase64(url))

        expect(result.contentType).toBe('image/webp')
        const meta = await new Bun.Image(result.buffer).metadata()
        expect(meta.width).toBe(300)
        expect(meta.height).toBe(450)
        expect(mockS3.uploadFile).toHaveBeenCalledWith(
          cacheKey(url),
          expect.any(Buffer),
          TEST_BUCKET,
          'image/webp',
        )
      } finally {
        restore()
      }
    })

    it('encodes the poster at webp quality 65', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      let uploaded: Buffer | undefined
      mockS3.uploadFile = mock((_key, buffer) => {
        uploaded = buffer
        return Promise.resolve()
      }) as any
      const { restore } = installFetch(fixture)

      try {
        await service.getImageContent(toBase64('https://93.184.216.34/poster.jpg'))
      } finally {
        restore()
      }

      const expected = Buffer.from(
        await new Bun.Image(fixture).resize(300, 450).webp({ quality: 65 }).bytes(),
      )
      const quality80 = Buffer.from(
        await new Bun.Image(fixture).resize(300, 450).webp({ quality: 80 }).bytes(),
      )

      expect(uploaded).toEqual(expected)
      expect(uploaded!.length).toBeLessThan(quality80.length)
    })

    it('re-encodes a fetched avatar to a 64x64 webp', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      mockS3.uploadFile = mock(() => Promise.resolve()) as any
      const url = 'https://93.184.216.34/avatar.jpg'
      const { restore } = installFetch(fixture)

      try {
        const result = await service.getImageContent(toBase64(url), ImageVariant.avatar)

        expect(result.contentType).toBe('image/webp')
        const meta = await new Bun.Image(result.buffer).metadata()
        expect(meta.width).toBe(64)
        expect(meta.height).toBe(64)
        expect(mockS3.uploadFile).toHaveBeenCalledWith(
          `images/${createHash('sha256').update(url).digest('hex')}_avatar.webp`,
          expect.any(Buffer),
          TEST_BUCKET,
          'image/webp',
        )
      } finally {
        restore()
      }
    })

    it('looks up the avatar cache key', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(Buffer.from('cached')))
      const url = 'https://93.184.216.34/avatar.jpg'
      const { restore } = installFetch(fixture)

      try {
        await service.getImageContent(toBase64(url), ImageVariant.avatar)

        expect(mockS3.getFileBytes).toHaveBeenCalledWith(
          `images/${createHash('sha256').update(url).digest('hex')}_avatar.webp`,
          TEST_BUCKET,
        )
      } finally {
        restore()
      }
    })

    it('encodes avatars at webp quality 80', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      let uploaded: Buffer | undefined
      mockS3.uploadFile = mock((_key, buffer) => {
        uploaded = buffer
        return Promise.resolve()
      }) as any
      const { restore } = installFetch(fixture)

      try {
        await service.getImageContent(
          toBase64('https://93.184.216.34/avatar.jpg'),
          ImageVariant.avatar,
        )
      } finally {
        restore()
      }

      const expected = Buffer.from(
        await new Bun.Image(fixture).resize(64, 64).webp({ quality: 80 }).bytes(),
      )

      expect(uploaded).toEqual(expected)
    })

    it('rejects URLs that are not public http(s)', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      const { restore } = installFetch(fixture)

      try {
        await expect(service.getImageContent(toBase64('file:///etc/passwd'))).rejects.toThrow(
          BadRequestError,
        )
        await expect(service.getImageContent(toBase64('http://127.0.0.1/a.jpg'))).rejects.toThrow(
          BadRequestError,
        )
      } finally {
        restore()
      }
    })

    it('rejects images larger than the size limit', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      const { restore } = installFetch(fixture, 'image/jpeg', String(MAX_IMAGE_BYTES + 1))

      try {
        await expect(
          service.getImageContent(toBase64('https://93.184.216.34/huge.jpg')),
        ).rejects.toThrow(BadRequestError)
      } finally {
        restore()
      }
    })

    it('rejects images above the pixel limit', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      const big = makeOversizedPngHeaderFixture(5001, 5000)
      const { restore } = installFetch(big, 'image/png')

      try {
        await expect(
          service.getImageContent(toBase64('https://93.184.216.34/big.png')),
        ).rejects.toThrow(BadRequestError)
      } finally {
        restore()
      }
    })

    it('aborts reading a chunked stream without content-length as soon as it exceeds the limit', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      const originalFetch = globalThis.fetch
      const chunkSize = 2 * 1024 * 1024
      let chunksPulled = 0
      let cancelled = false

      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          chunksPulled += 1
          if (chunksPulled > 20) {
            controller.close()
            return
          }
          controller.enqueue(new Uint8Array(chunkSize))
        },
        cancel() {
          cancelled = true
        },
      })

      globalThis.fetch = mock(() =>
        Promise.resolve(
          new Response(stream, {
            status: 200,
            headers: { 'content-type': 'image/jpeg' },
          }),
        ),
      ) as any

      try {
        await expect(
          service.getImageContent(toBase64('https://93.184.216.34/stream.jpg')),
        ).rejects.toThrow(BadRequestError)
        expect(cancelled).toBe(true)
        expect(chunksPulled).toBeLessThan(10)
      } finally {
        globalThis.fetch = originalFetch
      }
    })

    it('passes a timeout signal when fetching via PROXY', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      mockS3.uploadFile = mock(() => Promise.resolve()) as any
      const proxiedService = new ImgService(
        mockS3,
        { bucket: TEST_BUCKET, proxyBase: 'https://proxy.example.com/fetch' },
        { exists: async () => true },
      )
      const { fetchMock, restore } = installFetch(fixture)

      try {
        await proxiedService.getImageContent(toBase64('https://93.184.216.34/via-proxy.jpg'))

        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        expect(init.signal).toBeInstanceOf(AbortSignal)
      } finally {
        restore()
      }
    })

    it('rejects arbitrary disallowed hosts when not present in DB', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      const strictService = new ImgService(
        mockS3,
        { bucket: TEST_BUCKET },
        { exists: async () => false },
      )
      const { fetchMock, restore } = installFetch(fixture)

      try {
        await expect(
          strictService.getImageContent(toBase64('https://evil.example/bomb.jpg')),
        ).rejects.toThrow(BadRequestError)
        expect(fetchMock).not.toHaveBeenCalled()
      } finally {
        restore()
      }
    })

    it('deduplicates concurrent fetches for the same uncached image key', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      mockS3.uploadFile = mock(() => Promise.resolve()) as any
      const url = 'https://93.184.216.34/concurrent.jpg'
      const { fetchMock, restore } = installFetch(fixture)

      try {
        const [first, second] = await Promise.all([
          service.getImageContent(toBase64(url)),
          service.getImageContent(toBase64(url)),
        ])
        expect(first.contentType).toBe('image/webp')
        expect(second.contentType).toBe('image/webp')
        expect(fetchMock).toHaveBeenCalledTimes(1)
      } finally {
        restore()
      }
    })

    it('allows non-allowlisted public hosts when trustedCaller is true (admin poster update)', async () => {
      mockS3.getFileBytes = mock(() => Promise.resolve(null))
      mockS3.uploadFile = mock(() => Promise.resolve()) as any
      const strictService = new ImgService(
        mockS3,
        { bucket: TEST_BUCKET },
        { exists: async () => false },
      )
      const { fetchMock, restore } = installFetch(fixture)

      try {
        const result = await strictService.getImageContent(
          toBase64('https://93.184.216.34/custom-admin-poster.jpg'),
          ImageVariant.poster,
          { trustedCaller: true },
        )
        expect(result.contentType).toBe('image/webp')
        expect(fetchMock).toHaveBeenCalledTimes(1)
      } finally {
        restore()
      }
    })
  })
})
