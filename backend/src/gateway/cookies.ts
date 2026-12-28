export interface CookieOptions {
  httpOnly?: boolean
  sameSite?: 'lax' | 'strict' | 'none'
  secure?: boolean
  partitioned?: boolean
  path?: string
  maxAge?: number
}

export const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60
export const CROSS_SITE_TOKEN_TTL_SECONDS = 24 * 60 * 60
export const ACCOUNT_MERGE_COOKIE = 'account_merge_token'
export const ACCOUNT_MERGE_COOKIE_TTL_SECONDS = 600

function attributeName(value: string): string {
  return value
    .toLowerCase()
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('-')
}

/**
 * Собирает `Set-Cookie` вручную: Elysia не несёт cookie-парсер, а тащить
 * Express-мидлварь ради двух флагов — лишнее.
 */
export function serializeCookie(name: string, value: string, options: CookieOptions = {}): string {
  const parts = [`${name}=${encodeURIComponent(value)}`]

  if (options.path) parts.push(`Path=${options.path}`)
  if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`)
  if (options.httpOnly) parts.push('HttpOnly')
  if (options.secure) parts.push('Secure')
  if (options.sameSite) parts.push(`SameSite=${attributeName(options.sameSite)}`)
  if (options.partitioned) parts.push('Partitioned')

  return parts.join('; ')
}

/** Удаление cookie: пустое значение и нулевой срок жизни. */
export function clearCookie(name: string, options: Omit<CookieOptions, 'maxAge'> = {}): string {
  return serializeCookie(name, '', {
    path: '/',
    ...options,
    maxAge: 0,
  })
}

/**
 * Cookie сессии. `crossSite` нужен входу из Telegram Mini App: фрейм с чужого
 * домена требует `SameSite=None; Secure; Partitioned`.
 */
export function serializeTokenCookie(
  token: string,
  options: { production: boolean; crossSite?: boolean },
): string {
  if (options.crossSite) {
    return serializeCookie('token', token, {
      httpOnly: true,
      sameSite: 'none',
      secure: true,
      partitioned: true,
      path: '/',
      maxAge: CROSS_SITE_TOKEN_TTL_SECONDS,
    })
  }

  return serializeCookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.production,
    path: '/',
    maxAge: TOKEN_TTL_SECONDS,
  })
}

/** Гасит обычную и кросс-сайтовую `Partitioned` cookie сессии (включая dev HTTPS-туннель Mini App). */
export function clearTokenCookies(production: boolean): string[] {
  return [
    clearCookie('token', { httpOnly: true, secure: production, sameSite: 'lax' }),
    clearCookie('token', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
    }),
  ]
}

export function serializeAccountMergeCookie(token: string, production: boolean): string {
  return serializeCookie(ACCOUNT_MERGE_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: production,
    path: '/',
    maxAge: ACCOUNT_MERGE_COOKIE_TTL_SECONDS,
  })
}

export function clearAccountMergeCookie(production: boolean): string {
  return clearCookie(ACCOUNT_MERGE_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: production,
  })
}
