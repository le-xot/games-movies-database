import type { WordleLeaderboardResult } from '@backend/modules/wordle/wordle.stats'

export const WORDLE_LEADERBOARD_TTL_MS = 60_000

export class WordleLeaderboardCache {
  private value: WordleLeaderboardResult | null = null
  private dateKey: string | null = null
  private expiresAt = 0
  private inflight: Promise<WordleLeaderboardResult> | null = null
  private inflightDateKey: string | null = null
  private generation = 0

  constructor(private readonly ttlMs: number = WORDLE_LEADERBOARD_TTL_MS) {}

  get(
    nowMs: number,
    dateKey: string,
    loader: () => Promise<WordleLeaderboardResult>,
  ): Promise<WordleLeaderboardResult> {
    if (this.value && this.dateKey === dateKey && nowMs < this.expiresAt) {
      return Promise.resolve(this.value)
    }
    if (this.inflight && this.inflightDateKey === dateKey) {
      return this.inflight
    }

    this.generation += 1
    const generation = this.generation
    this.inflightDateKey = dateKey
    const pending = loader()
      .then((value) => {
        if (generation === this.generation) {
          this.value = value
          this.dateKey = dateKey
          this.expiresAt = nowMs + this.ttlMs
        }
        return value
      })
      .finally(() => {
        if (this.inflight === pending) {
          this.inflight = null
          this.inflightDateKey = null
        }
      })

    this.inflight = pending
    return pending
  }

  invalidate(): void {
    this.value = null
    this.dateKey = null
    this.expiresAt = 0
    this.generation += 1
    this.inflight = null
    this.inflightDateKey = null
  }
}
