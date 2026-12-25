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
import { fetchJson, HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import { isRecord } from '@backend/utils/type-guards'

export interface ArtifactsServiceConfig {
  baseUrl: string
  apiToken: string | null
}

export type ArtifactsFetch = (input: string, init?: RequestInit) => Promise<Response>

const REQUEST_TIMEOUT_MS = 10_000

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
    private readonly fetchImpl?: ArtifactsFetch,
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

  private async requestJson(
    method: 'GET' | 'DELETE',
    path: string,
  ): Promise<{ payload: unknown; baseOrigin: string }> {
    const { baseUrl, baseOrigin, apiToken } = this.requireConfig()
    const payload = await fetchJson(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiToken}`,
        Accept: 'application/json',
      },
      redirect: 'error',
      timeoutMs: REQUEST_TIMEOUT_MS,
      fetchImpl: this.fetchImpl as typeof fetch | undefined,
    })
    return { payload, baseOrigin }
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

    const path = `/api/artifacts?${params.toString()}`
    let payload: unknown
    let baseOrigin: string
    try {
      ;({ payload, baseOrigin } = await this.requestJson('GET', path))
    } catch (error) {
      if (error instanceof ServiceUnavailableError) throw error
      if (error instanceof HttpRequestError) {
        if (error.isNetworkError) {
          this.logger.error(`Artifacts API request failed (GET ${path}): ${error.message}`)
          throw new BadGatewayError('Не удалось подключиться к сервису артефактов')
        }
        if (error.isInvalidJson) {
          this.logger.error(`Artifacts API list JSON parse failed: ${error.message}`)
          throw new BadGatewayError('Сервис артефактов вернул некорректный ответ')
        }
        if (error.status === 401 || error.status === 403) {
          this.logger.warn(`Artifacts API rejected credentials (${error.status})`)
          throw new BadGatewayError('Ошибка авторизации в сервисе артефактов')
        }
        this.logger.error(`Artifacts API list failed with status ${error.status}`)
      }
      throw new BadGatewayError('Сервис артефактов временно недоступен')
    }

    return this.parseListResponse(payload, baseOrigin)
  }

  async remove(rawId: string): Promise<ArtifactDeleteResult> {
    const id = rawId.trim().toLowerCase()
    if (!ARTIFACT_ID_REGEX.test(id)) {
      throw new BadRequestError('Некорректный ID артефакта')
    }

    const path = `/api/artifacts/${encodeURIComponent(id)}`
    let payload: unknown
    try {
      ;({ payload } = await this.requestJson('DELETE', path))
    } catch (error) {
      if (error instanceof ServiceUnavailableError) throw error
      if (error instanceof HttpRequestError) {
        if (error.isNetworkError) {
          this.logger.error(`Artifacts API request failed (DELETE ${path}): ${error.message}`)
          throw new BadGatewayError('Не удалось подключиться к сервису артефактов')
        }
        if (error.isInvalidJson) {
          this.logger.error(`Artifacts API delete JSON parse failed for ${id}: ${error.message}`)
          throw new BadGatewayError('Сервис артефактов вернул некорректный ответ при удалении')
        }
        if (error.status === 404) {
          throw new NotFoundError('Артефакт не найден')
        }
        if (error.status === 401 || error.status === 403) {
          this.logger.warn(`Artifacts API rejected credentials on delete (${error.status})`)
          throw new BadGatewayError('Ошибка авторизации в сервисе артефактов')
        }
        this.logger.error(`Artifacts API delete failed for ${id} with status ${error.status}`)
      }
      throw new BadGatewayError('Не удалось удалить артефакт')
    }

    if (!isRecord(payload) || payload.deleted !== true) {
      this.logger.error(`Artifacts API delete did not confirm deletion for ${id}`)
      throw new BadGatewayError('Сервис артефактов не подтвердил удаление')
    }

    return { deleted: true, id }
  }
}
