import { LimitType, RecordStatus, RecordType } from '@backend/enums'
import { WsEvents, emitWs } from '@backend/modules/websocket/websocket.events'
import { BadRequestError, ForbiddenError, NotFoundError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import type { RecordGenre } from '@backend/enums'
import type { RecordsProvidersService } from '@backend/modules/records-providers/records-providers.service'
import type { DrizzleSuggestionRepository } from '@backend/modules/suggestion/repositories/drizzle-suggestion.repository'
import type { DomainEvents } from '@backend/utils/domain-events'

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

  async deleteUserSuggestion(id: number, userId: string): Promise<void> {
    const suggestion = await this.suggestionRepository.findSuggestionById(id)

    if (!suggestion) {
      throw new NotFoundError('Предложение не найдено')
    }

    const owner = await this.suggestionRepository.findSuggestionOwner(id)
    if (!owner || owner.userId !== userId) {
      throw new ForbiddenError('Вы можете удалять только свои предложения')
    }

    if (suggestion.type !== RecordType.SUGGESTION) {
      throw new BadRequestError('Запись не является предложением')
    }

    await this.suggestionRepository.deleteSuggestion(id)

    emitWs(this.eventEmitter, WsEvents.UPDATE_SUGGESTIONS, {
      id,
      action: 'deleted',
    })
    this.logger.log(`Suggestion deleted id=${id} userId=${userId}`)
  }
}
