import { createHash } from 'node:crypto'

export const PRINT_ID_PATTERN = '^[a-zA-Z0-9_-]{1,64}$'
export const PRINT_MAX_FILE_BYTES = 50 * 1024 * 1024
export const PRINT_MAX_COVER_BYTES = 15 * 1024 * 1024
export const PRINT_COVER_WIDTH = 1200
export const PRINT_COVER_HEIGHT = 900
export const PRINT_COVER_QUALITY = 85

export const PRINT_ALLOWED_COVER_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif'])

export const PRINT_ALLOWED_FILE_EXTS = ['3mf', 'stl', 'step', 'stp', 'obj', 'gcode', 'zip'] as const
export type PrintAllowedFileExt = (typeof PRINT_ALLOWED_FILE_EXTS)[number]

const ALLOWED_FILE_EXT_SET = new Set<string>(PRINT_ALLOWED_FILE_EXTS)

const BUILD_FILE_MIME_TYPES: Record<PrintAllowedFileExt, string> = {
  '3mf': 'model/3mf',
  stl: 'model/stl',
  step: 'application/step',
  stp: 'application/step',
  obj: 'model/obj',
  gcode: 'text/x-gcode',
  zip: 'application/zip',
}

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
}

export function isAllowedPrintFileExt(ext: string): ext is PrintAllowedFileExt {
  return ALLOWED_FILE_EXT_SET.has(ext)
}

export function getBuildFileMimeType(ext: string): string {
  const normalized = ext.toLowerCase()
  if (isAllowedPrintFileExt(normalized)) {
    return BUILD_FILE_MIME_TYPES[normalized]
  }
  return 'application/octet-stream'
}

export function slugifyFolderName(name: string): string {
  const lower = name.trim().toLowerCase()
  let transliterated = ''
  for (const ch of lower) {
    transliterated += CYRILLIC_TO_LATIN[ch] ?? ch
  }

  const slug = transliterated
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)

  if (slug.length > 0) return slug

  const fallbackHash = createHash('sha256').update(lower).digest('hex').slice(0, 8)
  return `folder-${fallbackHash}`
}

export function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? ''
  const withoutControls = Array.from(base)
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 0x20 && code !== 0x7f
    })
    .join('')
  const cleaned = withoutControls
    .replace(/["<>|:*?]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.slice(0, 200)
}

export function extractFileExt(fileName: string): string | null {
  const lastDot = fileName.lastIndexOf('.')
  if (lastDot <= 0 || lastDot === fileName.length - 1) return null
  return fileName.slice(lastDot + 1).toLowerCase()
}

export function buildContentDisposition(fileName: string): string {
  const safeName = sanitizeFileName(fileName) || 'download.bin'
  const asciiFallback = safeName
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\]/g, '_')
    .trim()
  const encoded = encodeURIComponent(safeName).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `attachment; filename="${asciiFallback || 'download.bin'}"; filename*=UTF-8''${encoded}`
}

export function buildPrintCoverUrl(coverId: string): string {
  return `/api/prints/covers/${coverId}`
}

export function buildPrintFileDownloadUrl(fileId: string): string {
  return `/api/prints/files/${fileId}/download`
}
