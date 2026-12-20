export function toSafeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

export function generateWatchLink(originalLink: string): string | null {
  const safeOriginal = toSafeHttpUrl(originalLink)
  if (!safeOriginal) return null

  const shikimoriMatch = safeOriginal.match(/shikimori\.(?:one|io)\/animes\/([a-z]?\d+)/)
  if (shikimoriMatch) {
    const movieId = shikimoriMatch[1]
    return `https://kinobox.in/shikimori/${movieId}`
  }

  const kinopoiskMatch = safeOriginal.match(/kinopoisk\.ru\/(film|series)\/(\d+)/)
  if (kinopoiskMatch) {
    const movieId = kinopoiskMatch[2]
    return `https://kinobox.in/movie/${movieId}`
  }

  const igdbMatch = safeOriginal.match(/igdb\.com\/games\/([^/]+)/)
  if (igdbMatch) {
    return safeOriginal
  }

  return null
}
