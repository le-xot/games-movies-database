import { RecordGenre, RecordStatus, RecordType, WsEvents } from '@gmdb/contract'
import { emitWs, type DomainEvents } from '@backend/utils/domain-events'
import { fetchJson, HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import { isRecord } from '@backend/utils/type-guards'
import type { SteamGame, SteamImportGame } from './steam.types'
import type { RecordWithRelations } from '@backend/modules/record/record.types'
import type { DrizzleRecordRepository } from '@backend/modules/record/repositories/drizzle-record.repository'
import type { RecordsProvidersService } from '@backend/modules/records-providers/records-providers.service'

export class SteamService {
  private readonly logger = new Logger(SteamService.name)

  constructor(
    private readonly recordsProvidersService: RecordsProvidersService,
    private readonly recordRepository: DrizzleRecordRepository,
    private readonly eventEmitter: DomainEvents,
    private readonly config: { apiKey?: string | undefined; steamId?: string | undefined } = {},
  ) {}

  async getOwnedGames(): Promise<SteamGame[]> {
    const apiKey = this.config.apiKey
    const steamId = this.config.steamId
    if (!apiKey || !steamId) {
      this.logger.warn('STEAM_API_KEY or STEAM_ID not configured')
      return []
    }

    const url = new URL('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/')
    url.searchParams.set('key', apiKey)
    url.searchParams.set('steamid', steamId)
    url.searchParams.set('include_appinfo', '1')
    url.searchParams.set('include_played_free_games', '1')
    url.searchParams.set('format', 'json')

    let data: unknown
    try {
      data = await fetchJson(url, { timeoutMs: 10_000 })
    } catch (error) {
      if (error instanceof HttpRequestError && error.status !== null && !error.isInvalidJson) {
        this.logger.error(`Steam API error: ${error.status}`)
      } else {
        this.logger.error(`Steam API request failed: ${String(error)}`)
      }
      return []
    }

    if (!isRecord(data) || !isRecord(data.response) || !Array.isArray(data.response.games)) {
      this.logger.warn('Steam API returned unexpected owned games payload')
      return []
    }

    const games: SteamGame[] = []
    for (const game of data.response.games) {
      if (!isRecord(game) || typeof game.appid !== 'number') continue
      const iconHash = typeof game.img_icon_url === 'string' ? game.img_icon_url : ''
      games.push({
        appid: game.appid,
        name:
          typeof game.name === 'string' && game.name.trim().length > 0
            ? game.name
            : `App ${game.appid}`,
        playtime_forever: typeof game.playtime_forever === 'number' ? game.playtime_forever : 0,
        header_image: `https://cdn.akamai.steamstatic.com/steam/apps/${game.appid}/header.jpg`,
        img_icon_url: iconHash
          ? `https://media.steampowered.com/steamcommunity/public/images/apps/${game.appid}/${iconHash}.jpg`
          : '',
      })
    }

    return games
  }

  async getGamesWithDuplicates(): Promise<{ games: SteamGame[]; existingAppIds: string[] }> {
    const [games, existing] = await Promise.all([this.getOwnedGames(), this.findDuplicateGames()])

    return {
      games,
      existingAppIds: games
        .filter((game) => this.isDuplicate(game, existing))
        .map((game) => String(game.appid)),
    }
  }

  async findDuplicateGames(): Promise<RecordWithRelations[]> {
    return await this.recordRepository.findAll(
      { genre: RecordGenre.GAME },
      {},
      { skip: 0, take: 10000 },
    )
  }

  isDuplicate(
    game: { appid: number; name: string },
    existingGames: RecordWithRelations[],
  ): boolean {
    return this.matchesExisting({ appId: game.appid, name: game.name }, existingGames)
  }

  private matchesExisting(
    game: { appId: number; name?: string },
    existingGames: RecordWithRelations[],
  ): boolean {
    const appIdStr = String(game.appId)
    const steamLink = `store.steampowered.com/app/${game.appId}`
    const normalizedName = game.name?.toLowerCase().trim()

    return existingGames.some((record) => {
      const extra = record.extra
      if (extra?.steamAppId === appIdStr) return true
      if (record.link.includes(steamLink)) return true
      if (normalizedName && record.title.toLowerCase().trim() === normalizedName) return true
      return false
    })
  }

  async importGames(
    games: SteamImportGame[],
    userId: string,
  ): Promise<{ created: RecordWithRelations[]; failed: { appId: number; reason: string }[] }> {
    const existingGames = await this.findDuplicateGames()
    const importedAppIds = new Set<string>()
    const created: RecordWithRelations[] = []
    const failed: { appId: number; reason: string }[] = []

    for (const game of games) {
      const appIdStr = String(game.appId)

      if (
        importedAppIds.has(appIdStr) ||
        this.matchesExisting({ appId: game.appId }, existingGames)
      ) {
        failed.push({ appId: game.appId, reason: 'Already exists in database' })
        continue
      }

      try {
        let title: string
        let posterUrl: string
        let link: string

        try {
          const igdbData = await this.recordsProvidersService.fetchIGDBFromSteam(appIdStr)
          title = igdbData.title
          posterUrl = igdbData.posterUrl
          link = igdbData.link
        } catch {
          this.logger.warn(`IGDB fallback for Steam app ${game.appId}`)
          const steamGame = await this.getGameDetails(game.appId)
          title = steamGame?.name ?? `Game ${game.appId}`
          posterUrl = steamGame?.header_image ?? ''
          link = `https://store.steampowered.com/app/${game.appId}`
        }

        if (this.matchesExisting({ appId: game.appId, name: title }, existingGames)) {
          failed.push({ appId: game.appId, reason: 'Already exists in database' })
          continue
        }

        const savedRecord = await this.recordRepository.create({
          title,
          posterUrl,
          link,
          genre: RecordGenre.GAME,
          type: RecordType.WRITTEN,
          status: game.status,
          grade: game.grade ?? null,
          extra: { steamAppId: appIdStr },
        })

        importedAppIds.add(appIdStr)
        existingGames.push(savedRecord)

        emitWs(this.eventEmitter, WsEvents.UPDATE_RECORDS, {
          genre: savedRecord.genre ?? undefined,
          id: savedRecord.id,
          action: 'created',
        })
        if (
          savedRecord.status === RecordStatus.QUEUE ||
          savedRecord.status === RecordStatus.PROGRESS
        ) {
          emitWs(this.eventEmitter, WsEvents.UPDATE_QUEUE, {
            id: savedRecord.id,
            action: 'created',
          })
        }

        created.push(savedRecord)
      } catch (error) {
        this.logger.error(`Failed to import Steam app ${game.appId}: ${String(error)}`)
        failed.push({
          appId: game.appId,
          reason: error instanceof Error ? error.message : 'Failed to import game',
        })
      }
    }

    this.logger.log(
      `Steam import finished userId=${userId} created=${created.length} failed=${failed.length}`,
    )
    return { created, failed }
  }

  private async getGameDetails(
    appId: number,
  ): Promise<{ name: string; header_image: string } | null> {
    try {
      const data = await fetchJson(
        `https://store.steampowered.com/api/appdetails?appids=${appId}`,
        { timeoutMs: 10_000 },
      )
      if (!isRecord(data)) return null
      const app = data[String(appId)]
      if (!isRecord(app) || app.success !== true || !isRecord(app.data)) return null
      if (typeof app.data.name !== 'string' || typeof app.data.header_image !== 'string') {
        return null
      }
      return { name: app.data.name, header_image: app.data.header_image }
    } catch {
      return null
    }
  }
}
