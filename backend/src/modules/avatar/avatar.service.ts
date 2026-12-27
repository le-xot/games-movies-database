import crypto from 'node:crypto'
import { BadRequestError } from '@backend/utils/errors'
import { assertPixelLimit, getImageErrorCode, MAX_IMAGE_PIXELS } from '@backend/utils/image-limits'
import { Logger } from '@backend/utils/logger'
import type { S3Service } from '@backend/modules/s3/s3.service'

const AVATAR_SIZE = 256
const AVATAR_QUALITY = 80
const ALLOWED_AVATAR_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif'])
const AVATARS_KEY_PREFIX = 'avatars'

function avatarKey(userId: string, ext: 'webp' | 'svg'): string {
  return `${AVATARS_KEY_PREFIX}/${userId}.${ext}`
}

export interface AvatarAsset {
  buffer: Buffer
  contentType: 'image/webp' | 'image/svg+xml'
}

export const AVATAR_PALETTE = [
  '#5865F2',
  '#7C3AED',
  '#DB2777',
  '#DC2626',
  '#EA580C',
  '#16A34A',
  '#0891B2',
  '#2563EB',
  '#4F46E5',
  '#9333EA',
]

export function pickAvatarColor(userId: string): string {
  const digest = crypto.createHash('sha256').update(userId).digest()
  const color = AVATAR_PALETTE[(digest[0] ?? 0) % AVATAR_PALETTE.length]
  if (!color) throw new Error('Avatar palette is empty')
  return color
}

export function buildDefaultAvatarSvg(userId: string, login: string): Buffer {
  const letter = Array.from(login.trim())[0]?.toUpperCase() ?? '?'
  const escapedLetter = letter
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" viewBox="0 0 ${AVATAR_SIZE} ${AVATAR_SIZE}">` +
    `<rect width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" fill="${pickAvatarColor(userId)}"/>` +
    `<text x="50%" y="50%" dy="0.35em" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="${AVATAR_SIZE / 2}" font-weight="bold" fill="#ffffff">${escapedLetter}</text>` +
    `</svg>`

  return Buffer.from(svg)
}

function mapImageError(error: unknown): BadRequestError {
  const code = getImageErrorCode(error)
  if (code === 'ERR_IMAGE_TOO_MANY_PIXELS') {
    return new BadRequestError('Image is too large')
  }
  if (code === 'ERR_IMAGE_FORMAT_UNSUPPORTED') {
    return new BadRequestError('Unsupported image format')
  }
  return new BadRequestError('Invalid image file')
}

export interface AvatarConfig {
  bucket: string
}

export class AvatarService {
  private readonly logger = new Logger(AvatarService.name)

  constructor(
    private readonly s3Service: S3Service,
    private readonly config: AvatarConfig,
  ) {}

  async processAndStoreAvatar(userId: string, imageBuffer: Buffer): Promise<string> {
    const metadata = await this.readMetadata(imageBuffer)
    if (!metadata.format || !ALLOWED_AVATAR_FORMATS.has(metadata.format)) {
      throw new BadRequestError('Unsupported image format')
    }
    assertPixelLimit(metadata.width, metadata.height)

    const processed = await this.encodeAvatar(imageBuffer)

    const key = avatarKey(userId, 'webp')
    await this.s3Service.uploadFile(key, processed, this.config.bucket, 'image/webp')
    await this.removeStaleVariant(avatarKey(userId, 'svg'))
    this.logger.debug(`Avatar stored: ${key}`)

    return `/api/avatar/${userId}?t=${Date.now()}`
  }

  private async readMetadata(imageBuffer: Buffer) {
    try {
      return await new Bun.Image(imageBuffer, { maxPixels: MAX_IMAGE_PIXELS }).metadata()
    } catch (error) {
      throw mapImageError(error)
    }
  }

  private async encodeAvatar(imageBuffer: Buffer): Promise<Buffer> {
    try {
      return await new Bun.Image(imageBuffer, { maxPixels: MAX_IMAGE_PIXELS })
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: AVATAR_QUALITY })
        .buffer()
    } catch (error) {
      throw mapImageError(error)
    }
  }

  private async removeStaleVariant(key: string): Promise<void> {
    try {
      if (await this.s3Service.fileExists(key, this.config.bucket)) {
        await this.s3Service.deleteFile(key, this.config.bucket)
      }
    } catch (error) {
      this.logger.warn(`Failed to delete stale avatar variant: ${key}`, error)
    }
  }

  async deleteUserAvatars(userId: string): Promise<void> {
    await Promise.all([
      this.removeStaleVariant(avatarKey(userId, 'webp')),
      this.removeStaleVariant(avatarKey(userId, 'svg')),
    ])
  }

  async generateAndStoreDefaultAvatar(userId: string, login: string): Promise<string> {
    const svg = buildDefaultAvatarSvg(userId, login)
    const key = avatarKey(userId, 'svg')
    await this.s3Service.uploadFile(key, svg, this.config.bucket, 'image/svg+xml')
    await this.removeStaleVariant(avatarKey(userId, 'webp'))
    this.logger.debug(`Default avatar stored: ${key}`)

    return `/api/avatar/${userId}?t=${Date.now()}`
  }

  async getAvatar(userId: string): Promise<AvatarAsset | null> {
    const candidates: Array<{ key: string; contentType: AvatarAsset['contentType'] }> = [
      { key: avatarKey(userId, 'webp'), contentType: 'image/webp' },
      { key: avatarKey(userId, 'svg'), contentType: 'image/svg+xml' },
    ]

    for (const candidate of candidates) {
      try {
        const buffer = await this.s3Service.getFileBytes(candidate.key, this.config.bucket)
        if (!buffer) continue
        return { buffer, contentType: candidate.contentType }
      } catch (error) {
        this.logger.error(`Failed to read avatar from S3: ${candidate.key}`, error)
        return null
      }
    }

    return null
  }
}
