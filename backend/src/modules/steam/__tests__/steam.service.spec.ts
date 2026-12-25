import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { RecordGenre, RecordStatus, RecordType } from '@gmdb/contract'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { makeRecordRow } from '@backend/__tests__/helpers/record-fixture'
import { DrizzleRecordRepository } from '@backend/modules/record/repositories/drizzle-record.repository'
import { SteamService } from '../steam.service'
import type { RecordWithRelations } from '@backend/modules/record/entities/record-domain.entity'

const makeRecord = (overrides?: Partial<RecordWithRelations>) => makeRecordRow(overrides)

describe('SteamService', () => {
  let service: SteamService
  let mockRecordRepo: DrizzleRecordRepository
  let mockRecordsProviders: { fetchIGDBFromSteam: ReturnType<typeof mock> }
  let mockEventEmitter: { emit: ReturnType<typeof mock> }

  beforeEach(() => {
    mockRecordRepo = createMock(DrizzleRecordRepository)
    mockRecordsProviders = {
      fetchIGDBFromSteam: mock(() =>
        Promise.resolve({
          title: 'IGDB Game',
          posterUrl: 'https://igdb.com/cover.jpg',
          genre: RecordGenre.GAME,
          link: 'https://igdb.com/games/test',
        }),
      ),
    }
    mockEventEmitter = { emit: mock(() => {}) }
    service = new SteamService(mockRecordsProviders as any, mockRecordRepo, mockEventEmitter as any)
  })

  describe('importGames', () => {
    it('does not attach viewer suggestionOwnership to admin-imported records', async () => {
      mockRecordRepo.findAll = mock(() => Promise.resolve([]))
      const created = makeRecord({ id: 80 })
      mockRecordRepo.create = mock(() => Promise.resolve(created))

      await service.importGames([{ appId: 555, status: RecordStatus.DONE }], 'user-1')

      expect(mockRecordRepo.create).toHaveBeenCalledWith(
        expect.not.objectContaining({ userId: expect.anything() }),
      )
    })

    it('skips games that already exist', async () => {
      mockRecordRepo.findAll = mock(() =>
        Promise.resolve([makeRecord({ extra: { steamAppId: '111' } })]),
      )

      const result = await service.importGames(
        [{ appId: 111, status: RecordStatus.DONE }],
        'user-1',
      )

      expect(result.created).toHaveLength(0)
      expect(result.failed).toHaveLength(1)
      expect(result.failed[0]).toEqual({ appId: 111, reason: 'Already exists in database' })
    })

    it('creates record with IGDB data and emits event', async () => {
      mockRecordRepo.findAll = mock(() => Promise.resolve([]))
      const created = makeRecord({ id: 42 })
      mockRecordRepo.create = mock(() => Promise.resolve(created))

      const result = await service.importGames(
        [{ appId: 999, status: RecordStatus.DONE }],
        'user-1',
      )

      expect(result.created).toHaveLength(1)
      expect(mockRecordRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'IGDB Game',
          genre: RecordGenre.GAME,
          type: RecordType.WRITTEN,
          status: RecordStatus.DONE,
          extra: { steamAppId: '999' },
        }),
      )
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'update-records',
        expect.objectContaining({ id: 42, action: 'created' }),
      )
    })

    it('falls back to Steam data when IGDB fails', async () => {
      mockRecordRepo.findAll = mock(() => Promise.resolve([]))
      mockRecordsProviders.fetchIGDBFromSteam = mock(() => Promise.reject(new Error('IGDB fail')))

      const originalFetch = globalThis.fetch
      globalThis.fetch = mock(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              '888': {
                success: true,
                data: { name: 'Steam Game', header_image: 'https://steam.com/img' },
              },
            }),
        }),
      ) as any

      const created = makeRecord({ id: 50, title: 'Steam Game' })
      mockRecordRepo.create = mock(() => Promise.resolve(created))

      const result = await service.importGames(
        [{ appId: 888, status: RecordStatus.DONE }],
        'user-1',
      )

      expect(result.created).toHaveLength(1)
      expect(mockRecordRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Steam Game',
          posterUrl: 'https://steam.com/img',
          link: 'https://store.steampowered.com/app/888',
        }),
      )

      globalThis.fetch = originalFetch
    })

    it('sets grade directly on create without a second update and emits update-queue for QUEUE/PROGRESS', async () => {
      mockRecordRepo.findAll = mock(() => Promise.resolve([]))
      const created = makeRecord({
        id: 60,
        status: RecordStatus.PROGRESS,
        type: RecordType.WRITTEN,
        grade: 'LIKE',
      })
      mockRecordRepo.create = mock(() => Promise.resolve(created))

      await service.importGames(
        [{ appId: 777, status: RecordStatus.PROGRESS, grade: 'LIKE' }],
        'user-1',
      )

      expect(mockRecordRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ status: RecordStatus.PROGRESS, grade: 'LIKE' }),
      )
      expect(mockRecordRepo.update).not.toHaveBeenCalled()
      expect(mockEventEmitter.emit).toHaveBeenCalledWith(
        'update-queue',
        expect.objectContaining({ id: 60, action: 'created' }),
      )
    })

    it('skips games whose title matches an existing record', async () => {
      mockRecordRepo.findAll = mock(() =>
        Promise.resolve([makeRecord({ id: 2, title: 'IGDB Game', extra: null })]),
      )

      const result = await service.importGames(
        [{ appId: 123, status: RecordStatus.DONE }],
        'user-1',
      )

      expect(result.created).toHaveLength(0)
      expect(result.failed).toHaveLength(1)
      expect(result.failed[0]?.reason).toContain('Already exists')
      expect(mockRecordRepo.create).not.toHaveBeenCalled()
    })

    it('skips repeated appIds within a single import batch', async () => {
      mockRecordRepo.findAll = mock(() => Promise.resolve([]))
      const created = makeRecord({ id: 70 })
      mockRecordRepo.create = mock(() => Promise.resolve(created))

      const result = await service.importGames(
        [
          { appId: 321, status: RecordStatus.DONE },
          { appId: 321, status: RecordStatus.DONE },
        ],
        'user-1',
      )

      expect(result.created).toHaveLength(1)
      expect(result.failed).toHaveLength(1)
      expect(mockRecordRepo.create).toHaveBeenCalledTimes(1)
    })
  })

  describe('getOwnedGames', () => {
    it('normalizes delisted games missing name/playtime and returns [] on fetch failure', async () => {
      const originalFetch = globalThis.fetch
      const configured = new SteamService(
        mockRecordsProviders as any,
        mockRecordRepo,
        mockEventEmitter as any,
        { apiKey: 'key', steamId: '76561198000000000' },
      )

      try {
        globalThis.fetch = mock(() =>
          Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                response: {
                  games: [
                    { appid: 620, name: 'Portal 2', playtime_forever: 120, img_icon_url: 'abc' },
                    { appid: 999 },
                    { invalid: true },
                  ],
                },
              }),
          }),
        ) as any

        const games = await configured.getOwnedGames()
        expect(games).toEqual([
          {
            appid: 620,
            name: 'Portal 2',
            playtime_forever: 120,
            header_image: 'https://cdn.akamai.steamstatic.com/steam/apps/620/header.jpg',
            img_icon_url:
              'https://media.steampowered.com/steamcommunity/public/images/apps/620/abc.jpg',
          },
          {
            appid: 999,
            name: 'App 999',
            playtime_forever: 0,
            header_image: 'https://cdn.akamai.steamstatic.com/steam/apps/999/header.jpg',
            img_icon_url: '',
          },
        ])

        globalThis.fetch = mock(() => Promise.reject(new Error('timeout'))) as any
        expect(await configured.getOwnedGames()).toEqual([])
      } finally {
        globalThis.fetch = originalFetch
      }
    })
  })
})
