/**
 * Заголовки безопасности для API-ответов бэкенда (`server/http.ts`).
 *
 * Бэкенд отдаёт только `/api` и `/ws` (HTML и `/tg/` Mini App обслуживает
 * отдельный контейнер фронтенда), поэтому CSP максимально жёсткий.
 */
export function buildSecurityHeaders(isProduction: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  }

  if (isProduction) {
    headers['Content-Security-Policy'] = "default-src 'none'; frame-ancestors 'none'"
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
  }

  return headers
}
