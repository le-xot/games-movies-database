type ImageVariant = 'poster' | 'avatar'

function encodeBase64(url: string): string {
  const bytes = new TextEncoder().encode(url)
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
}

/**
 * Браузер уже держит картинку (память/диск/декод) и может показать её в первом же кадре.
 * `complete` без `naturalWidth` — это битая картинка, её показывать нельзя.
 */
export function isImageReady(
  image: Pick<HTMLImageElement, 'complete' | 'naturalWidth'> | null | undefined,
): boolean {
  return Boolean(image?.complete && image.naturalWidth > 0)
}

export function getImageUrl(originalUrl: string, variant?: ImageVariant): string {
  if (!originalUrl) return ''

  const params = new URLSearchParams({ urlEncoded: encodeBase64(originalUrl) })
  if (variant) params.set('variant', variant)

  return `/api/img?${params.toString()}`
}

const warmedImageUrls = new Set<string>()
const inflightImages = new Set<HTMLImageElement>()

/**
 * Прогревает картинку по готовому URL (например `/api/prints/covers/...` или `/api/img?...`)
 * в memory cache браузера до появления `<img>` в DOM, чтобы `isImageReady()` сразу
 * вернул `true` и картинка открылась в первом же кадре. При ошибке URL снимается
 * из кэша прогретых, чтобы следующая попытка могла повторить загрузку.
 */
export function preloadImageUrl(src?: string | null): void {
  if (!src || typeof Image === 'undefined') return
  if (warmedImageUrls.has(src)) return

  warmedImageUrls.add(src)

  const image = new Image()
  inflightImages.add(image)

  const cleanup = () => {
    inflightImages.delete(image)
    image.onload = null
    image.onerror = null
  }

  image.onload = () => {
    if (typeof image.decode === 'function') {
      void image
        .decode()
        .catch(() => {})
        .finally(cleanup)
    } else {
      cleanup()
    }
  }
  image.onerror = () => {
    cleanup()
    warmedImageUrls.delete(src)
  }

  image.src = src

  if (isImageReady(image)) {
    cleanup()
  }
}

/**
 * Прогревает внешнюю картинку через `/api/img` прокси в memory cache браузера.
 */
export function preloadImage(originalUrl?: string | null, variant?: ImageVariant): void {
  if (!originalUrl) return
  preloadImageUrl(getImageUrl(originalUrl, variant))
}
