import process from 'node:process'
import { FormatRegistry } from '@sinclair/typebox'
import { Value, ValueErrorType, type ValueError } from '@sinclair/typebox/value'
import { t, type Static } from 'elysia'
import {
  DEFAULT_CORS_ORIGINS,
  PROD_CORS_ORIGINS,
  parseCorsOrigins,
} from '@backend/utils/cors-origins'
import { parseHhMm } from '@backend/utils/time'

const NODE_ENV_VALUES = {
  development: 'development',
  production: 'production',
} as const

const LOG_LEVEL_VALUES = {
  debug: 'debug',
  info: 'info',
  warn: 'warn',
  error: 'error',
} as const

const REASONING_EFFORT_VALUES = {
  empty: '',
  none: 'none',
  low: 'low',
  medium: 'medium',
  high: 'high',
  max: 'max',
} as const

const HTTP_PROTOCOLS = new Set(['http:', 'https:'])
const POSTGRES_PROTOCOLS = new Set(['postgres:', 'postgresql:'])
const REDIS_PROTOCOLS = new Set(['redis:', 'rediss:'])

const TCP_PORT_PATTERN = /^[1-9][0-9]{0,4}$/
const S3_BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/
const TELEGRAM_WEBHOOK_SECRET_PATTERN = /^[A-Za-z0-9_-]{1,256}$/
const DECIMAL_NUMBER_PATTERN = /^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/
const URL_AUTHORITY_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/\\]/
const SAFE_ECHO_FORMATS = new Set([
  'env-tcp-port',
  'env-s3-bucket',
  'env-hhmm',
  'env-latitude',
  'env-longitude',
])

function parseUrlWithProtocols(value: string, protocols: ReadonlySet<string>): URL | null {
  if (/\s/.test(value) || !URL_AUTHORITY_PREFIX_PATTERN.test(value)) return null
  try {
    const parsed = new URL(value)
    return protocols.has(parsed.protocol) && parsed.hostname.length > 0 ? parsed : null
  } catch {
    return null
  }
}

function isHttpUrl(value: string): boolean {
  return parseUrlWithProtocols(value, HTTP_PROTOCOLS) !== null
}

function isHttpOrigin(value: string): boolean {
  return parseUrlWithProtocols(value, HTTP_PROTOCOLS)?.origin === value
}

function isCoordinateInRange(value: string, min: number, max: number): boolean {
  if (!DECIMAL_NUMBER_PATTERN.test(value)) return false
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= min && parsed <= max
}

FormatRegistry.Set('env-http-url', isHttpUrl)
FormatRegistry.Set(
  'env-postgres-url',
  (value) => parseUrlWithProtocols(value, POSTGRES_PROTOCOLS) !== null,
)
FormatRegistry.Set(
  'env-redis-url',
  (value) => parseUrlWithProtocols(value, REDIS_PROTOCOLS) !== null,
)
FormatRegistry.Set('env-cors-origins', (value) => {
  const origins = parseCorsOrigins(value)
  return origins.length > 0 && origins.every(isHttpOrigin)
})
FormatRegistry.Set('env-tcp-port', (value) => {
  if (!TCP_PORT_PATTERN.test(value)) return false
  const port = Number(value)
  return Number.isInteger(port) && port >= 1 && port <= 65535
})
FormatRegistry.Set('env-s3-bucket', (value) => S3_BUCKET_PATTERN.test(value))
FormatRegistry.Set('env-hhmm', (value) => !/\s/.test(value) && parseHhMm(value) !== null)
FormatRegistry.Set('env-telegram-webhook-secret', (value) =>
  TELEGRAM_WEBHOOK_SECRET_PATTERN.test(value),
)
FormatRegistry.Set('env-latitude', (value) => isCoordinateInRange(value, -90, 90))
FormatRegistry.Set('env-longitude', (value) => isCoordinateInRange(value, -180, 180))

const PortSchema = t
  .Transform(
    t.String({
      format: 'env-tcp-port',
      default: '3000',
      description: 'expected TCP port integer between 1 and 65535',
    }),
  )
  .Decode((value) => Number(value))
  .Encode((value) => String(value))

