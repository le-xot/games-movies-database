export type SupportedEncoding = 'br' | 'gzip'

/** Расширения статики, которые выгодно сжимать заранее (HTML-шелл мутируется на лету). */
export const COMPRESSIBLE_EXTENSIONS = new Set(['js', 'css', 'svg', 'json', 'txt', 'xml'])

export function isCompressiblePath(filePath: string): boolean {
  const dot = filePath.lastIndexOf('.')
  if (dot < 0) return false
  return COMPRESSIBLE_EXTENSIONS.has(filePath.slice(dot + 1).toLowerCase())
}

const QVALUE_RE = /^(?:0(?:\.\d{1,3})?|1(?:\.0{1,3})?)$/

/**
 * Возвращает поддерживаемые клиентом кодировки (`br`, `gzip`) в порядке убывания `q`.
 * При равном `q` предпочитает `br`. Кодировки с `q=0` исключаются по RFC 9110.
 */
export function parseAcceptedEncodings(header: string | null): SupportedEncoding[] {
  if (!header) return []

  const explicit = new Map<SupportedEncoding, number>()
  let wildcardQ: number | undefined

  for (const rawPart of header.split(',')) {
    const part = rawPart.trim()
    if (!part) continue

    const [rawToken, ...params] = part.split(';')
    const token = rawToken?.trim().toLowerCase()
    if (token !== 'br' && token !== 'gzip' && token !== '*') continue

    let q = 1
    let valid = true
    for (const param of params) {
      const [rawKey, rawValue, ...extra] = param.split('=')
      if (extra.length > 0 || rawKey === undefined || rawValue === undefined) {
        valid = false
        break
      }
      const key = rawKey.trim().toLowerCase()
      const value = rawValue.trim()
      if (key !== 'q') continue
      if (!QVALUE_RE.test(value)) {
        valid = false
        break
      }
      q = Number(value)
    }

    if (!valid) continue
    if (token === '*') {
      wildcardQ = wildcardQ === undefined ? q : Math.max(wildcardQ, q)
      continue
    }

    const prev = explicit.get(token)
    if (prev === undefined || q > prev) {
      explicit.set(token, q)
    }
  }

  const resolved = (enc: SupportedEncoding): number => {
    const own = explicit.get(enc)
    if (own !== undefined) return own
    return wildcardQ ?? 0
  }

  const order: SupportedEncoding[] = ['br', 'gzip']
  return order.filter((enc) => resolved(enc) > 0).sort((a, b) => resolved(b) - resolved(a))
}
