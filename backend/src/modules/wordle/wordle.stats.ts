import { WordleGameStatus } from '@backend/enums'
import { daysBetween, shiftDateKey } from '@backend/modules/wordle/wordle.date'
import { WordleHistoryStatus } from '@gmdb/contract'
import type { WordleLetterState } from '@backend/modules/wordle/wordle.scoring'

export const MAX_ATTEMPTS = 6
export const WORD_LENGTH = 5
export const WORDLE_HISTORY_DAYS = 14

export { WordleHistoryStatus }

export interface WordleHistoryDay {
  date: string
  status: WordleHistoryStatus
  attempts: number | null
}

export interface WordleFinishedGame {
  date: string
  status: WordleGameStatus
  attempts: number
}

export interface WordleStats {
  played: number
  wins: number
  winRate: number
  avgAttempts: number
  currentStreak: number
  maxStreak: number
  distribution: number[]
}

export interface WordleLeaderboardRow {
  userId: string
  login: string
  profileImageUrl: string
  color: string
  avatarFrameId: string | null
  date: string
  status: WordleGameStatus
  attempts: number
}

export interface WordleLeaderboardEntry {
  userId: string
  login: string
  profileImageUrl: string
  color: string
  avatarFrameId: string | null
  played: number
  wins: number
  winRate: number
  currentStreak: number
  maxStreak: number
  avgAttempts: number
}

export interface WordleLeaderboardResult {
  entries: WordleLeaderboardEntry[]
  totalPlayers: number
  totalGames: number
  /** 1-based место каждого игрока (userId → rank) по всем игрокам, не только по топ-лимиту. */
  ranks: Record<string, number>
}

export interface WordleDailyGuess {
  states: WordleLetterState[]
}

export interface WordleDailyLeaderboardRow {
  userId: string
  login: string
  profileImageUrl: string
  color: string
  avatarFrameId: string | null
  status: WordleGameStatus
  attempts: number
  guesses: WordleDailyGuess[]
}

export interface WordleDailyLeaderboardResult {
  entries: WordleDailyLeaderboardRow[]
  total: number
}

function computeMaxStreak(games: WordleFinishedGame[]): number {
  let max = 0
  let run = 0
  let previousWin: WordleFinishedGame | null = null

  for (const game of games) {
    if (game.status !== WordleGameStatus.WON) {
      run = 0
      previousWin = null
      continue
    }

    run = previousWin && daysBetween(previousWin.date, game.date) === 1 ? run + 1 : 1
    previousWin = game
    max = Math.max(max, run)
  }

  return max
}

function computeCurrentStreak(games: WordleFinishedGame[], today: string): number {
  const last = games[games.length - 1]
  if (!last || last.status !== WordleGameStatus.WON) return 0
  if (daysBetween(last.date, today) > 1) return 0

  let run = 0
  let next: WordleFinishedGame | null = null

  for (let i = games.length - 1; i >= 0; i--) {
    const game = games[i]
    if (!game) break
    if (game.status !== WordleGameStatus.WON) break
    if (next && daysBetween(game.date, next.date) !== 1) break
    run += 1
    next = game
  }

  return run
}

export function computeWordleStats(games: WordleFinishedGame[], today: string): WordleStats {
  const sorted = [...games].sort((a, b) => a.date.localeCompare(b.date))
  const distribution = new Array<number>(MAX_ATTEMPTS).fill(0)
  let wins = 0
  let totalWinAttempts = 0

  for (const game of sorted) {
    if (game.status !== WordleGameStatus.WON) continue
    wins += 1
    totalWinAttempts += game.attempts
    const index = game.attempts - 1
    if (index >= 0 && index < MAX_ATTEMPTS) distribution[index] = (distribution[index] ?? 0) + 1
  }

  return {
    played: sorted.length,
    wins,
    winRate: sorted.length === 0 ? 0 : Math.round((wins / sorted.length) * 100),
    avgAttempts: wins === 0 ? 0 : Math.round((totalWinAttempts / wins) * 10) / 10,
    currentStreak: computeCurrentStreak(sorted, today),
    maxStreak: computeMaxStreak(sorted),
    distribution,
  }
}

export function buildLeaderboard(
  rows: WordleLeaderboardRow[],
  today: string,
  limit = 50,
): WordleLeaderboardResult {
  const byUser = new Map<string, { profile: WordleLeaderboardRow; games: WordleFinishedGame[] }>()

  for (const row of rows) {
    const game: WordleFinishedGame = { date: row.date, status: row.status, attempts: row.attempts }
    const entry = byUser.get(row.userId)
    if (entry) {
      entry.games.push(game)
    } else {
      byUser.set(row.userId, { profile: row, games: [game] })
    }
  }

  const entries: WordleLeaderboardEntry[] = []

  for (const [userId, { profile, games }] of byUser) {
    const stats = computeWordleStats(games, today)

    entries.push({
      userId,
      login: profile.login,
      profileImageUrl: profile.profileImageUrl,
      color: profile.color,
      avatarFrameId: profile.avatarFrameId,
      played: stats.played,
      wins: stats.wins,
      winRate: stats.winRate,
      currentStreak: stats.currentStreak,
      maxStreak: stats.maxStreak,
      avgAttempts: stats.avgAttempts,
    })
  }

  entries.sort(
    (a, b) =>
      b.wins - a.wins ||
      b.maxStreak - a.maxStreak ||
      a.avgAttempts - b.avgAttempts ||
      a.login.localeCompare(b.login),
  )

  const ranks: Record<string, number> = {}
  entries.forEach((entry, index) => {
    ranks[entry.userId] = index + 1
  })

  return {
    entries: entries.slice(0, limit),
    totalPlayers: entries.length,
    totalGames: rows.length,
    ranks,
  }
}

/** Последние `days` календарных дней (включая сегодня) со статусом партии и числом попыток. */
export function buildHistory(
  games: WordleFinishedGame[],
  today: string,
  days: number = WORDLE_HISTORY_DAYS,
): WordleHistoryDay[] {
  const byDate = new Map(games.map((game) => [game.date, game]))
  const history: WordleHistoryDay[] = []

  for (let offset = days - 1; offset >= 0; offset--) {
    const date = shiftDateKey(today, -offset)
    const game = byDate.get(date)

    history.push({
      date,
      status:
        game?.status === WordleGameStatus.WON
          ? WordleHistoryStatus.WON
          : game?.status === WordleGameStatus.LOST
            ? WordleHistoryStatus.LOST
            : WordleHistoryStatus.NONE,
      attempts: game ? game.attempts : null,
    })
  }

  return history
}

function dailyStatusRank(status: WordleGameStatus): number {
  return status === WordleGameStatus.WON ? 0 : 1
}

export function buildDailyLeaderboard(
  rows: WordleDailyLeaderboardRow[],
): WordleDailyLeaderboardResult {
  const entries = [...rows].sort(
    (a, b) =>
      dailyStatusRank(a.status) - dailyStatusRank(b.status) ||
      a.attempts - b.attempts ||
      a.login.localeCompare(b.login),
  )

  return { entries, total: entries.length }
}
