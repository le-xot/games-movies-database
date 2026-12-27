interface PgLikeError {
  errno?: unknown
  code?: unknown
  constraint?: unknown
  cause?: unknown
}

function extractPgError(error: unknown, code: string): PgLikeError | null {
  if (!error || typeof error !== 'object') return null
  const candidate = error as PgLikeError
  if (candidate.errno === code || candidate.code === code) return candidate
  if (candidate.cause && typeof candidate.cause === 'object') {
    const cause = candidate.cause as PgLikeError
    if (cause.errno === code || cause.code === code) return cause
  }
  return null
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const pgError = extractPgError(error, '23505')
  if (!pgError) return false
  if (constraint !== undefined) return pgError.constraint === constraint
  return true
}

export function isForeignKeyViolation(error: unknown, constraint?: string): boolean {
  const pgError = extractPgError(error, '23503')
  if (!pgError) return false
  if (constraint !== undefined) return pgError.constraint === constraint
  return true
}
