import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { BadRequestError } from '@backend/utils/errors'

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const IMAGE_FETCH_TIMEOUT_MS = 10_000
export const MAX_REDIRECTS = 5

export type LookupHost = (hostname: string) => Promise<{ address: string; family: number }[]>

const defaultLookup: LookupHost = async (hostname) =>
  await lookup(hostname, { all: true, order: 'verbatim' })

const BLOCKED_IPV4_RANGES: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]

function ipv4ToInt(address: string): number {
  return address.split('.').reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
}

function isBlockedIpv4(address: string): boolean {
  const value = ipv4ToInt(address)
  return BLOCKED_IPV4_RANGES.some(([network, prefix]) => {
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
    return (value & mask) === (ipv4ToInt(network) & mask)
  })
}

function intToIpv4(value: number): string {
  return `${(value >>> 24) & 0xff}.${(value >>> 16) & 0xff}.${(value >>> 8) & 0xff}.${value & 0xff}`
}

function parseIpv6(raw: string): bigint | null {
  // Strip optional zone ID (e.g. fe80::1%eth0)
  const address = raw.split('%')[0] ?? raw
  const doubleColonParts = address.split('::')
  if (doubleColonParts.length > 2) return null

  const parseSide = (side: string): number[] | null => {
    if (!side) return []
    const tokens = side.split(':')
    const hextets: number[] = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (!token) return null
      if (token.includes('.')) {
        if (i !== tokens.length - 1 || isIP(token) !== 4) return null
        const v4 = ipv4ToInt(token)
        hextets.push((v4 >>> 16) & 0xffff, v4 & 0xffff)
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(token)) return null
        hextets.push(parseInt(token, 16))
      }
    }
    return hextets
  }

  const head = parseSide(doubleColonParts[0] ?? '')
  const tail = doubleColonParts.length === 2 ? parseSide(doubleColonParts[1] ?? '') : []
  if (!head || !tail) return null

  const missing = 8 - (head.length + tail.length)
  if (doubleColonParts.length === 1 && missing !== 0) return null
  if (doubleColonParts.length === 2 && missing < 1) return null

  const groups = [...head, ...Array<number>(missing).fill(0), ...tail]
  if (groups.length !== 8) return null

  let result = 0n
  for (const group of groups) {
    result = (result << 16n) | BigInt(group)
  }
  return result
}

function inIpv6Cidr(value: bigint, networkHex: bigint, prefixBits: number): boolean {
  const shift = BigInt(128 - prefixBits)
  return value >> shift === networkHex >> shift
}

const BLOCKED_IPV6_CIDRS: Array<[bigint, number]> = [
  // Unspecified ::/128 and Loopback ::1/128
  [0n, 128],
  [1n, 128],
  // Discard-only 100::/64
  [0x0100_0000_0000_0000_0000_0000_0000_0000n, 64],
  // Teredo 2001::/32
  [0x2001_0000_0000_0000_0000_0000_0000_0000n, 32],
  // Documentation 2001:db8::/32
  [0x2001_0db8_0000_0000_0000_0000_0000_0000n, 32],
  // 6to4 2002::/16
  [0x2002_0000_0000_0000_0000_0000_0000_0000n, 16],
  // NAT64 local-use 64:ff9b:1::/48
  [0x0064_ff9b_0001_0000_0000_0000_0000_0000n, 48],
  // NAT64 well-known 64:ff9b::/96
  [0x0064_ff9b_0000_0000_0000_0000_0000_0000n, 96],
  // Unique Local fc00::/7
  [0xfc00_0000_0000_0000_0000_0000_0000_0000n, 7],
  // Link-Local fe80::/10
  [0xfe80_0000_0000_0000_0000_0000_0000_0000n, 10],
  // Deprecated Site-Local fec0::/10
  [0xfec0_0000_0000_0000_0000_0000_0000_0000n, 10],
  // Multicast ff00::/8
  [0xff00_0000_0000_0000_0000_0000_0000_0000n, 8],
]

