import {
  ARTIFACT_ID_REGEX,
  ARTIFACTS_DEFAULT_LIMIT,
  ARTIFACTS_MAX_LIMIT,
  type ArtifactDeleteResult,
  type ArtifactItem,
  type ArtifactsListResult,
} from '@backend/modules/artifacts/artifacts.types'
import {
  BadGatewayError,
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'

export interface ArtifactsServiceConfig {
  baseUrl: string
  apiToken: string | null
}

export type ArtifactsFetch = (input: string, init?: RequestInit) => Promise<Response>

const REQUEST_TIMEOUT_MS = 10_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function parseBaseOrigin(baseUrl: string): string | null {
  try {
    const parsed = new URL(baseUrl)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return parsed.origin
  } catch {
    return null
  }
}

function isAllowedArtifactUrl(rawUrl: string, expectedOrigin: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    return parsed.origin === expectedOrigin && parsed.pathname.startsWith('/a/')
  } catch {
    return false
  }
}

function parseArtifactItem(raw: unknown, expectedOrigin: string): ArtifactItem | null {
  if (!isRecord(raw)) return null
  if (typeof raw.id !== 'string' || typeof raw.url !== 'string') return null

  const id = raw.id.trim().toLowerCase()
  if (!ARTIFACT_ID_REGEX.test(id)) return null
  if (!isAllowedArtifactUrl(raw.url, expectedOrigin)) return null

  return {
    id,
    url: raw.url,
    title: asNullableString(raw.title),
    contentType: typeof raw.contentType === 'string' ? raw.contentType : 'text/html; charset=utf-8',
    sizeBytes: asNullableNumber(raw.sizeBytes),
    etag: asNullableString(raw.etag),
    createdAt: asNullableString(raw.createdAt),
    updatedAt: asNullableString(raw.updatedAt),
    expiresAt: asNullableString(raw.expiresAt),
  }
}

export class ArtifactsService {
  private readonly logger = new Logger(ArtifactsService.name)
  private readonly baseUrl: string
  private readonly baseOrigin: string | null
  private readonly apiToken: string | null

  constructor(
    config: ArtifactsServiceConfig,
    private readonly fetchImpl: ArtifactsFetch = (input, init) => fetch(input, init),
  ) {
    this.baseUrl = config.baseUrl.trim().replace(/\/+$/, '')
    this.baseOrigin = parseBaseOrigin(this.baseUrl)
    const token = config.apiToken?.trim()
    this.apiToken = token || null
  }

  private requireConfig(): { baseUrl: string; baseOrigin: string; apiToken: string } {
    if (!this.baseUrl || !this.baseOrigin) {
      throw new ServiceUnavailableError('Артефакты не настроены: некорректный ARTIFACTS_API_URL')
    }
    if (!this.apiToken) {
      throw new ServiceUnavailableError('Артефакты не настроены: не задан ARTIFACTS_API_TOKEN')
    }
    return { baseUrl: this.baseUrl, baseOrigin: this.baseOrigin, apiToken: this.apiToken }
  }

  private async request(
    method: 'GET' | 'DELETE',
    path: string,
  ): Promise<{ response: Response; baseOrigin: string }> {
    const { baseUrl, baseOrigin, apiToken } = this.requireConfig()
    const url = `${baseUrl}${path}`

    try {
      const response = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${apiToken}`,
          Accept: 'application/json',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      return { response, baseOrigin }
    } catch (error) {
      this.logger.error(`Artifacts API request failed (${method} ${path}): ${String(error)}`)
      throw new BadGatewayError('Не удалось подключиться к сервису артефактов')
    }
  }

  private parseListResponse(raw: unknown, expectedOrigin: string): ArtifactsListResult {
    if (!isRecord(raw) || !Array.isArray(raw.artifacts)) {
      throw new BadGatewayError('Сервис артефактов вернул некорректный ответ')
    }

    const artifacts: ArtifactItem[] = []
    let droppedCount = 0

    for (const entry of raw.artifacts) {
      const parsed = parseArtifactItem(entry, expectedOrigin)
      if (parsed) {
        artifacts.push(parsed)
      } else {
        droppedCount += 1
      }
    }

    if (droppedCount > 0) {
      this.logger.warn(`Dropped ${droppedCount} malformed artifact item(s) from upstream response`)
    }

    const cursor = asNonEmptyString(raw.cursor)
    const rawComplete = typeof raw.listComplete === 'boolean' ? raw.listComplete : false
    const listComplete = rawComplete || cursor === null

    return {
      artifacts,
      cursor: listComplete ? null : cursor,
      listComplete,
    }
  }

  async list(options: { limit?: number; cursor?: string } = {}): Promise<ArtifactsListResult> {
    const params = new URLSearchParams()
    const limit =
      options.limit !== undefined
        ? Math.min(Math.max(Math.trunc(options.limit), 1), ARTIFACTS_MAX_LIMIT)
        : ARTIFACTS_DEFAULT_LIMIT
    params.set('limit', String(limit))

    const cursor = options.cursor?.trim()
    if (cursor) params.set('cursor', cursor)

    const { response, baseOrigin } = await this.request(
      'GET',
      `/api/artifacts?${params.toString()}`,
    )

    if (response.status === 401 || response.status === 403) {
      this.logger.warn(`Artifacts API rejected credentials (${response.status})`)
      throw new BadGatewayError('Ошибка авторизации в сервисе артефактов')
    }

    if (!response.ok) {
      this.logger.error(`Artifacts API list failed with status ${response.status}`)
      throw new BadGatewayError('Сервис артефактов временно недоступен')
    }

    let payload: unknown
    try {
      payload = await response.json()
    } catch (error) {
      this.logger.error(`Artifacts API list JSON parse failed: ${String(error)}`)
      throw new BadGatewayError('Сервис артефактов вернул некорректный ответ')
    }

    return this.parseListResponse(payload, baseOrigin)
  }

  async remove(rawId: string): Promise<ArtifactDeleteResult> {
    const id = rawId.trim().toLowerCase()
    if (!ARTIFACT_ID_REGEX.test(id)) {
      throw new BadRequestError('Некорректный ID артефакта')
    }

    const { response } = await this.request('DELETE', `/api/artifacts/${encodeURIComponent(id)}`)

    if (response.status === 404) {
      throw new NotFoundError('Артефакт не найден')
    }

    if (response.status === 401 || response.status === 403) {
      this.logger.warn(`Artifacts API rejected credentials on delete (${response.status})`)
      throw new BadGatewayError('Ошибка авторизации в сервисе артефактов')
    }

    if (!response.ok) {
      this.logger.error(`Artifacts API delete failed for ${id} with status ${response.status}`)
      throw new BadGatewayError('Не удалось удалить артефакт')
    }

    let payload: unknown
    try {
      payload = await response.json()
    } catch (error) {
      this.logger.error(`Artifacts API delete JSON parse failed for ${id}: ${String(error)}`)
      throw new BadGatewayError('Сервис артефактов вернул некорректный ответ при удалении')
    }

    if (!isRecord(payload) || payload.deleted !== true) {
      this.logger.error(`Artifacts API delete did not confirm deletion for ${id}`)
      throw new BadGatewayError('Сервис артефактов не подтвердил удаление')
    }

    return { deleted: true, id }
  }
}
