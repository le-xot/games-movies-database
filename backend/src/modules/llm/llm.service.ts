import { fetchJson, HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import { isRecord } from '@backend/utils/type-guards'

const DEFAULT_TIMEOUT_MS = 25_000
const DEFAULT_USER_AGENT = 'gmdb-weather-bot/1.0'

export type LlmReasoningEffort = 'none' | 'low' | 'medium' | 'high' | 'max'

export interface LlmConfig {
  baseUrl: string | null
  apiKey: string | null
  model: string | null
  reasoningEffort?: LlmReasoningEffort | null
  timeoutMs?: number
  userAgent?: string
  fetch?: typeof fetch
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LlmCompleteOptions {
  maxTokens?: number
  temperature?: number
  sessionId?: string
}

function normalizeBaseUrl(raw: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim().replace(/\/+$/, '')
  return trimmed.length > 0 ? trimmed : null
}

function extractAssistantText(payload: unknown): string | null {
  if (!isRecord(payload)) return null
  const choices = payload.choices
  if (!Array.isArray(choices) || choices.length === 0) return null
  const first = choices[0]
  if (!isRecord(first) || !isRecord(first.message)) return null
  const content = first.message.content
  if (typeof content !== 'string') return null
  const trimmed = content.trim()
  return trimmed.length > 0 ? trimmed : null
}

/**
 * Универсальный клиент OpenAI-совместимого `/chat/completions`.
 *
 * Работает поверх нативного `fetch`: смена провайдера (DeepSeek, OpenRouter,
 * OpenCode Go/Zen, Groq и т.д.) сводится к трем переменным `LLM_*`.
 */
export class LlmService {
  private readonly logger = new Logger(LlmService.name)
  private readonly baseUrl: string | null
  private readonly apiKey: string | null
  private readonly model: string | null
  private readonly reasoningEffort: LlmReasoningEffort | null
  private readonly timeoutMs: number
  private readonly userAgent: string
  private readonly fetchImpl: typeof fetch | undefined

  constructor(config: LlmConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl)
    this.apiKey = config.apiKey?.trim() || null
    this.model = config.model?.trim() || null
    this.reasoningEffort = config.reasoningEffort ?? null
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.userAgent = config.userAgent ?? DEFAULT_USER_AGENT
    this.fetchImpl = config.fetch
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey && this.model)
  }

  /** `true`, если reasoning явно выключен (`none`) и можно жёстко резать `max_tokens`. */
  isThinkingDisabled(): boolean {
    return this.reasoningEffort === 'none'
  }

  async complete(messages: LlmMessage[], options: LlmCompleteOptions = {}): Promise<string | null> {
    if (!this.isConfigured()) {
      this.logger.warn('LLM is not configured: set LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL')
      return null
    }

    const endpoint = `${this.baseUrl}/chat/completions`
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json',
      'User-Agent': this.userAgent,
    }
    if (options.sessionId) {
      headers['x-opencode-session'] = options.sessionId
    }

    try {
      const data = await fetchJson(endpoint, {
        method: 'POST',
        headers,
        redirect: 'error',
        body: JSON.stringify({
          model: this.model,
          messages,
          ...(this.reasoningEffort ? { reasoning_effort: this.reasoningEffort } : {}),
          ...(options.maxTokens !== undefined ? { max_tokens: options.maxTokens } : {}),
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        }),
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
      })

      const text = extractAssistantText(data)
      if (!text) {
        this.logger.warn('LLM returned an empty response without choices[0].message.content')
        return null
      }

      return text
    } catch (error) {
      if (error instanceof HttpRequestError && error.status !== null && !error.isInvalidJson) {
        this.logger.warn(`LLM request failed (${error.status}): ${error.bodyText}`)
      } else {
        this.logger.warn(`LLM request error: ${String(error)}`)
      }
      return null
    }
  }
}
