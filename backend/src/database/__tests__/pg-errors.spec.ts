import { describe, expect, it } from 'bun:test'
import { isForeignKeyViolation, isUniqueViolation } from '../pg-errors'

describe('isUniqueViolation', () => {
  it('matches direct Bun.SQL PostgresError (errno 23505)', () => {
    const error = {
      name: 'PostgresError',
      code: 'ERR_POSTGRES_SERVER_ERROR',
      errno: '23505',
      constraint: 'users_login_lower_key',
    }

    expect(isUniqueViolation(error)).toBe(true)
    expect(isUniqueViolation(error, 'users_login_lower_key')).toBe(true)
    expect(isUniqueViolation(error, 'other_key')).toBe(false)
  })

  it('matches Drizzle-wrapped error where PostgresError lives on cause', () => {
    const error = new Error('Failed query', {
      cause: {
        name: 'PostgresError',
        code: 'ERR_POSTGRES_SERVER_ERROR',
        errno: '23505',
        constraint: 'user_accounts_platform_platformUserId_key',
      },
    })

    expect(isUniqueViolation(error)).toBe(true)
    expect(isUniqueViolation(error, 'user_accounts_platform_platformUserId_key')).toBe(true)
    expect(isUniqueViolation(error, 'users_login_lower_key')).toBe(false)
  })

  it('matches errors carrying code 23505 directly', () => {
    expect(isUniqueViolation({ code: '23505', constraint: 'limits_pkey' }, 'limits_pkey')).toBe(
      true,
    )
  })

  it('returns false for non-unique or non-object errors', () => {
    expect(isUniqueViolation(null)).toBe(false)
    expect(isUniqueViolation(undefined)).toBe(false)
    expect(isUniqueViolation('23505')).toBe(false)
    expect(isUniqueViolation(new Error('boom'))).toBe(false)
    expect(isUniqueViolation({ errno: '23503', constraint: 'fk' })).toBe(false)
    expect(isUniqueViolation({ cause: { errno: '23503' } })).toBe(false)
  })
})

describe('isForeignKeyViolation', () => {
  it('matches direct and Drizzle-wrapped PostgresError (errno/code 23503)', () => {
    const direct = {
      errno: '23503',
      constraint: 'prints_folderId_print_folders_id_fk',
    }
    expect(isForeignKeyViolation(direct)).toBe(true)
    expect(isForeignKeyViolation(direct, 'prints_folderId_print_folders_id_fk')).toBe(true)
    expect(isForeignKeyViolation(direct, 'other_fk')).toBe(false)

    const wrapped = new Error('Failed query', {
      cause: { code: '23503', constraint: 'print_folders_parentId_print_folders_id_fk' },
    })
    expect(isForeignKeyViolation(wrapped)).toBe(true)
    expect(isForeignKeyViolation(wrapped, 'print_folders_parentId_print_folders_id_fk')).toBe(true)
    expect(isForeignKeyViolation(wrapped, 'other_fk')).toBe(false)
  })

  it('returns false for unique violations or non-objects', () => {
    expect(isForeignKeyViolation({ errno: '23505', constraint: 'uq' })).toBe(false)
    expect(isForeignKeyViolation(null)).toBe(false)
    expect(isForeignKeyViolation('23503')).toBe(false)
  })
})
