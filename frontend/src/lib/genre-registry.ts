import { Baby, Film, Gamepad2, JapaneseYen, Popcorn } from '@lucide/vue'
import { RecordGenre } from '@/lib/api'
import { GENRE_QUERY_KEYS } from '@/lib/genre-keys'
import { ROUTER_PATHS } from '@/router/router-paths'
import type { RecordsQueryParams } from '@/composables/factories/create-params-store'
import type { RecordEntity, RecordGrade, RecordStatus } from '@/lib/api'
import type { Component } from 'vue'

/**
 * Единственное место, где описан жанр: путь и имя роута, подпись, иконка,
 * поведение страницы, query-ключ и прогрев. Новый жанр = запись здесь +
 * стор в `pages/media/genre-stores.ts` + данные в БД/контракте.
 */
export interface GenreEntry {
  genre: RecordGenre
  path: string
  routeName: string
  label: string
  icon: Component
  hasEpisodeColumn: boolean
  deleteConfirmTitle: string
  /** Префикс query-ключа: им пользуются стор и WS-инвалидация. */
  queryKey: string
  /** Динамический импорт стора записей, чтобы прогревать данные до клика. */
  prefetch: () => Promise<GenreRecordsStore>
  /** Динамический импорт стора фильтров жанра (например, при переходе со статистики). */
  loadParams: () => Promise<GenreParamsStore>
}

const loadGenreStores = () => import('@/pages/media/genre-stores')

export const GENRE_REGISTRY = {
  [RecordGenre.GAME]: {
    genre: RecordGenre.GAME,
    path: ROUTER_PATHS.dbGames,
    routeName: 'games',
    label: 'Игры',
    icon: Gamepad2,
    hasEpisodeColumn: false,
    deleteConfirmTitle: 'Удалить игру?',
    queryKey: GENRE_QUERY_KEYS[RecordGenre.GAME],
    prefetch: (): Promise<GenreRecordsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.GAME].useRecords()),
    loadParams: (): Promise<GenreParamsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.GAME].useParams()),
  },
  [RecordGenre.MOVIE]: {
    genre: RecordGenre.MOVIE,
    path: ROUTER_PATHS.dbMovie,
    routeName: 'movie',
    label: 'Фильмы',
    icon: Film,
    hasEpisodeColumn: false,
    deleteConfirmTitle: 'Удалить кинчик?',
    queryKey: GENRE_QUERY_KEYS[RecordGenre.MOVIE],
    prefetch: (): Promise<GenreRecordsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.MOVIE].useRecords()),
    loadParams: (): Promise<GenreParamsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.MOVIE].useParams()),
  },
  [RecordGenre.ANIME]: {
    genre: RecordGenre.ANIME,
    path: ROUTER_PATHS.dbAnime,
    routeName: 'anime',
    label: 'Аниме',
    icon: JapaneseYen,
    hasEpisodeColumn: true,
    deleteConfirmTitle: 'Удалить анимешку?',
    queryKey: GENRE_QUERY_KEYS[RecordGenre.ANIME],
    prefetch: (): Promise<GenreRecordsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.ANIME].useRecords()),
    loadParams: (): Promise<GenreParamsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.ANIME].useParams()),
  },
  [RecordGenre.CARTOON]: {
    genre: RecordGenre.CARTOON,
    path: ROUTER_PATHS.dbCartoon,
    routeName: 'cartoon',
    label: 'Мультфильмы',
    icon: Baby,
    hasEpisodeColumn: true,
    deleteConfirmTitle: 'Удалить мультик?',
    queryKey: GENRE_QUERY_KEYS[RecordGenre.CARTOON],
    prefetch: (): Promise<GenreRecordsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.CARTOON].useRecords()),
    loadParams: (): Promise<GenreParamsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.CARTOON].useParams()),
  },
  [RecordGenre.SERIES]: {
    genre: RecordGenre.SERIES,
    path: ROUTER_PATHS.dbSeries,
    routeName: 'series',
    label: 'Сериалы',
    icon: Popcorn,
    hasEpisodeColumn: true,
    deleteConfirmTitle: 'Удалить сирик?',
    queryKey: GENRE_QUERY_KEYS[RecordGenre.SERIES],
    prefetch: (): Promise<GenreRecordsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.SERIES].useRecords()),
    loadParams: (): Promise<GenreParamsStore> =>
      loadGenreStores().then(({ GENRE_STORES }) => GENRE_STORES[RecordGenre.SERIES].useParams()),
  },
} as const satisfies Record<RecordGenre, GenreEntry>

/** Канонический порядок жанров: статистика и группировка советов. */
export const GENRES = [
  GENRE_REGISTRY[RecordGenre.GAME],
  GENRE_REGISTRY[RecordGenre.MOVIE],
  GENRE_REGISTRY[RecordGenre.ANIME],
  GENRE_REGISTRY[RecordGenre.CARTOON],
  GENRE_REGISTRY[RecordGenre.SERIES],
] as const satisfies readonly GenreEntry[]

/** Порядок в боковом меню — отдельный, пользовательский. */
export const NAV_GENRES: GenreEntry[] = [
  GENRE_REGISTRY[RecordGenre.GAME],
  GENRE_REGISTRY[RecordGenre.ANIME],
  GENRE_REGISTRY[RecordGenre.MOVIE],
  GENRE_REGISTRY[RecordGenre.SERIES],
  GENRE_REGISTRY[RecordGenre.CARTOON],
]

/** Порядок групп в ленте советов. */
export const SUGGESTION_GENRES: GenreEntry[] = [
  GENRE_REGISTRY[RecordGenre.MOVIE],
  GENRE_REGISTRY[RecordGenre.GAME],
  GENRE_REGISTRY[RecordGenre.ANIME],
  GENRE_REGISTRY[RecordGenre.CARTOON],
  GENRE_REGISTRY[RecordGenre.SERIES],
]

export function genreLabel(genre: RecordGenre | null | undefined): string {
  return genre ? GENRE_REGISTRY[genre].label : ''
}

export const GENRES_BY_PATH: ReadonlyMap<string, GenreEntry> = new Map(
  GENRES.map((entry) => [entry.path, entry]),
)

/** Контракт жанрового стора: имя ключа в сторе зависит от жанра, остальное общее. */
export interface GenreRecordsStore {
  items: RecordEntity[]
  total: number
  isLoading: boolean
  error: string | null
  hasNextPage: boolean
  isLoadingNext: boolean
  loadNextPage: () => Promise<unknown>
  retry: () => Promise<unknown>
}

/** Контракт стор параметров жанровой страницы. */
export interface GenreParamsStore {
  search: string
  statusesFilter: RecordStatus[] | null
  gradeFilter: RecordGrade[] | null
  params: RecordsQueryParams
  setGradeFilter: (value: RecordGrade[] | null) => void
  setStatusFilter: (value: RecordStatus[] | null) => void
}
