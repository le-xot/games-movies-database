import { Logger } from '@backend/utils/logger'

const MINUTE_MS = 60_000

export interface ScheduledJob {
  /** Уникальное имя задачи — используется в логах. */
  name: string
  /** Период запуска в минутах (целое >= 1). */
  everyMinutes: number
  /**
   * Однократный запуск при старте шедулера (прогрев кэша, catch-up после рестарта).
   * `true` вызывает `run(now)`, функция — свой стартовый хук.
   */
  onStart?: boolean | ((now: Date) => Promise<void> | void)
  /** Запускается на границе каждой подходящей минуты (`minute % everyMinutes === 0`). */
  run: (now: Date) => Promise<void> | void
}

interface JobEntry {
  job: ScheduledJob
  inFlight: boolean
}

function minuteIndex(timestampMs: number): number {
  return Math.floor(timestampMs / MINUTE_MS)
}

/**
 * Единый ежеминутный планировщик фоновых задач бэкенда.
 *
 * Держит один `setTimeout`, выровненный на границу минуты (`:00`), изолирует
 * ошибки по задачам и не допускает параллельного наложения одной и той же задачи.
 * Жизненным циклом управляет `Lifecycle` через `onModuleInit` / `onModuleDestroy`.
 */
export class Scheduler {
  private readonly logger = new Logger(Scheduler.name)
  private readonly entries: JobEntry[] = []
  private readonly names = new Set<string>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private started = false
  private lastTickMinute = 0

  constructor(private readonly now: () => Date = () => new Date()) {}

  register(job: ScheduledJob): this {
    if (!Number.isInteger(job.everyMinutes) || job.everyMinutes < 1) {
      throw new Error(`everyMinutes для задачи «${job.name}» должно быть целым >= 1`)
    }
    if (this.names.has(job.name)) {
      throw new Error(`Задача «${job.name}» уже зарегистрирована`)
    }
    this.names.add(job.name)
    this.entries.push({ job, inFlight: false })
    return this
  }

  onModuleInit(): void {
    if (this.started) return
    this.started = true

    const current = this.now()
    this.lastTickMinute = minuteIndex(current.getTime())

    for (const entry of this.entries) {
      if (!entry.job.onStart) continue
      const fn = entry.job.onStart === true ? entry.job.run : entry.job.onStart
      void this.execute(entry, fn, current)
    }

    this.scheduleNextTick(current)
  }

  onModuleDestroy(): void {
    this.started = false
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  async tick(at: Date = this.now()): Promise<void> {
    const minute = minuteIndex(at.getTime())
    const due = this.entries.filter((entry) => minute % entry.job.everyMinutes === 0)
    await Promise.allSettled(due.map((entry) => this.execute(entry, entry.job.run, at)))
  }

  private scheduleNextTick(from: Date): void {
    if (!this.started) return
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }

    const nextMinute = this.lastTickMinute + 1
    const delay = Math.max(0, nextMinute * MINUTE_MS - from.getTime())
    this.timer = setTimeout(() => {
      void this.handleTimer(nextMinute)
    }, delay)
  }

  private async handleTimer(expectedMinute: number): Promise<void> {
    this.timer = null
    if (!this.started) return

    const actualMinute = minuteIndex(this.now().getTime())
    const tickMinute = Math.max(expectedMinute, actualMinute)
    this.lastTickMinute = tickMinute

    try {
      await this.tick(new Date(tickMinute * MINUTE_MS))
    } finally {
      if (this.started) this.scheduleNextTick(this.now())
    }
  }

  private async execute(
    entry: JobEntry,
    fn: (now: Date) => Promise<void> | void,
    at: Date,
  ): Promise<void> {
    if (entry.inFlight) {
      this.logger.debug(`Задача «${entry.job.name}» ещё выполняется — пропуск тика`)
      return
    }

    entry.inFlight = true
    try {
      await fn(at)
    } catch (error) {
      this.logger.error(`Задача «${entry.job.name}» завершилась с ошибкой:`, error)
    } finally {
      entry.inFlight = false
    }
  }
}
