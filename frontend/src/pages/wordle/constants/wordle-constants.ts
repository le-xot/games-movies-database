import { WordleGameStatus, WordleLetterState } from '@/lib/api'
import { pluralRu } from '@/utils/plural-ru'
import type {
  WordleDailyLeaderboardEntryDTO,
  WordleGuessStateDTO,
  WordleLeaderboardEntryDTO,
} from '@/lib/api'

export type WordleLeaderboardSort = 'wins' | 'streak' | 'record'
export type WordleRailTab = 'today' | 'stats' | 'leaders'

export interface WordleLeaderboardSortOption {
  value: WordleLeaderboardSort
  label: string
  columnLabel: string
  title: string
}

export const WORDLE_LEADERBOARD_SORT_OPTIONS: readonly WordleLeaderboardSortOption[] = [
  {
    value: 'wins',
    label: 'Победы',
    columnLabel: 'Побед',
    title: 'Сортировать по числу побед',
  },
  {
    value: 'streak',
    label: 'Серия',
    columnLabel: 'Текущая серия',
    title: 'Сортировать по текущей серии дней',
  },
  {
    value: 'record',
    label: 'Рекорд',
    columnLabel: 'Рекорд серии',
    title: 'Сортировать по максимальной серии дней',
  },
] as const

export const WORDLE_MAX_ATTEMPTS = 6
export const WORDLE_WORD_LENGTH = 5

export const WORDLE_KEYBOARD_ROWS = [
  ['й', 'ц', 'у', 'к', 'е', 'н', 'г', 'ш', 'щ', 'з', 'х', 'ъ'],
  ['ф', 'ы', 'в', 'а', 'п', 'р', 'о', 'л', 'д', 'ж', 'э'],
  ['enter', 'я', 'ч', 'с', 'м', 'и', 'т', 'ь', 'б', 'ю', 'backspace'],
] as const

export const KEYBOARD_CODE_MAP: Record<string, string> = {
  Backquote: 'ё',
  KeyQ: 'й',
  KeyW: 'ц',
  KeyE: 'у',
  KeyR: 'к',
  KeyT: 'е',
  KeyY: 'н',
  KeyU: 'г',
  KeyI: 'ш',
  KeyO: 'щ',
  KeyP: 'з',
  BracketLeft: 'х',
  BracketRight: 'ъ',
  KeyA: 'ф',
  KeyS: 'ы',
  KeyD: 'в',
  KeyF: 'а',
  KeyG: 'п',
  KeyH: 'р',
  KeyJ: 'о',
  KeyK: 'л',
  KeyL: 'д',
  Semicolon: 'ж',
  Quote: 'э',
  KeyZ: 'я',
  KeyX: 'ч',
  KeyC: 'с',
  KeyV: 'м',
  KeyB: 'и',
  KeyN: 'т',
  KeyM: 'ь',
  Comma: 'б',
  Period: 'ю',
}

export const LETTER_STATE_CLASS: Record<WordleLetterState, string> = {
  [WordleLetterState.CORRECT]: 'border-[#3f7a3a] bg-[#3f7a3a] text-white',
  [WordleLetterState.PRESENT]:
    'border-[#c9b458] bg-[#c9b458] text-neutral-950 underline decoration-neutral-950/45 decoration-2 underline-offset-4',
  [WordleLetterState.ABSENT]: 'border-zinc-700 bg-zinc-700 text-white',
}

export const KEY_STATE_CLASS: Record<WordleLetterState, string> = {
  [WordleLetterState.CORRECT]: 'bg-[#3f7a3a] text-white',
  [WordleLetterState.PRESENT]:
    'bg-[#c9b458] text-neutral-950 underline decoration-neutral-950/45 decoration-2 underline-offset-2',
  [WordleLetterState.ABSENT]: 'bg-zinc-700 text-white',
}

export const LETTER_STATE_ARIA_LABEL: Record<WordleLetterState, string> = {
  [WordleLetterState.CORRECT]: 'на своём месте',
  [WordleLetterState.PRESENT]: 'есть в слове, но в другой клетке',
  [WordleLetterState.ABSENT]: 'нет в слове',
}

export const LETTER_STATE_RANK: Record<WordleLetterState, number> = {
  [WordleLetterState.ABSENT]: 0,
  [WordleLetterState.PRESENT]: 1,
  [WordleLetterState.CORRECT]: 2,
}

export function normalizeWordleWord(word: string): string {
  return word.trim().toLowerCase().replace(/ё/g, 'е')
}

export type WordleGuessCell = string | null

export function emptyGuessCells(length: number): WordleGuessCell[] {
  return Array.from({ length }, () => null)
}

/** Ставит букву (или null для очистки) ровно в клетку; индекс вне ряда игнорируется. */
export function placeLetterInCells(
  cells: WordleGuessCell[],
  index: number,
  letter: WordleGuessCell,
): WordleGuessCell[] {
  if (index < 0 || index >= cells.length) return cells
  const next = cells.slice()
  next[index] = letter
  return next
}

/** Переносит букву: пустая целевая клетка — перемещение с дыркой, занятая — обмен местами. */
export function moveLetterInCells(
  cells: WordleGuessCell[],
  from: number,
  to: number,
): WordleGuessCell[] {
  if (from < 0 || from >= cells.length || to < 0 || to >= cells.length) return cells
  const letter = cells[from]
  if (letter === null || from === to) return cells
  const next = cells.slice()
  next[from] = next[to]
  next[to] = letter
  return next
}

