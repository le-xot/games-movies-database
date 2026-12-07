import { BadRequestError } from '@backend/utils/errors'

export const MAX_IMAGE_PIXELS = 25_000_000

export function getImageErrorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}

export function assertPixelLimit(
  width: number,
  height: number,
  maxPixels = MAX_IMAGE_PIXELS,
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new BadRequestError('Invalid image dimensions')
  }
  if (width * height > maxPixels) {
    throw new BadRequestError('Image is too large')
  }
}
