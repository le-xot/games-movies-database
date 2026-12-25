import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { BadRequestError, NotFoundError } from '@backend/utils/errors'
import { LikeService } from '../like.service'
import { DrizzleLikeRepository } from '../repositories/drizzle-like.repository'

const makeLike = (overrides?: Partial<{ id: string; userId: string; recordId: number }>) => ({
  id: 'like-1',
  userId: 'user-1',
  recordId: 1,
  createdAt: new Date().toISOString(),
  ...overrides,
})

describe('LikeService', () => {
  let service: LikeService
  let mockRepo: DrizzleLikeRepository
  let mockEventEmitter: { emit: ReturnType<typeof mock> }

  beforeEach(() => {
    mockRepo = createMock(DrizzleLikeRepository)
    mockEventEmitter = { emit: mock(() => {}) }
    service = new LikeService(mockRepo, mockEventEmitter as any)
  })

  describe('createLike', () => {
    it('creates a like when record exists and none exists yet', async () => {
      const like = makeLike()
      mockRepo.recordExists = mock(() => Promise.resolve(true))
      mockRepo.create = mock(() => Promise.resolve(like))

      const result = await service.createLike('user-1', 1)

      expect(mockRepo.recordExists).toHaveBeenCalledWith(1)
      expect(mockRepo.create).toHaveBeenCalledWith('user-1', 1)
      expect(result).toEqual(like)
    })

    it('emits update-likes event with action created', async () => {
      const like = makeLike()
      mockRepo.recordExists = mock(() => Promise.resolve(true))
      mockRepo.create = mock(() => Promise.resolve(like))

      await service.createLike('user-1', 1)

      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'update-likes',
        expect.objectContaining({
          userId: 'user-1',
          recordId: 1,
          action: 'created',
        }),
      )
    })

    it('throws NotFoundError if record does not exist', async () => {
      mockRepo.recordExists = mock(() => Promise.resolve(false))

      await expect(service.createLike('user-1', 999_999)).rejects.toThrow(NotFoundError)
      expect(mockRepo.create).not.toHaveBeenCalled()
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })

    it('throws BadRequestError if like already exists (conflict)', async () => {
      mockRepo.recordExists = mock(() => Promise.resolve(true))
      mockRepo.create = mock(() => Promise.resolve(null))

      await expect(service.createLike('user-1', 1)).rejects.toThrow(BadRequestError)
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })
  })

  describe('deleteLike', () => {
    it('deletes a like and emits event', async () => {
      mockRepo.deleteByUserAndRecord = mock(() => Promise.resolve(1))

      await service.deleteLike('user-1', 1)

      expect(mockRepo.deleteByUserAndRecord).toHaveBeenCalledWith('user-1', 1)
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'update-likes',
        expect.objectContaining({
          userId: 'user-1',
          recordId: 1,
          action: 'deleted',
        }),
      )
    })

    it('throws NotFoundError if nothing was deleted', async () => {
      mockRepo.deleteByUserAndRecord = mock(() => Promise.resolve(0))

      await expect(service.deleteLike('user-1', 1)).rejects.toThrow(NotFoundError)
      expect(mockEventEmitter.emit).not.toHaveBeenCalled()
    })
  })
})