export function firstEmptyIndex(cells: WordleGuessCell[]): number {
  return cells.findIndex((cell) => cell === null)
}

export function lastFilledIndex(cells: WordleGuessCell[]): number {
  for (let index = cells.length - 1; index >= 0; index--) {
    if (cells[index] !== null) return index
  }
  return -1
}

/**
 * Буквы на позициях, уже угаданных зелёным, — подсказка для активной строки.
 *
 * Позиции копятся по всем попыткам: найденная зелёная не исчезает, даже если в
 * следующей попытке на этом месте ошибка. Подсказка не заменяет ввод — игрок
 * всё равно обязан поставить букву сам, поэтому буквы живут отдельно от `cells`.
 */
export function hintLetters(
  guesses: readonly WordleGuessStateDTO[],
  wordLength: number,
): WordleGuessCell[] {
  const hints = emptyGuessCells(wordLength)

  for (const guess of guesses) {
    guess.states.forEach((state, index) => {
      if (state !== WordleLetterState.CORRECT || index >= wordLength) return
      hints[index] = guess.word[index] ?? null
    })
  }

  return hints
}

export function formatAttemptOrdinal(attempts: number): string {
  return attempts === 2 ? 'со 2-й попытки' : `с ${attempts}-й попытки`
}

export interface WordleDailySummary {
  total: number
  wins: number
  winRate: number
  avgAttempts: number
}

export function computeDailySummary(
  entries: readonly WordleDailyLeaderboardEntryDTO[],
): WordleDailySummary {
  const total = entries.length
  if (total === 0) return { total: 0, wins: 0, winRate: 0, avgAttempts: 0 }

  let wins = 0
  let totalAttempts = 0
  for (const entry of entries) {
    if (entry.status !== WordleGameStatus.WON) continue
    wins += 1
    totalAttempts += entry.attempts
  }

  return {
    total,
    wins,
    winRate: Math.round((wins / total) * 100),
    avgAttempts: wins === 0 ? 0 : Math.round((totalAttempts / wins) * 10) / 10,
  }
}

const MONTHS_SHORT_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'мая',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
] as const

const MONTHS_GENITIVE_RU = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const

/** Eden Treaty может оживлять ISO-даты в `Date` — приводим оба варианта к `YYYY-MM-DD`. */
export function toWordleDateKey(value: string | Date): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return value.slice(0, 10)
}

export function formatWordleDateShort(dateKey: string | Date): string {
  const iso = toWordleDateKey(dateKey)
  const [, monthStr, dayStr] = iso.split('-')
  const day = Number(dayStr)
  const month = MONTHS_SHORT_RU[Number(monthStr) - 1]
  return day && month ? `${day} ${month}` : iso
}

const WEEKDAYS_SHORT_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'] as const

export function weekdayShortRu(dateKey: string | Date): string {
  const iso = toWordleDateKey(dateKey)
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay()
  return WEEKDAYS_SHORT_RU[day] ?? ''
}

/** Ограничивает длинные цепочки комбинируемых диакритик (Zalgo), чтобы ник не ломал строки. */
export function sanitizeDisplayLogin(login: string): string {
  return login.replace(/(\p{M})\p{M}+/gu, '$1')
}

export function formatWordleDateLong(dateKey: string | Date): string {
  const iso = toWordleDateKey(dateKey)
  const [, monthStr, dayStr] = iso.split('-')
  const day = Number(dayStr)
  const month = MONTHS_GENITIVE_RU[Number(monthStr) - 1]
  return day && month ? `${day} ${month}` : iso
}

const DAY_FORMS = ['день', 'дня', 'дней'] as const

export function sortWordleLeaderboard(
  entries: readonly WordleLeaderboardEntryDTO[],
  sort: WordleLeaderboardSort,
): WordleLeaderboardEntryDTO[] {
  const list = [...entries]

  if (sort === 'streak') {
    return list.sort(
      (a, b) =>
        b.currentStreak - a.currentStreak ||
        b.maxStreak - a.maxStreak ||
        b.wins - a.wins ||
        a.avgAttempts - b.avgAttempts ||
        a.login.localeCompare(b.login),
    )
  }

  if (sort === 'record') {
    return list.sort(
      (a, b) =>
        b.maxStreak - a.maxStreak ||
        b.currentStreak - a.currentStreak ||
        b.wins - a.wins ||
        a.avgAttempts - b.avgAttempts ||
        a.login.localeCompare(b.login),
    )
  }

  return list
}

export function isAtPersonalStreakRecord(
  entry: Pick<WordleLeaderboardEntryDTO, 'currentStreak' | 'maxStreak'>,
): boolean {
  return entry.currentStreak > 0 && entry.currentStreak >= entry.maxStreak
}

export function formatLeaderboardStreakSummary(
  entry: Pick<WordleLeaderboardEntryDTO, 'currentStreak' | 'maxStreak'>,
): string {
  const currentDays = pluralRu(entry.currentStreak, DAY_FORMS)
  const maxDays = pluralRu(entry.maxStreak, DAY_FORMS)
  return `Текущая серия: ${entry.currentStreak} ${currentDays}, рекорд серии: ${entry.maxStreak} ${maxDays}`
}
