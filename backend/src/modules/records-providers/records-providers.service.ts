import { RecordGenre, RecordStatus, RecordType } from '@backend/enums'
import { env } from '@backend/utils/enviroments'
import { BadRequestError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { isRecord } from '@backend/utils/type-guards'
import type { DrizzleRecordsProvidersRepository } from './repositories/drizzle-records-providers.repository'
import type { RecordDomain } from '@backend/modules/record/entities/record-domain.entity'
import type { TwitchService } from '@backend/modules/twitch/twitch.service'

interface PreparedData {
  title: string
  posterUrl: string
  genre: RecordGenre
  link: string
}

interface KinopoiskFilm {
  kinopoiskId?: number | null
  nameRu?: string | null
  nameEn?: string | null
  nameOriginal?: string | null
  posterUrl?: string | null
  type: string
  genres: Array<{ genre: string }>
}

interface ShikimoriAnime {
  russian?: string | null
  name?: string | null
  image?: { original?: string | null } | null
}

interface IgdbGame {
  name: string
  slug: string
  cover?: { url?: string | null } | null
}

function isOptionalString(value: unknown): value is string | null | undefined {
  return value == null || typeof value === 'string'
}

function isOptionalNumber(value: unknown): value is number | null | undefined {
  return value == null || typeof value === 'number'
}

function isKinopoiskFilm(value: unknown): value is KinopoiskFilm {
  if (!isRecord(value)) return false
  if (typeof value.type !== 'string') return false
  if (!Array.isArray(value.genres)) return false
  if (!value.genres.every((genre: unknown) => isRecord(genre) && typeof genre.genre === 'string')) {
    return false
  }
  return (
    isOptionalNumber(value.kinopoiskId) &&
    isOptionalString(value.nameRu) &&
    isOptionalString(value.nameEn) &&
    isOptionalString(value.nameOriginal) &&
    isOptionalString(value.posterUrl)
  )
}

function isShikimoriAnime(value: unknown): value is ShikimoriAnime {
  if (!isRecord(value)) return false
  if (!isOptionalString(value.russian) || !isOptionalString(value.name)) return false
  if (value.image == null) return true
  return isRecord(value.image) && isOptionalString(value.image.original)
}

function isIgdbGame(value: unknown): value is IgdbGame {
  if (!isRecord(value)) return false
  if (typeof value.name !== 'string' || typeof value.slug !== 'string') return false
  if (value.cover == null) return true
  return isRecord(value.cover) && isOptionalString(value.cover.url)
}

const KINOPOISK_SERIES_TYPES = ['TV_SERIES', 'MINI_SERIES', 'TV_SHOW']

const GENRE_PERMISSION_MESSAGES: Record<RecordGenre, string> = {
  [RecordGenre.ANIME]: 'Прошу пока аниме не советовать',
  [RecordGenre.CARTOON]: 'Прошу пока мультфильмы не советовать',
  [RecordGenre.SERIES]: 'Прошу пока сериалы не советовать',
  [RecordGenre.MOVIE]: 'Прошу пока фильмы не советовать',
  [RecordGenre.GAME]: 'Прошу пока игры не советовать',
}

interface LinkRoute {
  pattern: RegExp
  fetch: (match: RegExpMatchArray) => Promise<PreparedData>
}

interface LinkProvider {
  hosts: string[]
  routes: LinkRoute[]
}

export class RecordsProvidersService {
  private readonly logger = new Logger(RecordsProvidersService.name)
  private readonly linkProviders: LinkProvider[] = [
    {
      hosts: ['shikimori.one', 'shikimori.io'],
      routes: [
        {
          pattern: /^\/animes\/[a-z]?(\d+)(?:-[a-z0-9-]*)?\/?$/i,
          fetch: (match) => this.fetchShikimori(Number(match[1])),
        },
      ],
    },
    {
      hosts: ['kinopoisk.ru'],
      routes: [
        {
          pattern: /^\/(film|series)\/(\d+)\/?$/,
          fetch: (match) => this.fetchKinopoisk(Number(match[2])),
        },
      ],
    },
    {
      hosts: ['imdb.com'],
      routes: [
        {
          pattern: /^\/title\/(tt\d+)\/?$/,
          fetch: (match) => this.fetchFromImdb(this.matchGroup(match, 1)),
        },
      ],
    },
    {
      hosts: ['igdb.com'],
      routes: [
        {
          pattern: /^\/games\/([a-zA-Z0-9-]+)\/?$/,
          fetch: (match) => this.fetchIGDB(this.matchGroup(match, 1)),
        },
      ],
    },
    {
      hosts: ['store.steampowered.com', 'steamcommunity.com'],
      routes: [
        {
          pattern: /^\/agecheck\/app\/(\d+)(?:\/[^/]*)?\/?$/,
          fetch: (match) => this.fetchIGDBFromSteam(this.matchGroup(match, 1)),
        },
        {
          pattern: /^\/app\/(\d+)(?:\/[^/]*)?\/?$/,
          fetch: (match) => this.fetchIGDBFromSteam(this.matchGroup(match, 1)),
        },
      ],
    },
    {
      hosts: ['on.kinohub.vip', 'tv.kinohub.vip', 'kinobox.in'],
      routes: [
        {
          pattern: /^\/movie\/(\d+)\/?$/i,
          fetch: (match) => this.fetchKinopoisk(Number(match[1])),
        },
        {
          pattern: /^\/(shikimori|shikimor)\/(\d+)\/?$/i,
          fetch: (match) => this.fetchShikimori(Number(match[2])),
        },
      ],
    },
  ]

  constructor(
    private readonly repo: DrizzleRecordsProvidersRepository,
    private readonly twitch: TwitchService,
  ) {}

  private readonly writtenStatusMessages: Record<RecordStatus, string> = {
    [RecordStatus.DONE]: 'Уже есть в базе со статусом "Готово"',
    [RecordStatus.DROP]: 'Уже есть в базе со статусом "Дроп"',
    [RecordStatus.NOTINTERESTED]: 'Уже есть в базе со статусом "Не интересно"',
    [RecordStatus.PROGRESS]: 'Уже есть в базе со статусом "В процессе"',
    [RecordStatus.QUEUE]: 'Уже есть в очереди',
    [RecordStatus.UNFINISHED]: 'Уже есть в базе со статусом "Нет концовки"',
  }

  private validateExistingRecord(record: RecordDomain) {
    if (record.type === RecordType.SUGGESTION) {
      throw new BadRequestError('Уже есть в советах')
    }
    if (record.type !== RecordType.WRITTEN) return

    throw new BadRequestError(
      record.status == null ? 'Уже есть в базе' : this.writtenStatusMessages[record.status],
    )
  }

  async prepareData(data: { link: string }): Promise<PreparedData> {
    const newRecord = await this.resolveLink(data.link)
    if (!newRecord.title) throw new BadRequestError('Не удалось получить данные из API')

    const foundedRecord = await this.repo.findRecordByLinkAndGenre(newRecord.link, newRecord.genre)

    if (foundedRecord) {
      this.logger.warn(`Found existing record for link=${data.link}`)
      this.validateExistingRecord(foundedRecord)
    }

    return newRecord
  }

  private resolveLink(link: string): Promise<PreparedData> {
    const url = this.parseUrl(link)
    const normalizedHost = this.normalizeHost(url.hostname)

    for (const provider of this.linkProviders) {
      if (!provider.hosts.includes(normalizedHost)) continue

      for (const route of provider.routes) {
        const match = url.pathname.match(route.pattern)
        if (match) return route.fetch(match)
      }
    }
    throw new BadRequestError('Неверный или неподдерживаемый формат ссылки')
  }

  private parseUrl(link: string) {
    try {
      return new URL(link)
    } catch {
      throw new BadRequestError('Неверный или неподдерживаемый формат ссылки')
    }
  }

  private normalizeHost(hostname: string) {
    return hostname.replace(/^www\./i, '')
  }

  private async checkGenrePermission(genre: RecordGenre) {
    const rule = await this.repo.findSuggestionRulesByGenre(genre)
    if (!rule?.permission) {
      throw new BadRequestError(GENRE_PERMISSION_MESSAGES[genre])
    }
  }

  private async fetchShikimori(id: number): Promise<PreparedData> {
    await this.checkGenrePermission(RecordGenre.ANIME)

    const response = await fetch(`https://shikimori.one/api/animes/${id}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      this.logger.warn(`Shikimori API error status=${response.status} id=${id}`)
      throw new BadRequestError(`Не удалось получить данные из API Shikimori: ${response.status}`)
    }

    const anime: unknown = await response.json()
    if (!isShikimoriAnime(anime)) {
      throw new BadRequestError('Не удалось получить данные из API Shikimori')
    }

    return {
      title: anime.russian || anime.name || 'Без названия',
      posterUrl: anime.image?.original ? `https://shikimori.one${anime.image.original}` : '',
      genre: RecordGenre.ANIME,
      link: `https://shikimori.one/animes/${id}`,
    }
  }

  private async fetchKinopoisk(id: number): Promise<PreparedData> {
    const film = await this.kinopoiskGet(`films/${id}`)
    if (!isKinopoiskFilm(film)) {
      throw new BadRequestError('Не удалось получить данные из API Кинопоиска')
    }
    return this.mapKinopoiskFilm(film, id)
  }

  private async fetchFromImdb(imdbId: string): Promise<PreparedData> {
    const data = await this.kinopoiskGet(`films?imdbId=${imdbId}`)
    const film = isRecord(data) && Array.isArray(data.items) ? data.items[0] : undefined
    if (!film) throw new BadRequestError('Фильм не найден в API Кинопоиска по IMDB ID')
    if (!isKinopoiskFilm(film)) {
      throw new BadRequestError('Не удалось получить данные из API Кинопоиска')
    }

    return this.mapKinopoiskFilm(film)
  }

  private async kinopoiskGet(path: string): Promise<unknown> {
    const apiKey = this.getKinopoiskApiKey()
    if (!apiKey) throw new BadRequestError('API ключ для Кинопоиска не настроен')

    const response = await fetch(`https://kinopoiskapiunofficial.tech/api/v2.2/${path}`, {
      headers: {
        accept: 'application/json',
        'X-API-KEY': apiKey,
      },
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      this.logger.warn(`Kinopoisk API error status=${response.status} path=${path}`)
      throw new BadRequestError(`Не удалось получить данные из API Кинопоиска: ${response.status}`)
    }

    return (await response.json()) as unknown
  }

  private async mapKinopoiskFilm(film: KinopoiskFilm, fallbackId?: number): Promise<PreparedData> {
    const genre = await this.mapKinopoiskGenre(film.genres, film.type)
    const path = KINOPOISK_SERIES_TYPES.includes(film.type) ? 'series' : 'film'

    return {
      title: film.nameRu || film.nameEn || film.nameOriginal || 'Без названия',
      posterUrl: film.posterUrl ?? '',
      genre,
      link: `https://www.kinopoisk.ru/${path}/${film.kinopoiskId ?? fallbackId}`,
    }
  }

  private async mapKinopoiskGenre(
    genres: Array<{ genre: string }>,
    type: string,
  ): Promise<RecordGenre> {
    if (!genres?.length) throw new BadRequestError('Не удалось определить жанр из API Кинопоиска')

    if (genres.some((g) => g.genre.toLowerCase() === 'аниме')) {
      await this.checkGenrePermission(RecordGenre.ANIME)
      return RecordGenre.ANIME
    }

    if (genres.some((g) => g.genre.toLowerCase() === 'мультфильм')) {
      await this.checkGenrePermission(RecordGenre.CARTOON)
      return RecordGenre.CARTOON
    }

    return this.mapKinopoiskType(type)
  }

  private async mapKinopoiskType(type: string): Promise<RecordGenre> {
    if (KINOPOISK_SERIES_TYPES.includes(type)) {
      await this.checkGenrePermission(RecordGenre.SERIES)
      return RecordGenre.SERIES
    }
    await this.checkGenrePermission(RecordGenre.MOVIE)
    return RecordGenre.MOVIE
  }

  private async fetchIGDBGame(where: string): Promise<PreparedData> {
    await this.checkGenrePermission(RecordGenre.GAME)

    const clientId = this.getTwitchClientId()
    if (!clientId) throw new BadRequestError('TWITCH_CLIENT_ID не настроен')

    const accessToken = await this.twitch.getAppAccessToken()
    const response = await fetch('https://api.igdb.com/v4/games', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Client-ID': clientId,
        Authorization: `Bearer ${accessToken}`,
      },
      body: `fields name,cover.url,slug; where ${where};`,
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      this.logger.warn(`IGDB API error status=${response.status} where=${where}`)
      throw new BadRequestError(`Не удалось получить данные из API IGDB: ${response.status}`)
    }

    const data: unknown = await response.json()
    const game = Array.isArray(data) ? data[0] : undefined
    if (!game) throw new BadRequestError('Игра не найдена в API IGDB')
    if (!isIgdbGame(game)) throw new BadRequestError('Не удалось получить данные из API IGDB')

    const coverUrl = game.cover?.url
      ? `https:${game.cover.url.replace('t_thumb', 't_cover_big')}`
      : ''
    return {
      title: game.name,
      posterUrl: coverUrl,
      genre: RecordGenre.GAME,
      link: `https://www.igdb.com/games/${game.slug}`,
    }
  }

  private fetchIGDB(id: string) {
    return this.fetchIGDBGame(`slug = "${id}"`)
  }

  async fetchIGDBFromSteam(appId: string) {
    const clientId = this.getTwitchClientId()
    if (!clientId) throw new BadRequestError('TWITCH_CLIENT_ID не настроен')

    const accessToken = await this.twitch.getAppAccessToken()

    const body = `fields game; where uid = "${appId}" & external_game_source = 1; limit 1;`

    const externalResp = await fetch('https://api.igdb.com/v4/external_games', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Client-ID': clientId,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'text/plain; charset=UTF-8',
      },
      body,
      signal: AbortSignal.timeout(10_000),
    })
    if (!externalResp.ok) {
      this.logger.warn(`IGDB external_games API error status=${externalResp.status} appId=${appId}`)
      throw new BadRequestError(
        `Не удалось получить данные external_games IGDB: ${externalResp.status}`,
      )
    }

    const externalData: unknown = await externalResp.json()
    const externalGame = Array.isArray(externalData) ? externalData[0] : undefined
    if (!isRecord(externalGame) || typeof externalGame.game !== 'number') {
      throw new BadRequestError('Игра не найдена в IGDB по Steam ID')
    }

    return this.fetchIGDBGame(`id = ${externalGame.game}`)
  }

  /** Test seam: override to simulate a missing external API key. */
  protected getKinopoiskApiKey(): string | undefined {
    return env.KINOPOISK_API
  }

  /** Test seam: override to simulate a missing Twitch client id. */
  protected getTwitchClientId(): string | undefined {
    return env.TWITCH_CLIENT_ID
  }

  private matchGroup(match: RegExpMatchArray, index: number): string {
    const value = match[index]
    if (value === undefined) throw new BadRequestError('Не удалось разобрать ссылку')
    return value
  }
}
