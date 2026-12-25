interface PgLikeError {
  errno?: unknown
  code?: unknown
  constraint?: unknown
  cause?: unknown
}

function extractPgError(error: unknown): PgLikeError | null {
  if (!error || typeof error !== 'object') return null
  const candidate = error as PgLikeError
  if (candidate.errno === '23505' || candidate.code === '23505') return candidate
  if (candidate.cause && typeof candidate.cause === 'object') {
    const cause = candidate.cause as PgLikeError
    if (cause.errno === '23505' || cause.code === '23505') return cause
  }
  return null
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const pgError = extractPgError(error)
  if (!pgError) return false
  if (constraint !== undefined) return pgError.constraint === constraint
  return true
}
