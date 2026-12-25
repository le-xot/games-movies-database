import { RecordGenre, RecordStatus, RecordType } from '@gmdb/contract'
import { BadGatewayError, BadRequestError } from '@backend/utils/errors'
import { fetchJson, HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import { isRecord } from '@backend/utils/type-guards'
import type { DrizzleRecordsProvidersRepository } from './repositories/drizzle-records-providers.repository'
import type { RecordDomain } from '@backend/modules/record/record.types'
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

interface LinkRoute {
  pattern: RegExp
  fetch: (match: RegExpMatchArray) => Promise<PreparedData>
}

interface LinkProvider {
  hosts: string[]
  routes: LinkRoute[]
}

export interface RecordsProvidersConfig {
  kinopoiskApiKey?: string | undefined
  twitchClientId?: string | undefined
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
    private readonly config: RecordsProvidersConfig = {},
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

  private async fetchShikimori(id: number): Promise<PreparedData> {
    let anime: unknown
    try {
      anime = await fetchJson(`https://shikimori.one/api/animes/${id}`, {
        headers: { Accept: 'application/json' },
        timeoutMs: 10_000,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        if (!error.isNetworkError && !error.isInvalidJson && error.status !== null) {
          this.logger.warn(`Shikimori API error status=${error.status} id=${id}`)
          throw new BadRequestError(`Не удалось получить данные из API Shikimori: ${error.status}`)
        }
        this.logger.warn(`Shikimori API request failed id=${id}: ${error.message}`)
      }
      throw new BadGatewayError('Не удалось подключиться к API Shikimori')
    }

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

    try {
      return await fetchJson(`https://kinopoiskapiunofficial.tech/api/v2.2/${path}`, {
        headers: {
          accept: 'application/json',
          'X-API-KEY': apiKey,
        },
        timeoutMs: 10_000,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        if (!error.isNetworkError && !error.isInvalidJson && error.status !== null) {
          this.logger.warn(`Kinopoisk API error status=${error.status} path=${path}`)
          throw new BadRequestError(`Не удалось получить данные из API Кинопоиска: ${error.status}`)
        }
        this.logger.warn(`Kinopoisk API request failed path=${path}: ${error.message}`)
      }
      throw new BadGatewayError('Не удалось подключиться к API Кинопоиска')
    }
  }

  private mapKinopoiskFilm(film: KinopoiskFilm, fallbackId?: number): PreparedData {
    const genre = this.mapKinopoiskGenre(film.genres, film.type)
    const path = KINOPOISK_SERIES_TYPES.includes(film.type) ? 'series' : 'film'

    return {
      title: film.nameRu || film.nameEn || film.nameOriginal || 'Без названия',
      posterUrl: film.posterUrl ?? '',
      genre,
      link: `https://www.kinopoisk.ru/${path}/${film.kinopoiskId ?? fallbackId}`,
    }
  }

  private mapKinopoiskGenre(genres: Array<{ genre: string }>, type: string): RecordGenre {
    if (!genres?.length) throw new BadRequestError('Не удалось определить жанр из API Кинопоиска')

    if (genres.some((g) => g.genre.toLowerCase() === 'аниме')) {
      return RecordGenre.ANIME
    }

    if (genres.some((g) => g.genre.toLowerCase() === 'мультфильм')) {
      return RecordGenre.CARTOON
    }

    return this.mapKinopoiskType(type)
  }

  private mapKinopoiskType(type: string): RecordGenre {
    if (KINOPOISK_SERIES_TYPES.includes(type)) {
      return RecordGenre.SERIES
    }
    return RecordGenre.MOVIE
  }

  private async fetchIGDBGame(where: string): Promise<PreparedData> {
    const clientId = this.getTwitchClientId()
    if (!clientId) throw new BadRequestError('TWITCH_CLIENT_ID не настроен')

    const accessToken = await this.twitch.getAppAccessToken()
    let data: unknown
    try {
      data = await fetchJson('https://api.igdb.com/v4/games', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Client-ID': clientId,
          Authorization: `Bearer ${accessToken}`,
        },
        body: `fields name,cover.url,slug; where ${where};`,
        timeoutMs: 10_000,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        if (!error.isNetworkError && !error.isInvalidJson && error.status !== null) {
          this.logger.warn(`IGDB API error status=${error.status} where=${where}`)
          throw new BadRequestError(`Не удалось получить данные из API IGDB: ${error.status}`)
        }
        this.logger.warn(`IGDB API request failed where=${where}: ${error.message}`)
      }
      throw new BadGatewayError('Не удалось подключиться к API IGDB')
    }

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
    if (!/^\d+$/.test(appId)) {
      throw new BadRequestError('Некорректный Steam App ID')
    }

    const clientId = this.getTwitchClientId()
    if (!clientId) throw new BadRequestError('TWITCH_CLIENT_ID не настроен')

    const accessToken = await this.twitch.getAppAccessToken()

    const body = `fields game; where uid = "${appId}" & external_game_source = 1; limit 1;`

    let externalData: unknown
    try {
      externalData = await fetchJson('https://api.igdb.com/v4/external_games', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Client-ID': clientId,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'text/plain; charset=UTF-8',
        },
        body,
        timeoutMs: 10_000,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        if (!error.isNetworkError && !error.isInvalidJson && error.status !== null) {
          this.logger.warn(`IGDB external_games API error status=${error.status} appId=${appId}`)
          throw new BadRequestError(
            `Не удалось получить данные external_games IGDB: ${error.status}`,
          )
        }
        this.logger.warn(`IGDB external_games request failed appId=${appId}: ${error.message}`)
      }
      throw new BadGatewayError('Не удалось подключиться к API IGDB')
    }

    const externalGame = Array.isArray(externalData) ? externalData[0] : undefined
    if (!isRecord(externalGame) || typeof externalGame.game !== 'number') {
      throw new BadRequestError('Игра не найдена в IGDB по Steam ID')
    }

    return this.fetchIGDBGame(`id = ${externalGame.game}`)
  }

  /** Test seam: override to simulate a missing external API key. */
  protected getKinopoiskApiKey(): string | undefined {
    return this.config.kinopoiskApiKey
  }

  /** Test seam: override to simulate a missing Twitch client id. */
  protected getTwitchClientId(): string | undefined {
    return this.config.twitchClientId
  }

  private matchGroup(match: RegExpMatchArray, index: number): string {
    const value = match[index]
    if (value === undefined) throw new BadRequestError('Не удалось разобрать ссылку')
    return value
  }
}
