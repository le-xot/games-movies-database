import { randomInt } from 'node:crypto'
import { Logger } from '@backend/utils/logger'
import type { WordleDictionaryRepository } from '@backend/modules/wordle/repositories/drizzle-wordle-dictionary.repository'

export const WORD_PATTERN = /^[а-я]{5}$/

export function normalizeWord(word: string): string {
  return word.trim().toLowerCase().replace(/ё/g, 'е')
}

/**
 * Словарь и расписание слов дня Вордли поверх PostgreSQL с горячим кэшем в памяти.
 *
 * Проверка догадки и выдача кэшированного слова дня работают за O(1) без обращений
 * к БД. На новую дату случайное неиспользованное слово атомарно закрепляется в
 * `wordle_daily_words` (`ON CONFLICT DO NOTHING`) и кэшируется.
 */
export class WordleDictionary {
  private readonly logger = new Logger(WordleDictionary.name)
  private words = new Set<string>()
  private answers: string[] = []
  private dailyCache = new Map<string, string>()
  private usageCounts = new Map<string, number>()
  private loaded = false
  private loadPromise: Promise<void> | null = null
  private readonly inFlightDaily = new Map<string, Promise<string>>()

  constructor(private readonly repository: WordleDictionaryRepository) {}

  async onModuleInit(): Promise<void> {
    await this.reload()
  }

  /** Перечитывает словарь и историю дневных слов из БД. */
  async reload(): Promise<void> {
    const [enabledWords, dailyWords] = await Promise.all([
      this.repository.findEnabledWords(),
      this.repository.findAllDailyWords(),
    ])

    const nextWords = new Set<string>()
    const nextAnswers: string[] = []

    for (const entry of enabledWords) {
      const normalized = normalizeWord(entry.word)
      if (!WORD_PATTERN.test(normalized)) continue
      nextWords.add(normalized)
      if (entry.isAnswer) nextAnswers.push(normalized)
    }

    const nextDaily = new Map<string, string>()
    const nextUsage = new Map<string, number>()

    for (const entry of dailyWords) {
      const normalized = normalizeWord(entry.word)
      nextDaily.set(entry.date, normalized)
      nextUsage.set(normalized, (nextUsage.get(normalized) ?? 0) + 1)
    }

    this.words = nextWords
    this.answers = nextAnswers
    this.dailyCache = nextDaily
    this.usageCounts = nextUsage
    this.loaded = nextWords.size > 0 && nextAnswers.length > 0

    if (this.loaded) {
      this.logger.log(
        `Словарь загружен из БД: ${nextWords.size} слов, ${nextAnswers.length} ответов, ${nextDaily.size} дневных записей`,
      )
    } else {
      this.logger.warn('Словарь Вордли в БД пуст — повторная загрузка произойдёт при обращении')
    }
  }

  async isValidWord(word: string): Promise<boolean> {
    await this.ensureLoaded()
    return this.words.has(word)
  }

  async getAnswerForDate(dateKey: string): Promise<string> {
    await this.ensureLoaded()

    const cached = this.dailyCache.get(dateKey)
    if (cached) return cached

    const inFlight = this.inFlightDaily.get(dateKey)
    if (inFlight) return await inFlight

    const promise = this.resolveAnswerForDate(dateKey).finally(() => {
      this.inFlightDaily.delete(dateKey)
    })
    this.inFlightDaily.set(dateKey, promise)
    return await promise
  }

  /** Слова дня на `fromDate` и любые заранее запланированные будущие даты (защита от спойлеров). */
  async getScheduledAnswersFrom(fromDate: string): Promise<string[]> {
    const todayAnswer = await this.getAnswerForDate(fromDate)
    const scheduled = new Set<string>([todayAnswer])

    for (const [date, word] of this.dailyCache) {
      if (date >= fromDate) scheduled.add(word)
    }

    return [...scheduled]
  }

  /** Случайное слово из пула ответов для практики; исключения не влияют на дневной цикл. */
  async getRandomAnswer(exclude: readonly string[] = []): Promise<string> {
    await this.ensureLoaded()

    if (this.answers.length === 0) throw new Error('Wordle answers list is empty')

    const excluded = new Set(exclude)
    const pool = this.answers.filter((word) => !excluded.has(word))
    const source = pool.length > 0 ? pool : this.answers
    const answer = source[randomInt(source.length)]
    if (!answer) throw new Error('Wordle answers list is empty')
    return answer
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return

    if (!this.loadPromise) {
      this.loadPromise = this.reload().finally(() => {
        this.loadPromise = null
      })
    }

    await this.loadPromise
  }

  private async resolveAnswerForDate(dateKey: string): Promise<string> {
    const existing = await this.repository.findDailyWord(dateKey)
    if (existing) {
      const normalized = normalizeWord(existing)
      this.recordDailyWord(dateKey, normalized)
      return normalized
    }

    const candidate = this.pickLeastUsedAnswer()
    const winner = normalizeWord(await this.repository.claimDailyWord(dateKey, candidate))
    this.recordDailyWord(dateKey, winner)
    return winner
  }

  private pickLeastUsedAnswer(): string {
    if (this.answers.length === 0) throw new Error('Wordle answers list is empty')

    let minUsage = Number.POSITIVE_INFINITY
    for (const word of this.answers) {
      const count = this.usageCounts.get(word) ?? 0
      if (count < minUsage) minUsage = count
    }

    const pool = this.answers.filter((word) => (this.usageCounts.get(word) ?? 0) === minUsage)
    const picked = pool[randomInt(pool.length)]
    if (!picked) throw new Error('Wordle answers list is empty')
    return picked
  }

  private recordDailyWord(dateKey: string, word: string): void {
    const previous = this.dailyCache.get(dateKey)
    if (previous === word) return

    if (previous) {
      const prevCount = this.usageCounts.get(previous) ?? 0
      if (prevCount > 1) this.usageCounts.set(previous, prevCount - 1)
      else this.usageCounts.delete(previous)
    }

    this.dailyCache.set(dateKey, word)
    this.usageCounts.set(word, (this.usageCounts.get(word) ?? 0) + 1)
  }
}
