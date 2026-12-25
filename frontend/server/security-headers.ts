const INLINE_BOOT_SCRIPT_HASH = "'sha256-c8/V6H++htkBP1tF555e2SZuuWOFym08oQrK/qqRZHQ='"

/**
 * Собирает CSP для страниц фронтенда.
 *
 * `telegramMiniApp` — для страницы Mini App: её Telegram Web открывает во
 * фрейме, поэтому `frame-ancestors` должен пускать Telegram, а SDK грузится с
 * `telegram.org`. Для остального сайта рамка запрещена совсем.
 */
function buildCsp(telegramMiniApp: boolean): string {
  const scriptSrc = [
    "'self'",
    INLINE_BOOT_SCRIPT_HASH,
    ...(telegramMiniApp ? ['https://telegram.org/js/telegram-web-app.js'] : []),
  ].join(' ')

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    'frame-src https://artifacts.le-xot.dev',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    telegramMiniApp
      ? 'frame-ancestors https://web.telegram.org https://*.telegram.org'
      : "frame-ancestors 'none'",
  ].join('; ')
}

export interface SecurityHeaderOptions {
  /**
   * Страница Telegram Mini App.
   *
   * Telegram Web встраивает её в `<iframe>`, поэтому запрет на фреймы снимается
   * выборочно: `X-Frame-Options` не ставим, а `frame-ancestors` перечисляет
   * только Telegram. Остальной сайт остаётся с `DENY`.
   */
  telegramMiniApp?: boolean
}

/**
 * Заголовки безопасности для сервера статики.
 * CSP отдаётся только в проде — на dev-сервере Vite его ломает HMR.
 */
export function buildSecurityHeaders(
  isProduction: boolean,
  options: SecurityHeaderOptions = {},
): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  }

  // Заголовок ставится точечно: у Mini App на его месте — разрешение для Telegram.
  if (!options.telegramMiniApp) headers['X-Frame-Options'] = 'DENY'

  if (isProduction) {
    headers['Content-Security-Policy'] = buildCsp(options.telegramMiniApp === true)
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
  }

  return headers
}
