export interface ArtifactItem {
  id: string
  url: string
  title: string | null
  contentType: string
  sizeBytes: number | null
  etag: string | null
  createdAt: string | null
  updatedAt: string | null
  expiresAt: string | null
}

export interface ArtifactsListResult {
  artifacts: ArtifactItem[]
  cursor: string | null
  listComplete: boolean
}

export interface ArtifactDeleteResult {
  deleted: boolean
  id: string
}

/** Тот же формат ID, что и в Cloudflare Worker (`artifacts.le-xot.dev`). */
export const ARTIFACT_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,98}[a-z0-9]$/

export const ARTIFACTS_DEFAULT_LIMIT = 50
export const ARTIFACTS_MAX_LIMIT = 200
