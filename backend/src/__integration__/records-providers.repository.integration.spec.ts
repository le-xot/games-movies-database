import { expect, it } from 'bun:test'
import { records, userAccounts, users } from '@gmdb/database/schema'
import { DrizzleImgUrlRepository } from '@backend/modules/img/repositories/drizzle-img-url.repository'
import { DrizzleRecordsProvidersRepository } from '@backend/modules/records-providers/repositories/drizzle-records-providers.repository'
import { seedRecord, seedUser } from './helpers/fixtures'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'

setupIntegrationSuite('DrizzleRecordsProvidersRepository (integration)', ({ db }) => {
  const repository = new DrizzleRecordsProvidersRepository({ db } as unknown as DrizzleService)
  const imgUrlRepo = new DrizzleImgUrlRepository({ db } as unknown as DrizzleService)

  it('finds a record by link and genre, ignoring other genres', async () => {
    await db
      .insert(records)
      .values([
        seedRecord({ title: 'Anime', link: 'https://shikimori.one/animes/1', genre: 'ANIME' }),
        seedRecord({ title: 'Movie', link: 'https://shikimori.one/animes/1', genre: 'MOVIE' }),
      ])

    const found = await repository.findRecordByLinkAndGenre(
      'https://shikimori.one/animes/1',
      'ANIME',
    )

    expect(found?.title).toBe('Anime')
    expect(found?.genre).toBe('ANIME')
    expect(
      await repository.findRecordByLinkAndGenre('https://unknown.example/x', 'ANIME'),
    ).toBeNull()
  })

  it('checks known image URLs across records, users, and userAccounts in a single query', async () => {
    const user = await seedUser(db, 'img-owner')
    await db
      .insert(records)
      .values(seedRecord({ title: 'Poster Record', posterUrl: 'https://img.example/poster.jpg' }))
    await db.insert(users).values({
      id: 'img-user-id',
      login: 'img-avatar-user',
      profileImageUrl: 'https://img.example/avatar.jpg',
      color: '#000000',
    })
    await db.insert(userAccounts).values({
      userId: user.id,
      platform: 'GITHUB',
      platformUserId: 'gh-img-1',
      platformLogin: 'img-owner',
      platformAvatar: 'https://img.example/platform.jpg',
    })

    expect(await imgUrlRepo.exists('https://img.example/poster.jpg')).toBe(true)
    expect(await imgUrlRepo.exists('https://img.example/avatar.jpg')).toBe(true)
    expect(await imgUrlRepo.exists('https://img.example/platform.jpg')).toBe(true)
    expect(await imgUrlRepo.exists('https://img.example/unknown.jpg')).toBe(false)
  })
})
