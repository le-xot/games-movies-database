import { createParamsStore } from '@/composables/factories/create-params-store'
import { createRecordsStore } from '@/composables/factories/create-records-store'
import { RecordGenre } from '@/lib/api'
import { GENRE_QUERY_KEYS } from '@/lib/genre-keys'
import type { GenreParamsStore, GenreRecordsStore } from '@/lib/genre-registry'

export const useGamesParams = createParamsStore({
  storeId: 'games/use-games-params',
  genre: RecordGenre.GAME,
})

export const useGames = createRecordsStore({
  queryKey: GENRE_QUERY_KEYS[RecordGenre.GAME],
  paramsStore: useGamesParams,
})

export const useMovieParams = createParamsStore({
  storeId: 'movies/use-movie-params',
  genre: RecordGenre.MOVIE,
})

export const useMovie = createRecordsStore({
  queryKey: GENRE_QUERY_KEYS[RecordGenre.MOVIE],
  paramsStore: useMovieParams,
})

export const useAnimeParams = createParamsStore({
  storeId: 'anime/use-anime-params',
  genre: RecordGenre.ANIME,
})

export const useAnime = createRecordsStore({
  queryKey: GENRE_QUERY_KEYS[RecordGenre.ANIME],
  paramsStore: useAnimeParams,
})

export const useCartoonParams = createParamsStore({
  storeId: 'cartoon/use-cartoon-params',
  genre: RecordGenre.CARTOON,
})

export const useCartoon = createRecordsStore({
  queryKey: GENRE_QUERY_KEYS[RecordGenre.CARTOON],
  paramsStore: useCartoonParams,
})

export const useSeriesParams = createParamsStore({
  storeId: 'series/use-series-params',
  genre: RecordGenre.SERIES,
})

export const useSeries = createRecordsStore({
  queryKey: GENRE_QUERY_KEYS[RecordGenre.SERIES],
  paramsStore: useSeriesParams,
})

export interface GenreStores {
  useRecords: () => GenreRecordsStore
  useParams: () => GenreParamsStore
}

/**
 * Связка «жанр → сторы». Единственное место, где объявлены все жанровые сторы:
 * реестр жанров остаётся без зависимостей от страниц, поэтому его можно
 * импортировать и в роутер, и в навигацию, и в WS-обработчики.
 */
export const GENRE_STORES = {
  [RecordGenre.GAME]: { useRecords: useGames, useParams: useGamesParams },
  [RecordGenre.MOVIE]: { useRecords: useMovie, useParams: useMovieParams },
  [RecordGenre.ANIME]: { useRecords: useAnime, useParams: useAnimeParams },
  [RecordGenre.CARTOON]: { useRecords: useCartoon, useParams: useCartoonParams },
  [RecordGenre.SERIES]: { useRecords: useSeries, useParams: useSeriesParams },
} as const satisfies Record<RecordGenre, GenreStores>
