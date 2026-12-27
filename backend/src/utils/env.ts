import process from 'node:process'
import { DEFAULT_CORS_ORIGINS, PROD_CORS_ORIGINS } from '@backend/utils/cors-origins'

type NodeEnv = 'development' | 'production'
type LogLevel = 'debug' | 'info' | 'warn' | 'error'
type ReasoningEffort = '' | 'none' | 'low' | 'medium' | 'high' | 'max'

const NODE_ENV_CHOICES: readonly NodeEnv[] = ['development', 'production']
const LOG_LEVEL_CHOICES: readonly LogLevel[] = ['debug', 'info', 'warn', 'error']
const REASONING_EFFORT_CHOICES: readonly ReasoningEffort[] = [
  '',
  'none',
  'low',
  'medium',
  'high',
  'max',
]

export interface AppEnv {
  readonly DATASOURCE_URL: string
  readonly JWT_SECRET: string
  readonly APP_PORT: number
  readonly REDIS_URL: string
  readonly CORS_ORIGINS: string
  readonly NODE_ENV: NodeEnv
  readonly LOG_LEVEL: LogLevel
  readonly TWITCH_CLIENT_ID: string | undefined
  readonly TWITCH_CLIENT_SECRET: string | undefined
  readonly TWITCH_CALLBACK_URL: string
  readonly KICK_CLIENT_ID: string | undefined
  readonly KICK_CLIENT_SECRET: string | undefined
  readonly KICK_CALLBACK_URL: string | undefined
  readonly GITHUB_CLIENT_ID: string | undefined
  readonly GITHUB_CLIENT_SECRET: string | undefined
  readonly GITHUB_CALLBACK_URL: string | undefined
  readonly TELEGRAM_CLIENT_ID: string | undefined
  readonly TELEGRAM_CLIENT_SECRET: string | undefined
  readonly TELEGRAM_OIDC_REDIRECT_URI: string
  readonly TELEGRAM_CALLBACK_URL: string
  readonly TELEGRAM_BOT_TOKEN: string | undefined
  readonly TELEGRAM_BOT_WEBHOOK_URL: string | undefined
  readonly TELEGRAM_BOT_WEBHOOK_SECRET: string | undefined
  readonly APP_PUBLIC_URL: string
  readonly WORDLE_NOTIFY_MORNING: string
  readonly WORDLE_NOTIFY_EVENING: string
  readonly WEATHER_LAT: string | undefined
  readonly WEATHER_LON: string | undefined
  readonly WEATHER_CITY: string
  readonly LLM_BASE_URL: string | undefined
  readonly LLM_API_KEY: string | undefined
  readonly LLM_MODEL: string | undefined
  readonly LLM_REASONING_EFFORT: ReasoningEffort
  readonly KINOPOISK_API: string | undefined
  readonly TWIR_API: string | undefined
  readonly STEAM_API_KEY: string | undefined
  readonly STEAM_ID: string | undefined
  readonly ARTIFACTS_API_URL: string
  readonly ARTIFACTS_API_TOKEN: string | undefined
  readonly PROXY: string | undefined
  readonly S3_ENDPOINT: string
  readonly S3_REGION: string
  readonly S3_ACCESS_KEY_ID: string
  readonly S3_SECRET_ACCESS_KEY: string
  readonly S3_BUCKET: string
  readonly OTEL_EXPORTER_OTLP_ENDPOINT: string | undefined
  readonly OTEL_SERVICE_NAME: string
}

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const errors: string[] = []

  const readChoice = <T extends string>(
    key: string,
    choices: readonly T[],
    fallback: T,
    devFallback?: T,
    isDev = false,
  ): T => {
    const value = raw[key]
    if (value === undefined) return isDev && devFallback !== undefined ? devFallback : fallback
    if ((choices as readonly string[]).includes(value)) return value as T
    errors.push(`${key}: expected one of [${choices.join(', ')}], got ${JSON.stringify(value)}`)
    return fallback
  }

  const NODE_ENV = readChoice('NODE_ENV', NODE_ENV_CHOICES, 'development')
  const isDev = NODE_ENV === 'development'

  const requiredStr = (key: string): string => {
    const value = raw[key]
    if (value === undefined || value.trim() === '') {
      errors.push(`${key}: missing required environment variable`)
      return ''
    }
    return value
  }

  const requiredInProdStr = (key: string, devFallback: string): string => {
    const value = raw[key]
    if (value !== undefined && value.trim() !== '') return value
    if (isDev) return devFallback
    errors.push(`${key}: missing required environment variable in production`)
    return ''
  }

  const optionalStr = (key: string): string | undefined => raw[key]

  const defaultStr = (key: string, fallback: string, devFallback?: string): string => {
    const value = raw[key]
    if (value !== undefined) return value
    return isDev && devFallback !== undefined ? devFallback : fallback
  }

  const s3Bucket = (key: string, fallback: string): string => {
    const value = raw[key]
    if (value === undefined) return fallback
    const trimmed = value.trim()
    if (trimmed === '') return fallback
    if (trimmed.includes('/') || /\s/.test(trimmed)) {
      errors.push(`${key}: invalid S3 bucket name ${JSON.stringify(value)}`)
      return fallback
    }
    return trimmed
  }

  const defaultNum = (key: string, fallback: number): number => {
    const value = raw[key]
    if (value === undefined || value === '') return fallback
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) {
      errors.push(`${key}: expected a valid number, got ${JSON.stringify(value)}`)
      return fallback
    }
    return parsed
  }

  const parsed: AppEnv = {
    DATASOURCE_URL: requiredStr('DATASOURCE_URL'),
    JWT_SECRET: requiredStr('JWT_SECRET'),
    APP_PORT: defaultNum('APP_PORT', 3000),
    REDIS_URL: defaultStr('REDIS_URL', 'redis://localhost:6379'),
    CORS_ORIGINS: defaultStr('CORS_ORIGINS', PROD_CORS_ORIGINS, DEFAULT_CORS_ORIGINS),

    NODE_ENV,
    LOG_LEVEL: readChoice('LOG_LEVEL', LOG_LEVEL_CHOICES, 'info', 'debug', isDev),

    TWITCH_CLIENT_ID: optionalStr('TWITCH_CLIENT_ID'),
    TWITCH_CLIENT_SECRET: optionalStr('TWITCH_CLIENT_SECRET'),
    TWITCH_CALLBACK_URL: requiredStr('TWITCH_CALLBACK_URL'),

    KICK_CLIENT_ID: optionalStr('KICK_CLIENT_ID'),
    KICK_CLIENT_SECRET: optionalStr('KICK_CLIENT_SECRET'),
    KICK_CALLBACK_URL: optionalStr('KICK_CALLBACK_URL'),

    GITHUB_CLIENT_ID: optionalStr('GITHUB_CLIENT_ID'),
    GITHUB_CLIENT_SECRET: optionalStr('GITHUB_CLIENT_SECRET'),
    GITHUB_CALLBACK_URL: optionalStr('GITHUB_CALLBACK_URL'),

    TELEGRAM_CLIENT_ID: optionalStr('TELEGRAM_CLIENT_ID'),
    TELEGRAM_CLIENT_SECRET: optionalStr('TELEGRAM_CLIENT_SECRET'),
    TELEGRAM_OIDC_REDIRECT_URI: defaultStr(
      'TELEGRAM_OIDC_REDIRECT_URI',
      'http://localhost:3000/api/auth/telegram/oidc/callback',
    ),
    TELEGRAM_CALLBACK_URL: defaultStr(
      'TELEGRAM_CALLBACK_URL',
      'http://localhost:5173/auth/callback/telegram',
    ),

    TELEGRAM_BOT_TOKEN: optionalStr('TELEGRAM_BOT_TOKEN'),
    TELEGRAM_BOT_WEBHOOK_URL: optionalStr('TELEGRAM_BOT_WEBHOOK_URL'),
    TELEGRAM_BOT_WEBHOOK_SECRET: optionalStr('TELEGRAM_BOT_WEBHOOK_SECRET'),

    APP_PUBLIC_URL: defaultStr('APP_PUBLIC_URL', 'https://le-xot.dev', 'http://localhost:5173'),

    WORDLE_NOTIFY_MORNING: defaultStr('WORDLE_NOTIFY_MORNING', '12:00'),
    WORDLE_NOTIFY_EVENING: defaultStr('WORDLE_NOTIFY_EVENING', '20:00'),

    WEATHER_LAT: optionalStr('WEATHER_LAT'),
    WEATHER_LON: optionalStr('WEATHER_LON'),
    WEATHER_CITY: defaultStr('WEATHER_CITY', 'Уфа'),

    LLM_BASE_URL: optionalStr('LLM_BASE_URL'),
    LLM_API_KEY: optionalStr('LLM_API_KEY'),
    LLM_MODEL: optionalStr('LLM_MODEL'),
    LLM_REASONING_EFFORT: readChoice('LLM_REASONING_EFFORT', REASONING_EFFORT_CHOICES, ''),

    KINOPOISK_API: optionalStr('KINOPOISK_API'),
    TWIR_API: optionalStr('TWIR_API'),

    STEAM_API_KEY: optionalStr('STEAM_API_KEY'),
    STEAM_ID: optionalStr('STEAM_ID'),

    ARTIFACTS_API_URL: defaultStr('ARTIFACTS_API_URL', 'https://artifacts.le-xot.dev'),
    ARTIFACTS_API_TOKEN: optionalStr('ARTIFACTS_API_TOKEN'),

    PROXY: optionalStr('PROXY'),

    S3_ENDPOINT: requiredInProdStr('S3_ENDPOINT', 'http://localhost:9000'),
    S3_REGION: defaultStr('S3_REGION', 'auto'),
    S3_ACCESS_KEY_ID: requiredInProdStr('S3_ACCESS_KEY_ID', 'rustfsadmin'),
    S3_SECRET_ACCESS_KEY: requiredInProdStr('S3_SECRET_ACCESS_KEY', 'rustfsadmin'),
    S3_BUCKET: s3Bucket('S3_BUCKET', 'gmd'),

    OTEL_EXPORTER_OTLP_ENDPOINT: optionalStr('OTEL_EXPORTER_OTLP_ENDPOINT'),
    OTEL_SERVICE_NAME: defaultStr('OTEL_SERVICE_NAME', 'gmd-backend'),
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n  - ${errors.join('\n  - ')}`)
  }

  return Object.freeze(parsed)
}

export const env: AppEnv = parseEnv(process.env)
