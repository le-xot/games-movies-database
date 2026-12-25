import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { makeRecordRow } from '@backend/__tests__/helpers/record-fixture'
import { LimitType, RecordGenre, RecordStatus, RecordType } from '@backend/enums'
import { BadRequestError, ForbiddenError, NotFoundError } from '@backend/utils/errors'
import { DrizzleSuggestionRepository } from '../repositories/drizzle-suggestion.repository'
import { SuggestionService } from '../suggestion.service'
import type { LimitDomain } from '@backend/modules/limit/entities/limit.entity'
import type { RecordWithRelations } from '@backend/modules/record/entities/record-domain.entity'

const makeRecord = (overrides?: Partial<RecordWithRelations>): RecordWithRelations =>
  makeRecordRow(overrides)

describe('SuggestionService', () => {
  let service: SuggestionService
  let mockRepo: DrizzleSuggestionRepository
  let mockRecordsProvider: { prepareData: ReturnType<typeof mock> }
  let mockEventEmitter: { emit: ReturnType<typeof mock> }

  beforeEach(() => {
    mockRepo = createMock(DrizzleSuggestionRepository)
    mockRepo.findRuleByGenre = mock(() => Promise.resolve(null))
    mockRecordsProvider = { prepareData: mock(() => {}) }
    mockEventEmitter = { emit: mock(() => {}) }
    service = new SuggestionService(mockRepo, mockRecordsProvider as any, mockEventEmitter as any)
  })

  describe('userSuggest', () => {
    it('creates a suggestion when under the limit and emits event', async () => {
      const limit: LimitDomain = { name: LimitType.SUGGESTION, quantity: 5 }
      const preparedData = {
        title: 'Test Anime',
        posterUrl: 'http://img',
        genre: RecordGenre.ANIME,
      }
      const createdRecord = makeRecord({ id: 42 })

      mockRepo.findLimit = mock(() => Promise.resolve(limit))
      mockRepo.countUserSuggestions = mock(() => Promise.resolve(2))
      mockRecordsProvider.prepareData = mock(() => Promise.resolve(preparedData))
      mockRepo.createSuggestion = mock(() => Promise.resolve(createdRecord))

      const result = await service.userSuggest({
        link: 'https://shikimori.one/animes/1',
        userId: 'user-1',
      })

      expect(mockRepo.findLimit).toHaveBeenCalledWith(LimitType.SUGGESTION)
      expect(mockRepo.countUserSuggestions).toHaveBeenCalledWith('user-1', RecordType.SUGGESTION)
      expect(mockRepo.findRuleByGenre).toHaveBeenCalledWith(RecordGenre.ANIME)
      expect(mockRepo.createSuggestion).toHaveBeenCalledTimes(1)
      expect(result).toEqual({ title: 'Test Anime', genre: RecordGenre.ANIME })
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'update-suggestions',
        expect.objectContaining({ id: 42, action: 'created' }),
      )
    })

    it('rejects suggestions for genres disabled by suggestion_rules', async () => {
      const limit: LimitDomain = { name: LimitType.SUGGESTION, quantity: 5 }
      mockRepo.findLimit = mock(() => Promise.resolve(limit))
      mockRepo.countUserSuggestions = mock(() => Promise.resolve(0))
      mockRecordsProvider.prepareData = mock(() =>
        Promise.resolve({
          title: 'Test Anime',
          posterUrl: 'http://img',
          genre: RecordGenre.ANIME,
          link: 'https://shikimori.one/animes/1',
        }),
      )
      mockRepo.findRuleByGenre = mock(() =>
        Promise.resolve({ genre: RecordGenre.ANIME, permission: false }),
      )

      await expect(
        service.userSuggest({ link: 'https://shikimori.one/animes/1', userId: 'user-1' }),
      ).rejects.toThrow('Прошу пока аниме не советовать')
      expect(mockRepo.createSuggestion).not.toHaveBeenCalled()
    })

    it('throws BadRequestError when suggestion count meets the limit', async () => {
      const limit: LimitDomain = { name: LimitType.SUGGESTION, quantity: 3 }

      mockRepo.findLimit = mock(() => Promise.resolve(limit))
      mockRepo.countUserSuggestions = mock(() => Promise.resolve(3))

      await expect(
        service.userSuggest({ link: 'https://shikimori.one/animes/1', userId: 'user-1' }),
      ).rejects.toThrow(BadRequestError)

      expect(mockRepo.createSuggestion).not.toHaveBeenCalled()
    })

    it('throws BadRequestError when suggestion limit is not configured', async () => {
      mockRepo.findLimit = mock(() => Promise.resolve(null))
      mockRepo.countUserSuggestions = mock(() => Promise.resolve(0))

      await expect(
        service.userSuggest({ link: 'https://shikimori.one/animes/1', userId: 'user-1' }),
      ).rejects.toThrow(BadRequestError)

      expect(mockRepo.createSuggestion).not.toHaveBeenCalled()
    })

    it('persists the canonical link returned by the provider, not the raw input', async () => {
      const limit: LimitDomain = { name: LimitType.SUGGESTION, quantity: 5 }
      const preparedData = {
        title: 'Canonical Movie',
        posterUrl: 'http://img',
        genre: RecordGenre.MOVIE,
        link: 'https://www.kinopoisk.ru/film/123',
      }

      mockRepo.findLimit = mock(() => Promise.resolve(limit))
      mockRepo.countUserSuggestions = mock(() => Promise.resolve(0))
      mockRecordsProvider.prepareData = mock(() => Promise.resolve(preparedData))
      mockRepo.createSuggestion = mock(() =>
        Promise.resolve(makeRecord({ link: preparedData.link })),
      )

      await service.userSuggest({ link: 'https://on.kinohub.vip/movie/123', userId: 'user-1' })

      expect(mockRepo.createSuggestion).toHaveBeenCalledWith(
        expect.objectContaining({ link: 'https://www.kinopoisk.ru/film/123' }),
        'user-1',
        5,
      )
    })
  })

  describe('rules', () => {
    it('returns all genres defaulting missing rules to permission=true', async () => {
      mockRepo.findAllRules = mock(() =>
        Promise.resolve([{ genre: RecordGenre.ANIME, permission: false }]),
      )

      const rules = await service.getRules()

      expect(rules).toHaveLength(Object.values(RecordGenre).length)
      expect(rules.find((rule) => rule.genre === RecordGenre.ANIME)?.permission).toBe(false)
      expect(rules.find((rule) => rule.genre === RecordGenre.GAME)?.permission).toBe(true)
    })

    it('upserts a single genre rule', async () => {
      mockRepo.upsertRule = mock(() =>
        Promise.resolve({ genre: RecordGenre.MOVIE, permission: false }),
      )

      expect(await service.setRule(RecordGenre.MOVIE, false)).toEqual({
        genre: RecordGenre.MOVIE,
        permission: false,
      })
      expect(mockRepo.upsertRule).toHaveBeenCalledWith(RecordGenre.MOVIE, false)
    })
  })

  describe('getSuggestions', () => {
    it('returns suggestions via repository', async () => {
      const suggestions = [makeRecord(), makeRecord({ id: 2 })]
      mockRepo.findSuggestions = mock(() => Promise.resolve(suggestions))

      const result = await service.getSuggestions()

      expect(mockRepo.findSuggestions).toHaveBeenCalledWith({
        types: [RecordType.SUGGESTION, RecordType.WRITTEN],
        statuses: [RecordStatus.QUEUE, RecordStatus.PROGRESS],
      })
      expect(result).toEqual(suggestions)
    })
  })

  describe('deleteUserSuggestion', () => {
    it('deletes the suggestion atomically and emits suggestion and record events', async () => {
      mockRepo.deleteOwnedSuggestion = mock(() =>
        Promise.resolve({ outcome: 'deleted' as const, genre: RecordGenre.ANIME }),
      )

      await service.deleteUserSuggestion(5, 'user-1')

      expect(mockRepo.deleteOwnedSuggestion).toHaveBeenCalledWith(5, 'user-1')
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'update-suggestions',
        expect.objectContaining({ id: 5, action: 'deleted' }),
      )
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'update-records',
        expect.objectContaining({ id: 5, genre: RecordGenre.ANIME, action: 'deleted' }),
      )
    })

    it('throws NotFoundError when suggestion does not exist', async () => {
      mockRepo.deleteOwnedSuggestion = mock(() =>
        Promise.resolve({ outcome: 'not_found' as const }),
      )

      await expect(service.deleteUserSuggestion(99, 'user-1')).rejects.toThrow(NotFoundError)
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })

    it('throws ForbiddenError when userId does not match', async () => {
      mockRepo.deleteOwnedSuggestion = mock(() =>
        Promise.resolve({ outcome: 'forbidden' as const }),
      )

      await expect(service.deleteUserSuggestion(5, 'user-1')).rejects.toThrow(ForbiddenError)
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })

    it('throws BadRequestError when record is not a suggestion', async () => {
      mockRepo.deleteOwnedSuggestion = mock(() =>
        Promise.resolve({ outcome: 'not_suggestion' as const }),
      )

      await expect(service.deleteUserSuggestion(5, 'user-1')).rejects.toThrow(BadRequestError)
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })
  })
})
