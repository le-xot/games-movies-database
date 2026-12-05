import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { LimitType } from '@backend/enums'
import { LimitService } from '../limit.service'
import { DrizzleLimitRepository } from '../repositories/drizzle-limit.repository'

describe('LimitService', () => {
  let service: LimitService
  let mockRepo: DrizzleLimitRepository

  beforeEach(() => {
    mockRepo = createMock(DrizzleLimitRepository)
    service = new LimitService(mockRepo)
  })

  it('getLimits calls repository.findAll', async () => {
    const mockResult = [{ name: LimitType.SUGGESTION, quantity: 5 }]
    const findAll = mock(() =>
      Promise.resolve(mockResult),
    ) as unknown as DrizzleLimitRepository['findAll']
    mockRepo.findAll = findAll

    const result = await service.getLimits()

    expect(result).toEqual(mockResult)
    expect(findAll).toHaveBeenCalledTimes(1)
  })

  it('changeLimit calls repository.upsert with correct params', async () => {
    const mockResult = { name: LimitType.SUGGESTION, quantity: 5 }
    const upsert = mock(() =>
      Promise.resolve(mockResult),
    ) as unknown as DrizzleLimitRepository['upsert']
    mockRepo.upsert = upsert

    const result = await service.changeLimit({ name: LimitType.SUGGESTION, quantity: 5 })

    expect(result).toEqual(mockResult)
    expect(upsert).toHaveBeenCalledWith(LimitType.SUGGESTION, 5)
  })
})
