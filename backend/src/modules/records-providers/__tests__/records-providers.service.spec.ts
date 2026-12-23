import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { makeRecordRow } from '@backend/__tests__/helpers/record-fixture'
import { RecordGenre, RecordStatus, RecordType } from '@backend/enums'
import { RecordsProvidersService } from '../records-providers.service'
import { DrizzleRecordsProvidersRepository } from '../repositories/drizzle-records-providers.repository'
import type { RecordDomain } from '@backend/modules/record/entities/record-domain.entity'

const makeMockTwitch = () => ({ getAppAccessToken: mock(() => Promise.resolve('token')) })

function stubKinopoiskApiKey(target: RecordsProvidersService, value: string | undefined): void {
  ;(target as unknown as { getKinopoiskApiKey: () => string | undefined }).getKinopoiskApiKey =
    () => value
}

function stubTwitchClientId(target: RecordsProvidersService, value: string | undefined): void {
  ;(target as unknown as { getTwitchClientId: () => string | undefined }).getTwitchClientId = () =>
    value
}

const jsonOk = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) })

type FetchResponder = (url: string) => Promise<{ ok: boolean; json: () => Promise<unknown> }>

function installFetch(responder: FetchResponder) {
  const originalFetch = globalThis.fetch
  globalThis.fetch = mock((input: any) => responder(String(input))) as any
  return () => {
    globalThis.fetch = originalFetch
  }
}

const shikimoriAnime = (overrides: Record<string, unknown> = {}) => ({
  russian: 'Test Anime',
  name: 'Test Anime EN',
  image: { original: '/images/anime/1.jpg' },
  ...overrides,
})

const shikimoriResponder =
  (anime: Record<string, unknown>): FetchResponder =>
  () =>
    jsonOk(anime)

const makeExistingRecord = (overrides: Partial<RecordDomain>): RecordDomain =>
  makeRecordRow(overrides)

function setupRepo(
  repo: DrizzleRecordsProvidersRepository,
  options: {
    existingRecord?: RecordDomain | null
    permission?: boolean
    rule?: { genre: RecordGenre; permission: boolean } | null
  } = {},
) {
  const findRecordByLinkAndGenre = mock(() =>
    Promise.resolve(options.existingRecord ?? null),
  ) as unknown as DrizzleRecordsProvidersRepository['findRecordByLinkAndGenre']
  repo.findRecordByLinkAndGenre = findRecordByLinkAndGenre

  const findSuggestionRulesByGenre = mock(() =>
    Promise.resolve(
      options.rule !== undefined
        ? options.rule
        : { genre: RecordGenre.ANIME, permission: options.permission ?? true },
    ),
  ) as unknown as DrizzleRecordsProvidersRepository['findSuggestionRulesByGenre']
  repo.findSuggestionRulesByGenre = findSuggestionRulesByGenre

  return { findRecordByLinkAndGenre, findSuggestionRulesByGenre }
}

