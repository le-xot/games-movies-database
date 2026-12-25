import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import {
  cocktailBarItems,
  limits,
  recordRatings,
  records,
  suggestionOwnerships,
  users,
  wordleGames,
} from '@gmdb/database/schema'
import { runSeed } from '@gmdb/database/seed'
import { SQL } from 'bun'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/bun-sql'
import { SignJWT } from 'jose'
import { getMoscowDateKey } from '@backend/modules/wordle/wordle.date'
import { assertTestDatabase } from '@backend/utils/assert-test-database'

const ADMIN_ID = 'e2e-admin'
const VICTIM_ID = 'e2e-victim'
const LOGOUT_USER_ID = 'e2e-logout'
const WORDLE_PLAYER_ID = 'e2e-wordle-player'
const WORDLE_RIVAL_ID = 'e2e-wordle-rival'
const RECORD_LINK = 'https://example.com/e2e-record'
const RECORD_TITLE = 'E2E Record'
const STUDIO_DELETE_LINK = 'https://example.com/studio-delete-target'
const STUDIO_DELETE_TITLE = 'Studio Delete Target'
const STATS_MOVIE_LINK = 'https://example.com/seeded-stats-movie'
const STATS_MOVIE_TITLE = 'Seeded Stats Movie'
const SUGGESTION_LINK = 'https://example.com/seeded-suggestion'
const SUGGESTION_TITLE = 'Seeded Suggestion'

const datasourceUrl = process.env.TEST_DATASOURCE_URL
const jwtSecret = process.env.JWT_SECRET
const stateFile = process.env.E2E_STATE_FILE

if (!datasourceUrl || !jwtSecret || !stateFile) {
  console.error('Seed requires TEST_DATASOURCE_URL, JWT_SECRET, and E2E_STATE_FILE')
  process.exit(1)
}
assertTestDatabase(datasourceUrl)

const sql = new SQL(datasourceUrl)
const db = drizzle(sql)

try {
  for (const [id, login, role] of [
    [ADMIN_ID, 'e2e-admin', 'ADMIN'],
    [VICTIM_ID, 'e2e-victim', 'USER'],
    [LOGOUT_USER_ID, 'e2e-logout', 'USER'],
    [WORDLE_PLAYER_ID, 'e2e-wordle-player', 'USER'],
    [WORDLE_RIVAL_ID, 'e2e-wordle-rival', 'USER'],
  ] as const) {
    await db
      .insert(users)
      .values({ id, login, role, profileImageUrl: '', color: '#333333' })
      .onConflictDoUpdate({
        target: users.id,
        set: { login, role, profileImageUrl: '', hasCustomAvatar: false, tokenVersion: 0 },
      })
  }

  if (!(await runSeed(sql))) {
    console.error('❌ E2E reference seed failed')
    process.exit(1)
  }
  await db.delete(cocktailBarItems).where(eq(cocktailBarItems.userId, ADMIN_ID))

  const today = getMoscowDateKey(new Date())
  await db.delete(wordleGames).where(eq(wordleGames.userId, ADMIN_ID))
  await db.delete(wordleGames).where(eq(wordleGames.userId, WORDLE_PLAYER_ID))
  await db.delete(wordleGames).where(eq(wordleGames.userId, WORDLE_RIVAL_ID))
  await db.insert(wordleGames).values([
    {
      id: 'e2e-wordle-player-game',
      userId: WORDLE_PLAYER_ID,
      date: today,
      answer: 'слово',
      guesses: ['кокос', 'ежики', 'птица', 'кокос', 'ежики', 'птица'],
      status: 'LOST',
    },
    {
      id: 'e2e-wordle-rival-game',
      userId: WORDLE_RIVAL_ID,
      date: today,
      answer: 'слово',
      guesses: ['птица', 'кокос'],
      status: 'LOST',
    },
  ])

  await db.delete(recordRatings).where(eq(recordRatings.userId, WORDLE_PLAYER_ID))
  await db.delete(recordRatings).where(eq(recordRatings.userId, ADMIN_ID))
  await db.delete(suggestionOwnerships).where(eq(suggestionOwnerships.userId, ADMIN_ID))

  await db.delete(records).where(eq(records.link, RECORD_LINK))
  await db.insert(records).values({
    title: RECORD_TITLE,
    link: RECORD_LINK,
    posterUrl: '',
    genre: 'GAME',
    status: 'QUEUE',
    grade: 'RECOMMEND',
    type: 'WRITTEN',
  })

  await db.delete(records).where(eq(records.link, STUDIO_DELETE_LINK))
  await db.insert(records).values({
    title: STUDIO_DELETE_TITLE,
    link: STUDIO_DELETE_LINK,
    posterUrl: '',
    genre: 'GAME',
    status: 'QUEUE',
    grade: 'RECOMMEND',
    type: 'WRITTEN',
  })

  await db.delete(records).where(eq(records.link, STATS_MOVIE_LINK))
  const [statsMovie] = await db
    .insert(records)
    .values({
      title: STATS_MOVIE_TITLE,
      link: STATS_MOVIE_LINK,
      posterUrl: '',
      genre: 'MOVIE',
      status: 'DONE',
      grade: 'LIKE',
      type: 'WRITTEN',
    })
    .returning()
  if (statsMovie) {
    await db.insert(recordRatings).values({
      id: 'e2e-player-rating',
      userId: WORDLE_PLAYER_ID,
      recordId: statsMovie.id,
      grade: 'RECOMMEND',
    })
  }

  await db.delete(records).where(eq(records.link, SUGGESTION_LINK))
  const [seededSuggestion] = await db
    .insert(records)
    .values({
      title: SUGGESTION_TITLE,
      link: SUGGESTION_LINK,
      posterUrl: '',
      genre: 'ANIME',
      status: 'QUEUE',
      type: 'SUGGESTION',
    })
    .returning()
  if (seededSuggestion) {
    await db.insert(suggestionOwnerships).values({
      recordId: seededSuggestion.id,
      userId: ADMIN_ID,
    })
  }

  await db
    .insert(limits)
    .values({ name: 'SUGGESTION', quantity: 3 })
    .onConflictDoUpdate({ target: limits.name, set: { quantity: 3 } })

  const writeStorageState = async (filePath: string, userId: string) => {
    const token = await new SignJWT({ id: userId, tv: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(new TextEncoder().encode(jwtSecret))

    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        cookies: [
          {
            name: 'token',
            value: token,
            domain: 'localhost',
            path: '/',
            expires: -1,
            httpOnly: true,
            secure: false,
            sameSite: 'Lax',
          },
        ],
        origins: [],
      }),
    )
  }

  await writeStorageState(stateFile, ADMIN_ID)
  await writeStorageState(path.join(path.dirname(stateFile), 'logout.json'), LOGOUT_USER_ID)
  console.log(
    `✅ E2E seed: ${ADMIN_ID}, ${VICTIM_ID}, ${LOGOUT_USER_ID}, ${WORDLE_PLAYER_ID}, record "${RECORD_TITLE}" (🔥)`,
  )
} finally {
  await sql.close()
}
