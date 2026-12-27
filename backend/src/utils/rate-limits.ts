export const RATE_LIMIT_TTL = 60_000

export const RATE_LIMITS = {
  public: { ttl: RATE_LIMIT_TTL, limit: 1000 },
  auth: { ttl: RATE_LIMIT_TTL, limit: 5 },
  write: { ttl: RATE_LIMIT_TTL, limit: 20 },
  like: { ttl: RATE_LIMIT_TTL, limit: 60 },
  // Бар сохраняется сам после паузы, поэтому серия галочек не должна упираться
  // в лимит ручных записей: кликов в минуту бывает заметно больше двадцати.
  cocktailBar: { ttl: RATE_LIMIT_TTL, limit: 120 },
  suggestion: { ttl: RATE_LIMIT_TTL, limit: 20 },
  img: { ttl: RATE_LIMIT_TTL, limit: 3000 },
  twir: { ttl: RATE_LIMIT_TTL, limit: 120 },
  wordlePractice: { ttl: RATE_LIMIT_TTL, limit: 120 },
  // Вход из Mini App: Telegram открывает окно заново при каждом заходе, и пара
  // ретраев на плохой сети не должна упираться в общий лимит логина 5/мин.
  telegramWebApp: { ttl: RATE_LIMIT_TTL, limit: 20 },
  // Тестовая отправка погодной сводки дёргает LLM, поэтому ограничиваем строже write.
  weatherTest: { ttl: RATE_LIMIT_TTL, limit: 5 },
  // Скачивание бинарных билд-файлов 3D-мастерской (до 50 МБ): строже public, чтобы беречь трафик.
  printDownload: { ttl: RATE_LIMIT_TTL, limit: 60 },
} as const

export type RateLimitConfig = { ttl: number; limit: number }
