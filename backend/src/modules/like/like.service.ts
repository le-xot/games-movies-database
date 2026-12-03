import { WsEvents, emitWs } from '@backend/modules/websocket/websocket.events'
import { DomainEvents } from '@backend/utils/domain-events'
import { BadRequestError, NotFoundError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import { DrizzleLikeRepository } from './repositories/drizzle-like.repository'

export class LikeService {
  private readonly logger = new Logger(LikeService.name)
  constructor(
    private readonly likeRepository: DrizzleLikeRepository,
    private readonly eventEmitter: DomainEvents,
  ) {}

  async createLike(userId: string, recordId: number) {
    this.logger.log(`Creating like userId=${userId} recordId=${recordId}`)
    if (!(await this.likeRepository.recordExists(recordId))) {
      throw new NotFoundError('Record not found')
    }

    const createdLike = await this.likeRepository.create(userId, recordId)
    if (!createdLike) {
      throw new BadRequestError('Вы уже поставили лайк этой записи')
    }

    emitWs(this.eventEmitter, WsEvents.UPDATE_LIKES, {
      recordId,
      userId,
      action: 'created',
    })
    this.logger.log(`Like created id=${createdLike.id}`)
    return createdLike
  }

  async deleteLike(userId: string, recordId: number) {
    this.logger.log(`Deleting like userId=${userId} recordId=${recordId}`)
    const deletedCount = await this.likeRepository.deleteByUserAndRecord(userId, recordId)

    if (deletedCount === 0) {
      throw new NotFoundError('Лайк не найден')
    }

    emitWs(this.eventEmitter, WsEvents.UPDATE_LIKES, {
      recordId,
      userId,
      action: 'deleted',
    })
    this.logger.log(`Like deleted count=${deletedCount}`)
  }

  async getLikesByRecordId(recordId: number) {
    const likes = await this.likeRepository.findByRecord(recordId)
    return { likes, total: likes.length }
  }

  async getLikesByUserId(userId: string) {
    const likes = await this.likeRepository.findByUser(userId)
    return { likes, total: likes.length }
  }

  async getLikes(page: number = 1, limit: number = 10) {
    const skip = (page - 1) * limit

    const total = await this.likeRepository.countAll()
    const likes = await this.likeRepository.findMany(skip, limit)

    return { likes, total }
  }
}