function createEnvSchema(isProd: boolean) {
  return t.Object({
    DATASOURCE_URL: t.String({
      format: 'env-postgres-url',
      description: 'expected valid PostgreSQL URL (postgres:// or postgresql://)',
    }),
    JWT_SECRET: t.String({
      minLength: 1,
      description: 'expected non-empty string',
    }),
    APP_PORT: PortSchema,
    REDIS_URL: t.String({
      format: 'env-redis-url',
      default: 'redis://localhost:6379',
      description: 'expected valid Redis URL (redis:// or rediss://)',
    }),
    CORS_ORIGINS: t.String({
      format: 'env-cors-origins',
      default: isProd ? PROD_CORS_ORIGINS : DEFAULT_CORS_ORIGINS,
      description: 'expected comma-separated list of valid http(s) origins',
    }),

    NODE_ENV: t.Enum(NODE_ENV_VALUES, { default: 'development' }),
    LOG_LEVEL: t.Enum(LOG_LEVEL_VALUES, { default: isProd ? 'info' : 'debug' }),

    TWITCH_CLIENT_ID: t.Optional(t.String({ minLength: 1 })),
    TWITCH_CLIENT_SECRET: t.Optional(t.String({ minLength: 1 })),
    TWITCH_CALLBACK_URL: t.String({
      format: 'env-http-url',
      description: 'expected valid http(s) URL',
    }),

    KICK_CLIENT_ID: t.Optional(t.String({ minLength: 1 })),
    KICK_CLIENT_SECRET: t.Optional(t.String({ minLength: 1 })),
    KICK_CALLBACK_URL: t.Optional(
      t.String({
        format: 'env-http-url',
        description: 'expected valid http(s) URL',
      }),
    ),

    GITHUB_CLIENT_ID: t.Optional(t.String({ minLength: 1 })),
    GITHUB_CLIENT_SECRET: t.Optional(t.String({ minLength: 1 })),
    GITHUB_CALLBACK_URL: t.Optional(
      t.String({
        format: 'env-http-url',
        description: 'expected valid http(s) URL',
      }),
    ),

    TELEGRAM_CLIENT_ID: t.Optional(t.String({ minLength: 1 })),
    TELEGRAM_CLIENT_SECRET: t.Optional(t.String({ minLength: 1 })),
    TELEGRAM_OIDC_REDIRECT_URI: t.String({
      format: 'env-http-url',
      default: 'http://localhost:3000/api/auth/telegram/oidc/callback',
      description: 'expected valid http(s) URL',
    }),
    TELEGRAM_CALLBACK_URL: t.String({
      format: 'env-http-url',
      default: 'http://localhost:5173/auth/callback/telegram',
      description: 'expected valid http(s) URL',
    }),

    TELEGRAM_BOT_TOKEN: t.Optional(t.String({ minLength: 1 })),
    TELEGRAM_BOT_WEBHOOK_URL: t.Optional(
      t.String({
        format: 'env-http-url',
        description: 'expected valid http(s) URL',
      }),
    ),
    TELEGRAM_BOT_WEBHOOK_SECRET: t.Optional(
      t.String({
        format: 'env-telegram-webhook-secret',
        description: 'expected 1-256 characters matching [A-Za-z0-9_-]',
      }),
    ),

    APP_PUBLIC_URL: t.String({
      format: 'env-http-url',
      default: isProd ? 'https://le-xot.dev' : 'http://localhost:5173',
      description: 'expected valid http(s) URL',
    }),

    WORDLE_NOTIFY_MORNING: t.String({
      format: 'env-hhmm',
      default: '12:00',
      description: 'expected time in HH:MM format (00:00-23:59)',
    }),
    WORDLE_NOTIFY_EVENING: t.String({
      format: 'env-hhmm',
      default: '20:00',
      description: 'expected time in HH:MM format (00:00-23:59)',
    }),

    WEATHER_LAT: t.Optional(
      t.String({
        format: 'env-latitude',
        description: 'expected latitude number between -90 and 90',
      }),
    ),
    WEATHER_LON: t.Optional(
      t.String({
        format: 'env-longitude',
        description: 'expected longitude number between -180 and 180',
      }),
    ),
    WEATHER_CITY: t.String({ minLength: 1, default: 'Уфа' }),

    LLM_BASE_URL: t.Optional(
      t.String({
        format: 'env-http-url',
        description: 'expected valid http(s) URL',
      }),
    ),
    LLM_API_KEY: t.Optional(t.String({ minLength: 1 })),
    LLM_MODEL: t.Optional(t.String({ minLength: 1 })),
    LLM_REASONING_EFFORT: t.Enum(REASONING_EFFORT_VALUES, { default: '' }),

    KINOPOISK_API: t.Optional(t.String({ minLength: 1 })),
    TWIR_API: t.Optional(t.String({ minLength: 1 })),

    STEAM_API_KEY: t.Optional(t.String({ minLength: 1 })),
    STEAM_ID: t.Optional(t.String({ minLength: 1 })),

    ARTIFACTS_API_URL: t.String({
      format: 'env-http-url',
      default: 'https://artifacts.le-xot.dev',
      description: 'expected valid http(s) URL',
    }),
    ARTIFACTS_API_TOKEN: t.Optional(t.String({ minLength: 1 })),

    PROXY: t.Optional(
      t.String({
        format: 'env-http-url',
        description: 'expected valid http(s) URL',
      }),
    ),

    S3_ENDPOINT: t.String({
      format: 'env-http-url',
      ...(isProd ? {} : { default: 'http://localhost:9000' }),
      description: 'expected valid http(s) URL',
    }),
    S3_REGION: t.String({ minLength: 1, default: 'auto' }),
    S3_ACCESS_KEY_ID: t.String({
      minLength: 1,
      ...(isProd ? {} : { default: 'rustfsadmin' }),
    }),
    S3_SECRET_ACCESS_KEY: t.String({
      minLength: 1,
      ...(isProd ? {} : { default: 'rustfsadmin' }),
    }),
    S3_BUCKET: t.String({
      format: 'env-s3-bucket',
      default: 'gmd',
      description: 'expected valid S3 bucket name (3-63 lowercase letters, digits, or hyphens)',
    }),

    OTEL_EXPORTER_OTLP_ENDPOINT: t.Optional(
      t.String({
        format: 'env-http-url',
        description: 'expected valid http(s) URL',
      }),
    ),
    OTEL_SERVICE_NAME: t.String({ minLength: 1, default: 'gmd-backend' }),
  })
}

