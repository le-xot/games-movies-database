const DEFAULT_AVATAR_SIZE = 256

export interface SquareCropRect {
  sx: number
  sy: number
  sSize: number
  targetSize: number
}

export function computeSquareCrop(
  width: number,
  height: number,
  maxSize = DEFAULT_AVATAR_SIZE,
): SquareCropRect {
  const sSize = Math.min(width, height)
  return {
    sx: Math.floor((width - sSize) / 2),
    sy: Math.floor((height - sSize) / 2),
    sSize,
    targetSize: Math.min(maxSize, sSize),
  }
}

/**
 * Обрезает изображение по центру до квадрата (до 256×256) и отдаёт PNG
 * без двойного lossy-перекодирования — финальный WebP кодирует сервер.
 * При невозможности декодировать на клиенте возвращает исходный файл,
 * чтобы сервер сам валидировал и вернул корректную ошибку.
 */
export async function cropAvatarToSquare(file: File, maxSize = DEFAULT_AVATAR_SIZE): Promise<File> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    return file
  }

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return file
  }

  try {
    if (bitmap.width <= 0 || bitmap.height <= 0) {
      return file
    }

    const { sx, sy, sSize, targetSize } = computeSquareCrop(bitmap.width, bitmap.height, maxSize)
    const canvas = document.createElement('canvas')
    canvas.width = targetSize
    canvas.height = targetSize

    const context = canvas.getContext('2d')
    if (!context) {
      return file
    }

    context.drawImage(bitmap, sx, sy, sSize, sSize, 0, 0, targetSize, targetSize)

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/png')
    })
    if (!blob) {
      return file
    }

    return new File([blob], 'avatar.png', { type: 'image/png' })
  } finally {
    bitmap.close()
  }
}
