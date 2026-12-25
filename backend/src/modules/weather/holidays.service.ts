import { fetchText, HttpRequestError, Singleflight } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import { redisSend } from '@backend/utils/redis'
import type { RedisClient } from 'bun'

const HOLIDAYS_CACHE_PREFIX = 'weather:holidays'
const HOLIDAYS_TTL_SECONDS = 86_400
const EMPTY_TTL_SECONDS = 3_600
const REQUEST_TIMEOUT_MS = 10_000
const MAX_HOLIDAYS = 25
const USER_AGENT = 'gmdb-weather-bot/1.0'

const ENGLISH_MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
] as const

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&amp;/gi, '&')
}

function cleanHolidayName(raw: string): string {
  return decodeEntities(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+\d+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function dedupeHolidays(items: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of items) {
    if (item.length < 3 || item.length > 140) continue
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
    if (result.length >= MAX_HOLIDAYS) break
  }
  return result
}

export function parseMyCalendHtml(html: string): string[] {
  const listMatch = /<ul class="holidays-items"[^>]*>([\s\S]*?)<\/ul>/.exec(html)
  if (!listMatch) return []
  const items: string[] = []
  for (const match of listMatch[1]?.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g) ?? []) {
    const cleaned = cleanHolidayName(match[1] ?? '')
    if (cleaned) items.push(cleaned)
  }
  return dedupeHolidays(items)
}

export function parseCalendRuHtml(html: string): string[] {
  const items: string[] = []
  for (const match of html.matchAll(/<span class="title"[^>]*>\s*<a[^>]*>([^<]+)<\/a>/g)) {
    const cleaned = cleanHolidayName(match[1] ?? '')
    if (cleaned) items.push(cleaned)
  }
  return dedupeHolidays(items)
}

function parseDateParts(localDate: string): { year: string; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate)
  if (!match) return null
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { year: match[1] ?? '', month, day }
}

/**
 * Праздники дня для промпта погодного бота.
 *
 * Основной источник — `my-calend.ru` (там есть и обычные, и забавные/необычные
 * даты вроде «День пряника» и «День ниндзя»). Фолбэк — `calend.ru`.
 * Результат кэшируется в Redis на сутки (1 запрос в день на весь сервер).
 */
export class HolidaysService {
  private readonly logger = new Logger(HolidaysService.name)
  private readonly fetchImpl: typeof fetch | undefined
  private readonly fetchFlight = new Singleflight<string, string[]>()

  constructor(
    private readonly redis: RedisClient,
    options?: { fetch?: typeof fetch },
  ) {
    this.fetchImpl = options?.fetch
  }

  async getHolidays(localDate: string): Promise<string[]> {
    const parts = parseDateParts(localDate)
    if (!parts) return []

    const cached = await this.readCache(localDate)
    if (cached !== null) return cached

    return await this.fetchFlight.run(localDate, async () => {
      const rechecked = await this.readCache(localDate)
      if (rechecked !== null) return rechecked

      let holidays = await this.fetchMyCalend(parts.day, parts.month)
      if (holidays.length === 0) {
        holidays = await this.fetchCalendRu(localDate)
      }

      await this.writeCache(localDate, holidays)
      return holidays
    })
  }

  private async fetchMyCalend(day: number, month: number): Promise<string[]> {
    const monthSlug = ENGLISH_MONTHS[month - 1]
    if (!monthSlug) return []

    const url = `https://my-calend.ru/holidays/${day}-${monthSlug}`
    try {
      const html = await fetchText(url, {
        headers: { 'User-Agent': USER_AGENT },
        timeoutMs: REQUEST_TIMEOUT_MS,
        fetchImpl: this.fetchImpl,
      })
      return parseMyCalendHtml(html)
    } catch (error) {
      if (error instanceof HttpRequestError && error.status !== null) {
        this.logger.warn(`my-calend.ru returned ${error.status} for ${day}-${monthSlug}`)
      } else {
        this.logger.warn(`my-calend.ru request failed: ${String(error)}`)
      }
      return []
    }
  }

  private async fetchCalendRu(localDate: string): Promise<string[]> {
    const url = `https://www.calend.ru/day/${localDate}/`
    try {
      const html = await fetchText(url, {
        headers: { 'User-Agent': USER_AGENT },
        timeoutMs: REQUEST_TIMEOUT_MS,
        fetchImpl: this.fetchImpl,
      })
      return parseCalendRuHtml(html)
    } catch (error) {
      if (error instanceof HttpRequestError && error.status !== null) {
        this.logger.warn(`calend.ru returned ${error.status} for ${localDate}`)
      } else {
        this.logger.warn(`calend.ru request failed: ${String(error)}`)
      }
      return []
    }
  }

  private cacheKey(localDate: string): string {
    return `${HOLIDAYS_CACHE_PREFIX}:${localDate}`
  }

  private async readCache(localDate: string): Promise<string[] | null> {
    try {
      const raw = await redisSend(this.redis, 'GET', [this.cacheKey(localDate)])
      if (typeof raw !== 'string') return null
      const parsed: unknown = JSON.parse(raw)
      return Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')
        ? parsed
        : null
    } catch (error) {
      this.logger.warn(`Redis unavailable while reading holidays: ${String(error)}`)
      return null
    }
  }

  private async writeCache(localDate: string, holidays: string[]): Promise<void> {
    try {
      const ttl = holidays.length > 0 ? HOLIDAYS_TTL_SECONDS : EMPTY_TTL_SECONDS
      await redisSend(this.redis, 'SET', [
        this.cacheKey(localDate),
        JSON.stringify(holidays),
        'EX',
        String(ttl),
      ])
    } catch (error) {
      this.logger.warn(`Redis unavailable while caching holidays: ${String(error)}`)
    }
  }
}
