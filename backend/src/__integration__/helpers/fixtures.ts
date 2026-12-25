import crypto from 'node:crypto'
import { UserRole } from '@gmdb/contract'
import { likes, users } from '@gmdb/database/schema'
import type { CreateRecordData } from '@backend/modules/record/entities/record-domain.entity'
import type { InsertRow } from '@gmdb/database'
import type * as schema from '@gmdb/database/schema'
import type { BunSQLDatabase } from 'drizzle-orm/bun-sql'

export type TestDb = BunSQLDatabase<typeof schema>

export async function seedUser(db: TestDb, login: string, role: UserRole = UserRole.USER) {
  const [user] = await db
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      login,
      role,
      profileImageUrl: '',
      color: '#333333',
    })
    .returning()
  if (!user) throw new Error('seedUser failed')
  return user
}

export function seedRecord(overrides: Partial<InsertRow<'records'>> = {}): InsertRow<'records'> {
  return {
    title: 'Test Record',
    posterUrl: '',
    link: 'https://example.com/record',
    ...overrides,
  }
}

export function recordCreateData(overrides: Partial<CreateRecordData> = {}): CreateRecordData {
  return {
    title: 'Test Record',
    posterUrl: '',
    link: 'https://example.com/record',
    ...overrides,
  }
}

export async function seedLike(db: TestDb, userId: string, recordId: number) {
  const [like] = await db
    .insert(likes)
    .values({ id: crypto.randomUUID(), userId, recordId })
    .returning()
  if (!like) throw new Error('seedLike failed')
  return like
}