/**
 * Доверенные CDN-домены постеров и аватаров (точное совпадение или поддомен).
 * Произвольные сторонние хосты не проксируются, если URL не сохранён в БД.
 */
const ALLOWED_IMAGE_HOST_SUFFIXES = [
  'kinopoiskapiunofficial.tech',
  'st.kp.yandex.net',
  'avatars.mds.yandex.net',
  'imagetmdb.com',
  'image.openmoviedb.com',
  'kinopoisk.ru',
  'shikimori.one',
  'shikimori.me',
  'shikimori.io',
  'images.igdb.com',
  'jtvnw.net',
  'steamstatic.com',
  'media.steampowered.com',
  'steamcdn-a.akamaihd.net',
  'kick.com',
  'avatars.githubusercontent.com',
  't.me',
  'telesco.pe',
  'telegram.org',
  'image.tmdb.org',
  'm.media-amazon.com',
  'ia.media-imdb.com',
] as const

export function isAllowedImageHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/\.+$/, '')
  if (!normalized) return false
  return ALLOWED_IMAGE_HOST_SUFFIXES.some(
    (suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`),
  )
}

const IPV4_EMBEDDED_PREFIXES: Array<[bigint, number]> = [
  // IPv4-compatible ::/96 (deprecated, e.g. ::127.0.0.1 / ::7f00:1)
  [0x0000_0000_0000_0000_0000_0000_0000_0000n, 96],
  // IPv4-mapped ::ffff:0:0/96
  [0x0000_0000_0000_0000_0000_ffff_0000_0000n, 96],
  // IPv4-translated ::ffff:0:0:0/96
  [0x0000_0000_0000_0000_ffff_0000_0000_0000n, 96],
]

function isBlockedIpv6(address: string): boolean {
  const value = parseIpv6(address)
  if (value === null) return true

  if (BLOCKED_IPV6_CIDRS.some(([network, prefix]) => inIpv6Cidr(value, network, prefix))) {
    return true
  }

  for (const [network, prefix] of IPV4_EMBEDDED_PREFIXES) {
    if (inIpv6Cidr(value, network, prefix)) {
      const embeddedIpv4 = intToIpv4(Number(value & 0xffff_ffffn))
      return isBlockedIpv4(embeddedIpv4)
    }
  }

  return false
}

export function isBlockedAddress(address: string): boolean {
  const version = isIP(address)
  if (version === 4) return isBlockedIpv4(address)
  if (version === 6) return isBlockedIpv6(address.toLowerCase())
  return true
}

function parseHttpUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new BadRequestError('Invalid image URL')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BadRequestError('Only http(s) image URLs are allowed')
  }
  if (url.username || url.password) {
    throw new BadRequestError('Image URL must not contain credentials')
  }

  return url
}

export async function assertPublicHttpUrl(
  raw: string,
  lookupHost: LookupHost = defaultLookup,
): Promise<URL> {
  const url = parseHttpUrl(raw)
  const hostname = url.hostname.replace(/^\[|\]$/g, '')

  if (isIP(hostname)) {
    if (isBlockedAddress(hostname)) {
      throw new BadRequestError('Image URL points to a private address')
    }
    return url
  }

  let addresses: { address: string }[]
  try {
    addresses = await lookupHost(hostname)
  } catch {
    throw new BadRequestError('Failed to resolve image host')
  }

  if (addresses.length === 0 || addresses.some((entry) => isBlockedAddress(entry.address))) {
    throw new BadRequestError('Image URL points to a private address')
  }

  return url
}

export async function fetchPublicImage(
  raw: string,
  init: RequestInit = {},
  lookupHost: LookupHost = defaultLookup,
): Promise<Response> {
  let url = await assertPublicHttpUrl(raw, lookupHost)

  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
    const response = await fetch(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
    })

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) throw new BadRequestError('Image redirect without location')
      url = await assertPublicHttpUrl(new URL(location, url).toString(), lookupHost)
      continue
    }

    return response
  }

  throw new BadRequestError('Too many image redirects')
}