const devEnvSchema = createEnvSchema(false)
const prodEnvSchema = createEnvSchema(true)

const ENV_KEYS = Object.keys(devEnvSchema.properties) as (keyof typeof devEnvSchema.properties)[]
const PROD_ONLY_REQUIRED_KEYS = new Set<string>(
  ENV_KEYS.filter(
    (key) =>
      'default' in devEnvSchema.properties[key] && !('default' in prodEnvSchema.properties[key]),
  ),
)

export type AppEnv = Readonly<Static<typeof prodEnvSchema>>

function extractEnumChoices(schema: ValueError['schema']): string[] | null {
  if (!Array.isArray(schema.anyOf) || schema.anyOf.length === 0) return null
  const choices: string[] = []
  for (const branch of schema.anyOf) {
    if (typeof branch !== 'object' || branch === null || !('const' in branch)) return null
    choices.push(String(branch.const))
  }
  return choices
}

function formatEnvErrors(errors: Iterable<ValueError>, isProd: boolean): string[] {
  const formatted: string[] = []
  const seenKeys = new Set<string>()

  for (const error of errors) {
    const key = error.path.startsWith('/') ? error.path.slice(1) : error.path
    if (!key || seenKeys.has(key)) continue
    seenKeys.add(key)

    if (error.type === ValueErrorType.ObjectRequiredProperty) {
      const suffix = isProd && PROD_ONLY_REQUIRED_KEYS.has(key) ? ' in production' : ''
      formatted.push(`${key}: missing required environment variable${suffix}`)
      continue
    }

    const choices = extractEnumChoices(error.schema)
    if (choices) {
      const formattedChoices = choices.map((choice) => (choice === '' ? '""' : choice)).join(', ')
      formatted.push(
        `${key}: expected one of [${formattedChoices}], got ${JSON.stringify(error.value)}`,
      )
      continue
    }

    const reason =
      typeof error.schema.description === 'string' ? error.schema.description : error.message
    const canEchoValue =
      typeof error.schema.format === 'string' && SAFE_ECHO_FORMATS.has(error.schema.format)
    const valueSuffix = canEchoValue ? `, got ${JSON.stringify(error.value)}` : ''
    formatted.push(`${key}: ${reason}${valueSuffix}`)
  }

  return formatted
}

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const isProd = raw.NODE_ENV?.trim() === 'production'
  const schema = isProd ? prodEnvSchema : devEnvSchema

  const input: Record<string, string> = {}
  for (const key of ENV_KEYS) {
    const value = raw[key]?.trim()
    if (value) {
      input[key] = value
    }
  }

  const defaulted = Value.Default(schema, input)
  const errors = formatEnvErrors(Value.Errors(schema, defaulted), isProd)

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n  - ${errors.join('\n  - ')}`)
  }

  return Object.freeze(Value.Decode(schema, defaulted))
}

export const env: AppEnv = parseEnv(process.env)
