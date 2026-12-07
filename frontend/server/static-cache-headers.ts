import { relative } from 'node:path'

const DIST_ASSETS_DIRECTORY = /[\\/]dist[\\/]assets[\\/]/
const DIST_FONTS_DIRECTORY = /[\\/]dist[\\/]fonts[\\/]/
const DIST_PUBLIC_MEDIA_DIRECTORY = /[\\/]dist[\\/](?:images|icons)[\\/]/
const DIST_FAVICON_FILE = /[\\/]dist[\\/](?:favicon[^\\/]*|apple-touch-icon[^\\/]*)$/

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable'
const FONTS_CACHE_CONTROL = 'public, max-age=604800'
// Имена картинок/иконок из public/ не хешируются, поэтому immutable тут соврёт: файл могут заменить.
const PUBLIC_MEDIA_CACHE_CONTROL = 'public, max-age=86400'

type HeaderSetter = {
  setHeader: (name: string, value: string) => void
}

export function setAssetCacheHeaders(res: HeaderSetter, filePath: string, root?: string): void {
  if (root) {
    const rel = relative(root, filePath).replaceAll('\\', '/')
    if (rel.startsWith('assets/')) {
      res.setHeader('Cache-Control', IMMUTABLE_CACHE_CONTROL)
      return
    }
    if (rel.startsWith('fonts/')) {
      res.setHeader('Cache-Control', FONTS_CACHE_CONTROL)
      return
    }
    if (
      rel.startsWith('images/') ||
      rel.startsWith('icons/') ||
      /^(?:favicon|apple-touch-icon)/.test(rel)
    ) {
      res.setHeader('Cache-Control', PUBLIC_MEDIA_CACHE_CONTROL)
    }
    return
  }

  if (DIST_ASSETS_DIRECTORY.test(filePath)) {
    res.setHeader('Cache-Control', IMMUTABLE_CACHE_CONTROL)
    return
  }

  if (DIST_FONTS_DIRECTORY.test(filePath)) {
    res.setHeader('Cache-Control', FONTS_CACHE_CONTROL)
    return
  }

  if (DIST_PUBLIC_MEDIA_DIRECTORY.test(filePath) || DIST_FAVICON_FILE.test(filePath)) {
    res.setHeader('Cache-Control', PUBLIC_MEDIA_CACHE_CONTROL)
  }
}
