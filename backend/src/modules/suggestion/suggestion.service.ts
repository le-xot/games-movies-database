import { LimitType, RecordGenre, RecordStatus, RecordType } from '@backend/enums'
import { WsEvents, emitWs } from '@backend/modules/websocket/websocket.events'
import { BadRequestError, ForbiddenError, NotFoundError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import type { RecordsProvidersService } from '@backend/modules/records-providers/records-providers.service'
import type { SuggestionRulesDomain } from '@backend/modules/suggestion/entities/suggestion-rules.entity'
import type { DrizzleSuggestionRepository } from '@backend/modules/suggestion/repositories/drizzle-suggestion.repository'
import type { DomainEvents } from '@backend/utils/domain-events'

const GENRE_PERMISSION_MESSAGES: Record<RecordGenre, string> = {
  [RecordGenre.ANIME]: 'Прошу пока аниме не советовать',
  [RecordGenre.CARTOON]: 'Прошу пока мультфильмы не советовать',
  [RecordGenre.SERIES]: 'Прошу пока сериалы не советовать',
  [RecordGenre.MOVIE]: 'Прошу пока фильмы не советовать',
  [RecordGenre.GAME]: 'Прошу пока игры не советовать',
}

export class SuggestionService {
  private readonly logger = new Logger(SuggestionService.name)
  constructor(
    private readonly suggestionRepository: DrizzleSuggestionRepository,
    private recordsProviderService: RecordsProvidersService,
    private readonly eventEmitter: DomainEvents,
  ) {}

  async userSuggest(data: {
    link: string
    userId: string
  }): Promise<{ title: string; genre: RecordGenre }> {
    const limit = await this.suggestionRepository.findLimit(LimitType.SUGGESTION)
    if (!limit) {
      throw new BadRequestError('Лимит предложений не настроен')
    }

    const suggestionsCount = await this.suggestionRepository.countUserSuggestions(
      data.userId,
      RecordType.SUGGESTION,
    )

    if (suggestionsCount >= limit.quantity) {
      throw new BadRequestError('Достигнут лимит предложений')
    }

    const preparedData = await this.recordsProviderService.prepareData({
      link: data.link,
    })

    const rule = await this.suggestionRepository.findRuleByGenre(preparedData.genre)
    if (rule && !rule.permission) {
      throw new BadRequestError(GENRE_PERMISSION_MESSAGES[preparedData.genre])
    }

    const createdRecord = await this.suggestionRepository.createSuggestion(
      {
        title: preparedData.title,
        posterUrl: preparedData.posterUrl,
        genre: preparedData.genre,
        link: preparedData.link,
      },
      data.userId,
      limit.quantity,
    )

    emitWs(this.eventEmitter, WsEvents.UPDATE_SUGGESTIONS, {
      id: createdRecord.id,
      action: 'created',
    })
    this.logger.log(
      `Suggestion created id=${createdRecord.id} userId=${data.userId} title=${preparedData.title} genre=${preparedData.genre}`,
    )
    return {
      title: preparedData.title,
      genre: preparedData.genre,
    }
  }

  getSuggestions() {
    return this.suggestionRepository.findSuggestions({
      types: [RecordType.SUGGESTION, RecordType.WRITTEN],
      statuses: [RecordStatus.QUEUE, RecordStatus.PROGRESS],
    })
  }

  async getRules(): Promise<SuggestionRulesDomain[]> {
    const rows = await this.suggestionRepository.findAllRules()
    const map = new Map(rows.map((row) => [row.genre, row.permission]))
    return Object.values(RecordGenre).map((genre) => ({
      genre,
      permission: map.get(genre) ?? true,
    }))
  }

  async setRule(genre: RecordGenre, permission: boolean): Promise<SuggestionRulesDomain> {
    const updated = await this.suggestionRepository.upsertRule(genre, permission)
    this.logger.log(`Suggestion rule updated genre=${genre} permission=${String(permission)}`)
    return updated
  }

  async deleteUserSuggestion(id: number, userId: string): Promise<void> {
    const result = await this.suggestionRepository.deleteOwnedSuggestion(id, userId)

    if (result.outcome === 'not_found') {
      throw new NotFoundError('Предложение не найдено')
    }
    if (result.outcome === 'forbidden') {
      throw new ForbiddenError('Вы можете удалять только свои предложения')
    }
    if (result.outcome === 'not_suggestion') {
      throw new BadRequestError('Запись не является предложением')
    }

    emitWs(this.eventEmitter, WsEvents.UPDATE_SUGGESTIONS, {
      id,
      action: 'deleted',
    })
    emitWs(this.eventEmitter, WsEvents.UPDATE_RECORDS, {
      id,
      genre: result.genre ?? undefined,
      action: 'deleted',
    })
    this.logger.log(`Suggestion deleted id=${id} userId=${userId}`)
  }
}
