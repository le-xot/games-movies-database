import { WsEvents } from '@gmdb/contract'
import { emptyFriendsCounts } from '@backend/modules/rating/rating.types'
import { emitWs, type DomainEvents } from '@backend/utils/domain-events'
import { NotFoundError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import type { DrizzleRatingRepository } from './repositories/drizzle-rating.repository'
import type { FriendsCounts } from '@backend/modules/rating/rating.types'
import type { RecordGrade } from '@gmdb/contract'

export class RatingService {
  private readonly logger = new Logger(RatingService.name)

  constructor(
    private readonly ratingRepository: DrizzleRatingRepository,
    private readonly eventEmitter: DomainEvents,
  ) {}

  async rate(userId: string, recordId: number, grade: RecordGrade) {
    if (!(await this.ratingRepository.recordExists(recordId))) {
      throw new NotFoundError('Record not found')
    }

    const existing = await this.ratingRepository.findByUserAndRecord(userId, recordId)
    const rating = await this.ratingRepository.upsert(userId, recordId, grade)
    emitWs(this.eventEmitter, WsEvents.UPDATE_RATINGS, {
      recordId,
      userId,
      grade,
      action: existing ? 'updated' : 'created',
    })
    this.logger.debug(`Rating saved userId=${userId} recordId=${recordId} grade=${grade}`)
    return rating
  }

  async unrate(userId: string, recordId: number) {
    const deletedCount = await this.ratingRepository.deleteByUserAndRecord(userId, recordId)

    if (deletedCount === 0) {
      throw new NotFoundError('Оценка не найдена')
    }

    emitWs(this.eventEmitter, WsEvents.UPDATE_RATINGS, {
      recordId,
      userId,
      grade: null,
      action: 'deleted',
    })
    this.logger.debug(`Rating removed userId=${userId} recordId=${recordId}`)
  }

  async getUserRatings(
    viewerId: string | undefined,
    profileUserId: string,
    page: number = 1,
    limit: number = 10,
    grades?: RecordGrade[],
  ) {
    const profile = await this.ratingRepository.findUserBrief(profileUserId)
    if (!profile) {
      throw new NotFoundError('User not found')
    }

    const skip = (page - 1) * limit
    const [total, rows] = await Promise.all([
      this.ratingRepository.countByUser(profileUserId, grades),
      this.ratingRepository.findByUserWithRecords(profileUserId, grades, skip, limit),
    ])

    const ids = rows.map((row) => row.record.id)
    const [aggregates, myGrades] = await Promise.all([
      this.ratingRepository.aggregateByRecords(ids),
      viewerId
        ? this.ratingRepository.findMyGrades(viewerId, ids)
        : Promise.resolve(new Map<number, RecordGrade>()),
    ])

    const items = rows.map(({ rating, record }) => {
      const aggregate = aggregates.get(record.id)
      return {
        ...record,
        friendsCounts: aggregate?.counts ?? emptyFriendsCounts(),
        friendsTotal: aggregate?.total ?? 0,
        friendsTop: aggregate?.top ?? null,
        myGrade: myGrades.get(record.id) ?? null,
        userGrade: rating.grade,
        userLogin: profile.login,
      }
    })

    return { items, total }
  }

  async getFriends(): Promise<
    Array<{
      userId: string
      login: string
      profileImageUrl: string
      avatarFrameId: string | null
      counts: FriendsCounts
      total: number
    }>
  > {
    const members = await this.ratingRepository.getFriendsOverview()
    return members
      .map((member) => ({
        ...member,
        total:
          member.counts.DISLIKE + member.counts.BEER + member.counts.LIKE + member.counts.RECOMMEND,
      }))
      .sort(
        (a, b) =>
          b.total - a.total ||
          a.login.localeCompare(b.login, 'ru') ||
          a.userId.localeCompare(b.userId),
      )
  }
}