describe('RecordsProvidersService', () => {
  let service: RecordsProvidersService
  let mockRepo: DrizzleRecordsProvidersRepository

  beforeEach(() => {
    mockRepo = createMock(DrizzleRecordsProvidersRepository)
    service = new RecordsProvidersService(mockRepo, makeMockTwitch() as any)
    stubTwitchClientId(service, 'test-client-id')
  })

  describe('prepareData — duplicate check', () => {
    it('throws when an existing record is found with SUGGESTION type', async () => {
      setupRepo(mockRepo, {
        existingRecord: makeExistingRecord({ id: 2, type: RecordType.SUGGESTION }),
      })

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        await expect(
          service.prepareData({ link: 'https://shikimori.one/animes/2' }),
        ).rejects.toThrow('Уже есть в советах')
      } finally {
        restoreFetch()
      }
    })

    it('throws when an existing record is WRITTEN with DONE status', async () => {
      setupRepo(mockRepo, {
        existingRecord: makeExistingRecord({
          id: 3,
          type: RecordType.WRITTEN,
          status: RecordStatus.DONE,
        }),
      })

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        await expect(
          service.prepareData({ link: 'https://shikimori.one/animes/3' }),
        ).rejects.toThrow('Уже есть в базе со статусом "Готово"')
      } finally {
        restoreFetch()
      }
    })

    it('throws when an existing record is WRITTEN with DROP status', async () => {
      setupRepo(mockRepo, {
        existingRecord: makeExistingRecord({
          id: 4,
          type: RecordType.WRITTEN,
          status: RecordStatus.DROP,
        }),
      })

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        await expect(
          service.prepareData({ link: 'https://shikimori.one/animes/4' }),
        ).rejects.toThrow('Уже есть в базе со статусом "Дроп"')
      } finally {
        restoreFetch()
      }
    })

    it('throws when an existing WRITTEN record has null status', async () => {
      setupRepo(mockRepo, {
        existingRecord: makeExistingRecord({
          id: 5,
          type: RecordType.WRITTEN,
          status: null,
        }),
      })

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        await expect(
          service.prepareData({ link: 'https://shikimori.one/animes/5' }),
        ).rejects.toThrow('Уже есть в базе')
      } finally {
        restoreFetch()
      }
    })

    it('does not throw when no existing record is found', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        const result = await service.prepareData({
          link: 'https://shikimori.one/animes/42',
        })
        expect(result.title).toBe('Test Anime')
        expect(result.genre).toBe(RecordGenre.ANIME)
        expect(result.link).toBe('https://shikimori.one/animes/42')
        expect(result.posterUrl).toBe('https://shikimori.one/images/anime/1.jpg')
      } finally {
        restoreFetch()
      }
    })
  })

  describe('prepareData — shikimori mapping', () => {
    it('falls back to name when russian title is missing', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(
        shikimoriResponder(shikimoriAnime({ russian: undefined, name: 'Fallback Title' })),
      )

      try {
        const result = await service.prepareData({ link: 'https://shikimori.one/animes/7' })
        expect(result.title).toBe('Fallback Title')
      } finally {
        restoreFetch()
      }
    })

    it('normalizes www host', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        const result = await service.prepareData({ link: 'https://www.shikimori.one/animes/8' })
        expect(result.link).toBe('https://shikimori.one/animes/8')
      } finally {
        restoreFetch()
      }
    })

    it('throws BadRequestError for unsupported link format', async () => {
      await expect(
        service.prepareData({ link: 'https://unsupported.example.com/abc' }),
      ).rejects.toThrow('Неверный или неподдерживаемый формат ссылки')
    })
  })

  describe('prepareData — kinopoisk', () => {
    const kinopoiskLink = 'https://kinopoisk.ru/film/123'

    beforeEach(() => {
      stubKinopoiskApiKey(service, 'test-api-key')
    })

    it('maps anime genre to ANIME', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({
          nameRu: 'Аниме Фильм',
          posterUrl: 'http://p',
          genres: [{ genre: 'аниме' }],
          type: 'FILM',
        }),
      )

      try {
        const result = await service.prepareData({ link: kinopoiskLink })
        expect(result.title).toBe('Аниме Фильм')
        expect(result.genre).toBe(RecordGenre.ANIME)
        expect(result.link).toBe('https://www.kinopoisk.ru/film/123')
      } finally {
        restoreFetch()
      }
    })

    it('maps cartoon genre to CARTOON', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({ nameRu: 'Мульт', posterUrl: '', genres: [{ genre: 'мультфильм' }], type: 'FILM' }),
      )

      try {
        const result = await service.prepareData({ link: kinopoiskLink })
        expect(result.genre).toBe(RecordGenre.CARTOON)
      } finally {
        restoreFetch()
      }
    })

    it('maps TV_SERIES type to SERIES with series link path', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({
          nameRu: 'Сериал',
          posterUrl: '',
          genres: [{ genre: 'драма' }],
          type: 'TV_SERIES',
        }),
      )

      try {
        const result = await service.prepareData({ link: kinopoiskLink })
        expect(result.genre).toBe(RecordGenre.SERIES)
        expect(result.link).toBe('https://www.kinopoisk.ru/series/123')
      } finally {
        restoreFetch()
      }
    })

    it('maps plain film to MOVIE', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({ nameRu: 'Фильм', posterUrl: '', genres: [{ genre: 'драма' }], type: 'FILM' }),
      )

      try {
        const result = await service.prepareData({ link: kinopoiskLink })
        expect(result.genre).toBe(RecordGenre.MOVIE)
      } finally {
        restoreFetch()
      }
    })

    it('falls back to a placeholder title when the API returns no names', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({ posterUrl: '', genres: [{ genre: 'драма' }], type: 'FILM' }),
      )

      try {
        const result = await service.prepareData({ link: kinopoiskLink })
        expect(result.title).toBe('Без названия')
      } finally {
        restoreFetch()
      }
    })

    it('throws when genres list is empty', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({ nameRu: 'Без жанра', posterUrl: '', genres: [], type: 'FILM' }),
      )

      try {
        await expect(service.prepareData({ link: kinopoiskLink })).rejects.toThrow(
          'Не удалось определить жанр из API Кинопоиска',
        )
      } finally {
        restoreFetch()
      }
    })

    it('accepts link with trailing slash and query params', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({ nameRu: 'Фильм', posterUrl: '', genres: [{ genre: 'драма' }], type: 'FILM' }),
      )

      try {
        const result = await service.prepareData({
          link: 'https://www.kinopoisk.ru/film/5494049/?socialAlias=bGV4b3Q%3D',
        })
        expect(result.link).toBe('https://www.kinopoisk.ru/film/5494049')
      } finally {
        restoreFetch()
      }
    })

    it('throws when KINOPOISK_API is not configured', async () => {
      setupRepo(mockRepo)
      stubKinopoiskApiKey(service, undefined)

      await expect(service.prepareData({ link: kinopoiskLink })).rejects.toThrow(
        'API ключ для Кинопоиска не настроен',
      )
    })

    it('accepts real kinopoisk payload with null optional fields (series 1435343)', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({
          kinopoiskId: 1435343,
          nameRu: 'Джентльмены',
          nameEn: null,
          nameOriginal: 'The Gentlemen',
          posterUrl: 'https://kinopoiskapiunofficial.tech/images/posters/kp/1435343.jpg',
          type: 'TV_SERIES',
          genres: [{ genre: 'криминал' }, { genre: 'боевик' }, { genre: 'комедия' }],
        }),
      )

      try {
        const result = await service.prepareData({
          link: 'https://www.kinopoisk.ru/series/1435343/',
        })
        expect(result.title).toBe('Джентльмены')
        expect(result.genre).toBe(RecordGenre.SERIES)
        expect(result.link).toBe('https://www.kinopoisk.ru/series/1435343')
      } finally {
        restoreFetch()
      }
    })

    it('accepts kinopoisk payload with all names null except original', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({
          kinopoiskId: 326,
          nameRu: null,
          nameEn: null,
          nameOriginal: 'The Shawshank Redemption',
          posterUrl: null,
          type: 'FILM',
          genres: [{ genre: 'драма' }],
        }),
      )

      try {
        const result = await service.prepareData({ link: kinopoiskLink })
        expect(result.title).toBe('The Shawshank Redemption')
        expect(result.genre).toBe(RecordGenre.MOVIE)
      } finally {
        restoreFetch()
      }
    })
  })

  describe('prepareData — imdb', () => {
    const imdbLink = 'https://www.imdb.com/title/tt0111161'

    beforeEach(() => {
      stubKinopoiskApiKey(service, 'test-api-key')
    })

    it('fetches film by imdb id and returns kinopoisk link', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch((url) => {
        expect(url).toContain('imdbId=tt0111161')
        return jsonOk({
          total: 1,
          items: [
            {
              kinopoiskId: 326,
              nameRu: 'Побег из Шоушенка',
              nameEn: 'The Shawshank Redemption',
              nameOriginal: 'The Shawshank Redemption',
              genres: [{ genre: 'драма' }],
              type: 'FILM',
              posterUrl: 'http://example.com/poster.jpg',
            },
          ],
        })
      })

      try {
        const result = await service.prepareData({ link: imdbLink })
        expect(result.title).toBe('Побег из Шоушенка')
        expect(result.genre).toBe(RecordGenre.MOVIE)
        expect(result.link).toBe('https://www.kinopoisk.ru/film/326')
        expect(result.posterUrl).toBe('http://example.com/poster.jpg')
      } finally {
        restoreFetch()
      }
    })

    it('accepts imdb link with trailing slash', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({
          total: 1,
          items: [
            {
              kinopoiskId: 326,
              nameRu: 'Побег из Шоушенка',
              genres: [{ genre: 'драма' }],
              type: 'FILM',
              posterUrl: '',
            },
          ],
        }),
      )

      try {
        const result = await service.prepareData({
          link: 'https://www.imdb.com/title/tt0111161/',
        })
        expect(result.link).toBe('https://www.kinopoisk.ru/film/326')
      } finally {
        restoreFetch()
      }
    })

    it('maps TV_SERIES type to SERIES', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() =>
        jsonOk({
          total: 1,
          items: [
            {
              kinopoiskId: 464963,
              nameRu: 'Игра престолов',
              genres: [{ genre: 'фэнтези' }],
              type: 'TV_SERIES',
              posterUrl: '',
            },
          ],
        }),
      )

      try {
        const result = await service.prepareData({ link: 'https://www.imdb.com/title/tt0944947' })
        expect(result.genre).toBe(RecordGenre.SERIES)
        expect(result.link).toBe('https://www.kinopoisk.ru/series/464963')
      } finally {
        restoreFetch()
      }
    })

    it('throws when film not found by imdb id', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() => jsonOk({ total: 0, items: [] }))

      try {
        await expect(
          service.prepareData({ link: 'https://www.imdb.com/title/tt9999999' }),
        ).rejects.toThrow('Фильм не найден в API Кинопоиска по IMDB ID')
      } finally {
        restoreFetch()
      }
    })

    it('throws when KINOPOISK_API is not configured', async () => {
      setupRepo(mockRepo)
      stubKinopoiskApiKey(service, undefined)

      await expect(service.prepareData({ link: imdbLink })).rejects.toThrow(
        'API ключ для Кинопоиска не настроен',
      )
    })
  })

  describe('prepareData — igdb', () => {
    it('fetches game by slug and maps fields', async () => {
      const { findSuggestionRulesByGenre } = setupRepo(mockRepo)

      const restoreFetch = installFetch((url) => {
        expect(url).toContain('api.igdb.com/v4/games')
        return jsonOk([{ name: 'Portal', cover: { url: '/t_thumb/cover.jpg' }, slug: 'portal' }])
      })

      try {
        const result = await service.prepareData({ link: 'https://www.igdb.com/games/portal' })
        expect(result.title).toBe('Portal')
        expect(result.genre).toBe(RecordGenre.GAME)
        expect(result.posterUrl).toBe('https:/t_cover_big/cover.jpg')
        expect(result.link).toBe('https://www.igdb.com/games/portal')
        expect(findSuggestionRulesByGenre).toHaveBeenCalledWith(RecordGenre.GAME)
      } finally {
        restoreFetch()
      }
    })

    it('resolves steam app id via external_games then fetches the game', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch((url) => {
        if (url.includes('external_games')) return jsonOk([{ game: 620 }])
        return jsonOk([{ name: 'Portal 2', cover: { url: '' }, slug: 'portal-2' }])
      })

      try {
        const result = await service.prepareData({
          link: 'https://store.steampowered.com/app/620',
        })
        expect(result.title).toBe('Portal 2')
        expect(result.link).toBe('https://www.igdb.com/games/portal-2')
      } finally {
        restoreFetch()
      }
    })

    it('accepts full store link with game name and trailing slash', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch((url) => {
        if (url.includes('external_games')) return jsonOk([{ game: 1958045 }])
        return jsonOk([{ name: 'Kingdom Come Deliverance II', cover: { url: '' }, slug: 'kcd2' }])
      })

      try {
        const result = await service.prepareData({
          link: 'https://store.steampowered.com/app/1771300/Kingdom_Come_Deliverance_II/',
        })
        expect(result.title).toBe('Kingdom Come Deliverance II')
        expect(result.link).toBe('https://www.igdb.com/games/kcd2')
      } finally {
        restoreFetch()
      }
    })

    it('accepts steam bare id with trailing slash', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch((url) => {
        if (url.includes('external_games')) return jsonOk([{ game: 620 }])
        return jsonOk([{ name: 'Portal 2', cover: { url: '' }, slug: 'portal-2' }])
      })

      try {
        const result = await service.prepareData({
          link: 'https://store.steampowered.com/app/620/',
        })
        expect(result.title).toBe('Portal 2')
      } finally {
        restoreFetch()
      }
    })

    it('accepts agecheck app link', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch((url) => {
        if (url.includes('external_games')) return jsonOk([{ game: 620 }])
        return jsonOk([{ name: 'Portal 2', cover: { url: '' }, slug: 'portal-2' }])
      })

      try {
        const result = await service.prepareData({
          link: 'https://store.steampowered.com/agecheck/app/620/',
        })
        expect(result.title).toBe('Portal 2')
      } finally {
        restoreFetch()
      }
    })

    it('accepts igdb and shikimori links with trailing slash', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch((url) => {
        if (url.includes('api.igdb.com')) {
          return jsonOk([{ name: 'Portal', cover: { url: '' }, slug: 'portal' }])
        }
        return jsonOk(shikimoriAnime())
      })

      try {
        const igdbResult = await service.prepareData({
          link: 'https://www.igdb.com/games/portal/',
        })
        expect(igdbResult.title).toBe('Portal')

        const shikiResult = await service.prepareData({
          link: 'https://shikimori.one/animes/21/',
        })
        expect(shikiResult.title).toBe('Test Anime')
      } finally {
        restoreFetch()
      }
    })

    it('throws when TWITCH_CLIENT_ID is not configured', async () => {
      setupRepo(mockRepo)
      stubTwitchClientId(service, undefined)

      await expect(
        service.prepareData({ link: 'https://www.igdb.com/games/portal' }),
      ).rejects.toThrow('TWITCH_CLIENT_ID не настроен')
    })
  })

  describe('checkGenrePermission — suggestion rules validation', () => {
    it('throws when findSuggestionRulesByGenre returns null', async () => {
      setupRepo(mockRepo, { rule: null })

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        await expect(
          service.prepareData({ link: 'https://shikimori.one/animes/1' }),
        ).rejects.toThrow('Прошу пока аниме не советовать')
      } finally {
        restoreFetch()
      }
    })

    it('throws when findSuggestionRulesByGenre returns permission=false', async () => {
      setupRepo(mockRepo, { permission: false })

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        await expect(
          service.prepareData({ link: 'https://shikimori.one/animes/1' }),
        ).rejects.toThrow('Прошу пока аниме не советовать')
      } finally {
        restoreFetch()
      }
    })
  })

  describe('repository method calls', () => {
    it('calls findRecordByLinkAndGenre with correct link and genre from shikimori', async () => {
      const { findRecordByLinkAndGenre } = setupRepo(mockRepo)

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        await service.prepareData({ link: 'https://shikimori.one/animes/99' })
        expect(findRecordByLinkAndGenre).toHaveBeenCalledWith(
          'https://shikimori.one/animes/99',
          RecordGenre.ANIME,
        )
      } finally {
        restoreFetch()
      }
    })

    it('calls findSuggestionRulesByGenre with ANIME genre for shikimori link', async () => {
      const { findSuggestionRulesByGenre } = setupRepo(mockRepo)

      const restoreFetch = installFetch(shikimoriResponder(shikimoriAnime()))

      try {
        await service.prepareData({ link: 'https://shikimori.one/animes/99' })
        expect(findSuggestionRulesByGenre).toHaveBeenCalledWith(RecordGenre.ANIME)
      } finally {
        restoreFetch()
      }
    })
  })

  describe('matchGroup guard', () => {
    it('throws when the requested regex group is missing', () => {
      const guard = service as unknown as {
        matchGroup: (match: RegExpMatchArray, index: number) => string
      }

      expect(() => guard.matchGroup(['whole'] as unknown as RegExpMatchArray, 1)).toThrow(
        'Не удалось разобрать ссылку',
      )
    })
  })

  describe('runtime validation of external responses', () => {
    const kinopoiskLink = 'https://kinopoisk.ru/film/123'
    const imdbLink = 'https://www.imdb.com/title/tt0111161'
    const igdbLink = 'https://www.igdb.com/games/portal'
    const steamLink = 'https://store.steampowered.com/app/620'

    beforeEach(() => {
      stubKinopoiskApiKey(service, 'test-api-key')
    })

    it('throws when the Kinopoisk film payload has no genre list', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() => jsonOk({ nameRu: 'Фильм', type: 'FILM' }))

      try {
        await expect(service.prepareData({ link: kinopoiskLink })).rejects.toThrow(
          'Не удалось получить данные из API Кинопоиска',
        )
      } finally {
        restoreFetch()
      }
    })

    it('throws when the Kinopoisk search payload has malformed items', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() => jsonOk({ items: [{ nameRu: 'Фильм' }] }))

      try {
        await expect(service.prepareData({ link: imdbLink })).rejects.toThrow(
          'Не удалось получить данные из API Кинопоиска',
        )
      } finally {
        restoreFetch()
      }
    })

    it('throws when the IGDB games payload is malformed', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() => jsonOk([{ name: 42 }]))

      try {
        await expect(service.prepareData({ link: igdbLink })).rejects.toThrow(
          'Не удалось получить данные из API IGDB',
        )
      } finally {
        restoreFetch()
      }
    })

    it('throws when the IGDB games payload is empty', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() => jsonOk([]))

      try {
        await expect(service.prepareData({ link: igdbLink })).rejects.toThrow(
          'Игра не найдена в API IGDB',
        )
      } finally {
        restoreFetch()
      }
    })

    it('throws when the IGDB external_games payload is malformed', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() => jsonOk([{ game: 'not-a-number' }]))

      try {
        await expect(service.prepareData({ link: steamLink })).rejects.toThrow(
          'Игра не найдена в IGDB по Steam ID',
        )
      } finally {
        restoreFetch()
      }
    })

    it('throws when the Shikimori payload is malformed', async () => {
      setupRepo(mockRepo)

      const restoreFetch = installFetch(() => jsonOk({ name: 42 }))

      try {
        await expect(
          service.prepareData({ link: 'https://shikimori.one/animes/1' }),
        ).rejects.toThrow('Не удалось получить данные из API Shikimori')
      } finally {
        restoreFetch()
      }
    })
  })
})
