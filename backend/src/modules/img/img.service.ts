import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import {
  assertPublicHttpUrl,
  fetchPublicImage,
  IMAGE_FETCH_TIMEOUT_MS,
  MAX_IMAGE_BYTES,
} from '@backend/modules/img/img-url-safety'
import { ImgVariant } from '@backend/modules/img/img-variant'
import { S3Service } from '@backend/modules/s3/s3.service'
import { env } from '@backend/utils/enviroments'
import { BadRequestError } from '@backend/utils/errors'
import { assertPixelLimit, getImageErrorCode, MAX_IMAGE_PIXELS } from '@backend/utils/image-limits'
import { Logger } from '@backend/utils/logger'

interface ImgPreset {
  width: number
  height: number
  quality: number
  keySuffix: string
}

const IMG_PRESETS: Record<ImgVariant, ImgPreset> = {
  [ImgVariant.POSTER]: { width: 300, height: 450, quality: 65, keySuffix: '' },
  [ImgVariant.AVATAR]: { width: 64, height: 64, quality: 80, keySuffix: '_avatar' },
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

  constructor(
    private readonly s3Service: S3Service,
    private readonly proxyBase: string | undefined = env.PROXY,
  ) {}

  async getImageContent(urlBase64: string, variant: ImgVariant = ImgVariant.POSTER) {
    const originalUrl = Buffer.from(urlBase64, 'base64').toString('utf-8')
    const urlHash = createHash('sha256').update(originalUrl).digest('hex')
    const preset = IMG_PRESETS[variant]
    const key = `${urlHash}${preset.keySuffix}.webp`

    try {
      if (await this.s3Service.fileExists(key, env.S3_BUCKET_IMAGES)) {
        const buffer = await this.s3Service.getFileBytes(key, env.S3_BUCKET_IMAGES)
        return { buffer, contentType: 'image/webp' }
      }
    } catch (e) {
      this.logger.error(`S3 cache read failed: ${key}`, e)
    }

    try {
      const defaultHeaders = { 'User-Agent': 'Mozilla/5.0' }
      const proxyBase = this.proxyBase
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

      const metadata = await new Bun.Image(fileContent, { maxPixels: MAX_IMAGE_PIXELS })
        .metadata()
        .catch((error: unknown) => {
          if (getImageErrorCode(error) === 'ERR_IMAGE_TOO_MANY_PIXELS') {
            throw new BadRequestError('Image is too large')
          }
          return null
        })
      if (metadata?.width && metadata?.height) {
        assertPixelLimit(metadata.width, metadata.height)
      }

      const imageBytes = await new Bun.Image(fileContent, { maxPixels: MAX_IMAGE_PIXELS })
        .resize(preset.width, preset.height)
        .webp({ quality: preset.quality })
        .bytes()

      const imageBuffer = Buffer.from(imageBytes)

      try {
        await this.s3Service.uploadFile(key, imageBuffer, env.S3_BUCKET_IMAGES, 'image/webp')
      } catch (e) {
        this.logger.error(`Failed to cache image in S3: ${key}`, e)
      }

      return { buffer: imageBuffer, contentType: 'image/webp' }
    } catch (error) {
      if (error instanceof BadRequestError) {
        throw error
      }
      throw new BadRequestError(
        `Failed to process image: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
}
