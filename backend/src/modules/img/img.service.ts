import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { ImageVariant } from '@gmdb/contract'
import {
  assertPublicHttpUrl,
  fetchPublicImage,
  IMAGE_FETCH_TIMEOUT_MS,
  isAllowedImageHost,
  MAX_IMAGE_BYTES,
} from '@backend/modules/img/img-url-safety'
import { BadRequestError } from '@backend/utils/errors'
import { Singleflight } from '@backend/utils/http-client'
import { assertPixelLimit, getImageErrorCode, MAX_IMAGE_PIXELS } from '@backend/utils/image-limits'
import { Logger } from '@backend/utils/logger'
import type { KnownImageUrlChecker } from '@backend/modules/img/repositories/drizzle-img-url.repository'
import type { S3Service } from '@backend/modules/s3/s3.service'

const ALLOWED_IMAGE_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif'])
const MAX_CONCURRENT_IMAGE_JOBS = 6
const IMAGES_KEY_PREFIX = 'images'

interface ImgPreset {
  width: number
  height: number
  quality: number
  keySuffix: string
}

const IMG_PRESETS: Record<ImageVariant, ImgPreset> = {
  [ImageVariant.poster]: { width: 300, height: 450, quality: 65, keySuffix: '' },
  [ImageVariant.avatar]: { width: 64, height: 64, quality: 80, keySuffix: '_avatar' },
}

export interface ImgConfig {
  bucket: string
  proxyBase?: string | undefined
}

async function readBodyWithLimit(response: Response, maxBytes: number): Promise<Buffer> {
  if (!response.body) {
    const fileContent = await response.arrayBuffer()
    if (fileContent.byteLength > maxBytes) {
      throw new BadRequestError('Image is too large')
    }
    return Buffer.from(fileContent)
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue

      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {})
        throw new BadRequestError('Image is too large')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  return Buffer.concat(chunks, totalBytes)
}

export class ImgService {
  private readonly logger = new Logger(ImgService.name)
  private activeJobs = 0
  private readonly waitQueue: Array<() => void> = []
  private readonly inFlight = new Singleflight<string, { buffer: Buffer; contentType: string }>()

  constructor(
    private readonly s3Service: S3Service,
    private readonly config: ImgConfig,
    private readonly knownUrls?: KnownImageUrlChecker,
  ) {}

  private async runWithSlot<T>(task: () => Promise<T>): Promise<T> {
    if (this.activeJobs >= MAX_CONCURRENT_IMAGE_JOBS) {
      await new Promise<void>((resolve) => {
        this.waitQueue.push(resolve)
      })
    }

    this.activeJobs += 1
    try {
      return await task()
    } finally {
      this.activeJobs -= 1
      const next = this.waitQueue.shift()
      next?.()
    }
  }

  private async assertAllowedSource(originalUrl: string): Promise<void> {
    let parsed: URL
    try {
      parsed = new URL(originalUrl)
    } catch {
      throw new BadRequestError('Invalid image URL')
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestError('Only http(s) image URLs are allowed')
    }

    if (isAllowedImageHost(parsed.hostname)) return
    if (this.knownUrls && (await this.knownUrls.exists(originalUrl))) return

    throw new BadRequestError('Image host is not allowed')
  }

  async getImageContent(
    urlBase64: string,
    variant: ImageVariant = ImageVariant.poster,
    options: { trustedCaller?: boolean } = {},
  ) {
    const originalUrl = Buffer.from(urlBase64, 'base64').toString('utf-8')
    const urlHash = createHash('sha256').update(originalUrl).digest('hex')
    const preset = IMG_PRESETS[variant]
    const key = `${IMAGES_KEY_PREFIX}/${urlHash}${preset.keySuffix}.webp`

    try {
      const buffer = await this.s3Service.getFileBytes(key, this.config.bucket)
      if (buffer) {
        return { buffer, contentType: 'image/webp' }
      }
    } catch (e) {
      this.logger.error(`S3 cache read failed: ${key}`, e)
    }

    if (!options.trustedCaller) {
      await this.assertAllowedSource(originalUrl)
    }

    return await this.inFlight.run(key, () =>
      this.runWithSlot(async () => {
        try {
          const defaultHeaders = { 'User-Agent': 'Mozilla/5.0' }
          const proxyBase = this.config.proxyBase
          let response: Response

          if (proxyBase) {
            await assertPublicHttpUrl(originalUrl)
            const fetchUrl = `${proxyBase}${proxyBase.includes('?') ? '&' : '?'}url=${encodeURIComponent(originalUrl)}`
            const proxyResponse = await fetch(fetchUrl, {
              headers: defaultHeaders,
              redirect: 'manual',
              signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
            }).catch((): null => null)
            response =
              proxyResponse?.ok === true
                ? proxyResponse
                : await fetchPublicImage(originalUrl, { headers: defaultHeaders })
          } else {
            response = await fetchPublicImage(originalUrl, { headers: defaultHeaders })
          }

          if (!response.ok) {
            throw new BadRequestError(`Failed to fetch image: ${response.status}`)
          }

          const contentType = response.headers.get('content-type')
          if (!contentType?.startsWith('image/')) {
            this.logger.warn(`URL does not point to an image content-type=${contentType}`)
            throw new BadRequestError('URL does not point to an image')
          }

          const declaredLength = Number(response.headers.get('content-length') ?? '0')
          if (declaredLength > MAX_IMAGE_BYTES) {
            throw new BadRequestError('Image is too large')
          }

          const fileContent = await readBodyWithLimit(response, MAX_IMAGE_BYTES)

          let metadata: { width?: number; height?: number; format?: string }
          try {
            metadata = await new Bun.Image(fileContent, { maxPixels: MAX_IMAGE_PIXELS }).metadata()
          } catch (error: unknown) {
            if (getImageErrorCode(error) === 'ERR_IMAGE_TOO_MANY_PIXELS') {
              throw new BadRequestError('Image is too large')
            }
            throw new BadRequestError('Unsupported image format')
          }

          if (!metadata.format || !ALLOWED_IMAGE_FORMATS.has(metadata.format.toLowerCase())) {
            throw new BadRequestError('Unsupported image format')
          }
          if (metadata.width && metadata.height) {
            assertPixelLimit(metadata.width, metadata.height)
          }

          const imageBytes = await new Bun.Image(fileContent, { maxPixels: MAX_IMAGE_PIXELS })
            .resize(preset.width, preset.height)
            .webp({ quality: preset.quality })
            .bytes()

          const imageBuffer = Buffer.from(imageBytes)

          try {
            await this.s3Service.uploadFile(key, imageBuffer, this.config.bucket, 'image/webp')
          } catch (e) {
            this.logger.error(`Failed to cache image in S3: ${key}`, e)
          }

          return { buffer: imageBuffer, contentType: 'image/webp' }
        } catch (error) {
          if (error instanceof BadRequestError) {
            throw error
          }
          this.logger.warn(
            `Image processing failed: ${error instanceof Error ? error.message : String(error)}`,
          )
          throw new BadRequestError('Failed to process image')
        }
      }),
    )
  }
}
