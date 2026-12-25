import { Buffer } from 'node:buffer'
import { RecordStatus, RecordType } from '@backend/enums'
import { ImgVariant } from '@backend/modules/img/img-variant'
import { emptyFriendsCounts } from '@backend/modules/rating/entities/rating-domain.entity'
import {
  WsEvents,
  emitWs,
  type UpdateQueuePayload,
  type UpdateRecordsPayload,
  type UpdateSuggestionsPayload,
} from '@backend/modules/websocket/websocket.events'
import { NotFoundError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import type { RecordGenre, RecordGrade } from '@backend/enums'
import type { ImgService } from '@backend/modules/img/img.service'
import type { DrizzleRatingRepository } from '@backend/modules/rating/repositories/drizzle-rating.repository'
import type {
  CreateRecordFromLinkInput,
  RecordWithFriends,
  RecordWithRelations,
  UpdateRecordData,
} from '@backend/modules/record/entities/record-domain.entity'
import type { DrizzleRecordRepository } from '@backend/modules/record/repositories/drizzle-record.repository'
import type { RecordsProvidersService } from '@backend/modules/records-providers/records-providers.service'
import type { DomainEvents } from '@backend/utils/domain-events'

export class RecordService {
  private readonly logger = new Logger(RecordService.name)

  constructor(
    private readonly recordRepository: DrizzleRecordRepository,
    private readonly recordsProviderService: RecordsProvidersService,
    private readonly eventEmitter: DomainEvents,
    private readonly imgService: ImgService,
    private readonly ratingRepository: DrizzleRatingRepository,
  ) {}

  private async attachFriends(
    rows: RecordWithRelations[],
    userId?: string,
  ): Promise<RecordWithFriends[]> {
    const ids = rows.map((row) => row.id)
    const [aggregates, myGrades] = await Promise.all([
      this.ratingRepository.aggregateByRecords(ids),
      userId
        ? this.ratingRepository.findMyGrades(userId, ids)
        : Promise.resolve(new Map<number, RecordGrade>()),
    ])
    return rows.map((row) => {
      const aggregate = aggregates.get(row.id)
      return {
        ...row,
        friendsCounts: aggregate?.counts ?? emptyFriendsCounts(),
        friendsTotal: aggregate?.total ?? 0,
        friendsTop: aggregate?.top ?? null,
        myGrade: myGrades.get(row.id) ?? null,
      }
    })
  }

  private isInQueue(record: { type: RecordType | null; status: RecordStatus | null }): boolean {
    return (
      record.type === RecordType.WRITTEN &&
      (record.status === RecordStatus.QUEUE || record.status === RecordStatus.PROGRESS)
    )
  }

  private async attachFriendsSingle(
    record: RecordWithRelations,
    userId?: string,
  ): Promise<RecordWithFriends> {
    const [attached] = await this.attachFriends([record], userId)
    if (!attached) throw new NotFoundError('Record not found')
    return attached
  }

  private emitQueueEvent(id: number, action: UpdateQueuePayload['action']) {
    emitWs(this.eventEmitter, WsEvents.UPDATE_QUEUE, { id, action })
  }

  private emitSuggestionsEvent(id: number, action: UpdateSuggestionsPayload['action']) {
    emitWs(this.eventEmitter, WsEvents.UPDATE_SUGGESTIONS, { id, action })
  }

  private emitRecordsEvent(
    id: number,
    genre: RecordGenre | null | undefined,
    action: UpdateRecordsPayload['action'],
  ) {
    emitWs(this.eventEmitter, WsEvents.UPDATE_RECORDS, { genre: genre ?? undefined, id, action })
  }

  async createRecordFromLink(data: CreateRecordFromLinkInput): Promise<RecordWithFriends> {
    const preparedData = await this.recordsProviderService.prepareData({
      link: data.link,
    })

    const createdData = await this.recordRepository.create({
      ...preparedData,
      status: data.status || RecordStatus.QUEUE,
      type: data.type || RecordType.WRITTEN,
    })

    if (this.isInQueue(createdData)) this.emitQueueEvent(createdData.id, 'created')
    if (createdData.type === RecordType.SUGGESTION)
      this.emitSuggestionsEvent(createdData.id, 'created')
    this.emitRecordsEvent(createdData.id, createdData.genre, 'created')
    this.logger.log(
      `Record created id=${createdData.id} type=${createdData.type} status=${createdData.status}`,
    )
    return await this.attachFriendsSingle(createdData)
  }

  async patchRecord(id: number, data: UpdateRecordData): Promise<RecordWithFriends> {
    const foundedRecord = await this.recordRepository.findById(id)
    if (!foundedRecord) {
      throw new NotFoundError('Record not found')
    }
    const updatedRecord = await this.recordRepository.update(id, data)

    if (
      foundedRecord.type === RecordType.SUGGESTION &&
      updatedRecord.type !== RecordType.SUGGESTION
    ) {
      this.emitSuggestionsEvent(updatedRecord.id, 'updated')
    }

    if (this.isInQueue(foundedRecord) || this.isInQueue(updatedRecord)) {
      this.emitQueueEvent(updatedRecord.id, 'updated')
    }

    this.emitRecordsEvent(updatedRecord.id, updatedRecord.genre, 'updated')
    this.logger.log(`Record patched id=${id}`)
    return await this.attachFriendsSingle(updatedRecord)
  }

  async updatePoster(id: number, url: string): Promise<RecordWithFriends> {
    const record = await this.recordRepository.findById(id)
    if (!record) {
      throw new NotFoundError('Record not found')
    }

    const urlBase64 = Buffer.from(url, 'utf8').toString('base64')
    await this.imgService.getImageContent(urlBase64, ImgVariant.POSTER, { trustedCaller: true })

    const updatedRecord = await this.recordRepository.update(id, { posterUrl: url })

    this.emitRecordsEvent(updatedRecord.id, updatedRecord.genre, 'updated')

    this.logger.log(`Poster updated for record id=${id}`)
    return await this.attachFriendsSingle(updatedRecord)
  }

  async deleteRecord(id: number): Promise<void> {
    const foundedRecord = await this.recordRepository.findById(id)

    if (!foundedRecord) {
      throw new NotFoundError('Record not found')
    }

    await this.recordRepository.delete(id)

    if (foundedRecord.type === RecordType.SUGGESTION) {
      this.emitSuggestionsEvent(foundedRecord.id, 'deleted')
    }

    if (this.isInQueue(foundedRecord)) {
      this.emitQueueEvent(foundedRecord.id, 'deleted')
    }
    this.emitRecordsEvent(foundedRecord.id, foundedRecord.genre, 'deleted')
    this.logger.log(`Record deleted id=${id}`)
  }

  async getAllRecords(
    page: number = 1,
    limit: number = 10,
    filters?: {
      search?: string
      status?: RecordStatus[]
      type?: RecordType
      grade?: RecordGrade[]
      genre?: RecordGenre
    },
    orderBy?: 'title' | 'id',
    direction?: 'asc' | 'desc',
    userId?: string,
  ): Promise<{ records: RecordWithFriends[]; total: number }> {
    const skip = (page - 1) * limit
    const filterOptions = {
      search: filters?.search,
      status: filters?.status,
      type: filters?.type,
      grade: filters?.grade,
      genre: filters?.genre,
    }
    const sortOptions = { orderBy, direction }

    const [total, records] = await Promise.all([
      this.recordRepository.count(filterOptions),
      this.recordRepository.findAll(filterOptions, sortOptions, { skip, take: limit }),
    ])

    return { records: await this.attachFriends(records, userId), total }
  }

  async findRecordById(id: number, userId?: string): Promise<RecordWithFriends> {
    const record = await this.recordRepository.findById(id)
    if (!record) {
      throw new NotFoundError('Record not found')
    }
    const [attached] = await this.attachFriends([record], userId)
    if (!attached) throw new NotFoundError('Record not found')
    return attached
  }
}
