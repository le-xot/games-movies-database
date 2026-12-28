import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DEFAULT_CORS_ORIGINS, PROD_CORS_ORIGINS } from '@backend/utils/cors-origins'
import { parseEnv } from '@backend/utils/env'

const BASE_ENV = {
  DATASOURCE_URL: 'postgresql://user:pass@localhost:5432/lists',
  JWT_SECRET: 'test-secret',
  TWITCH_CALLBACK_URL: 'http://localhost:5173/auth/callback/twitch',
}

const PROD_BASE_ENV = {
  ...BASE_ENV,
  NODE_ENV: 'production',
  S3_ENDPOINT: 'https://account123.r2.cloudflarestorage.com',
  S3_ACCESS_KEY_ID: 'r2-access-key',
  S3_SECRET_ACCESS_KEY: 'r2-secret-key',
}

describe('parseEnv defaults and NODE_ENV behavior', () => {
  it('applies development defaults when only required vars are set', () => {
    const parsed = parseEnv(BASE_ENV)

    expect(parsed.NODE_ENV).toBe('development')
    expect(parsed.LOG_LEVEL).toBe('debug')
    expect(parsed.APP_PORT).toBe(3000)
    expect(parsed.REDIS_URL).toBe('redis://localhost:6379')
    expect(parsed.CORS_ORIGINS).toBe(DEFAULT_CORS_ORIGINS)
    expect(parsed.TELEGRAM_OIDC_REDIRECT_URI).toBe(
      'http://localhost:3000/api/auth/telegram/oidc/callback',
    )
    expect(parsed.TELEGRAM_CALLBACK_URL).toBe('http://localhost:5173/auth/callback/telegram')
    expect(parsed.APP_PUBLIC_URL).toBe('http://localhost:5173')
    expect(parsed.WORDLE_NOTIFY_MORNING).toBe('12:00')
    expect(parsed.WORDLE_NOTIFY_EVENING).toBe('20:00')
    expect(parsed.WEATHER_CITY).toBe('Уфа')
    expect(parsed.LLM_REASONING_EFFORT).toBe('')
    expect(parsed.ARTIFACTS_API_URL).toBe('https://artifacts.le-xot.dev')
    expect(parsed.S3_ENDPOINT).toBe('http://localhost:9000')
    expect(parsed.S3_REGION).toBe('auto')
    expect(parsed.S3_ACCESS_KEY_ID).toBe('rustfsadmin')
    expect(parsed.S3_SECRET_ACCESS_KEY).toBe('rustfsadmin')
    expect(parsed.S3_BUCKET).toBe('gmd')
    expect(parsed.OTEL_SERVICE_NAME).toBe('gmd-backend')

    expect(parsed.TWITCH_CLIENT_ID).toBeUndefined()
    expect(parsed.KICK_CALLBACK_URL).toBeUndefined()
    expect(parsed.TELEGRAM_BOT_WEBHOOK_URL).toBeUndefined()
    expect(parsed.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined()
    expect(Object.isFrozen(parsed)).toBe(true)
  })

  it('applies production defaults when NODE_ENV=production', () => {
    const parsed = parseEnv(PROD_BASE_ENV)

    expect(parsed.NODE_ENV).toBe('production')
    expect(parsed.LOG_LEVEL).toBe('info')
    expect(parsed.CORS_ORIGINS).toBe(PROD_CORS_ORIGINS)
    expect(parsed.APP_PUBLIC_URL).toBe('https://le-xot.dev')
    expect(parsed.S3_REGION).toBe('auto')
    expect(parsed.S3_BUCKET).toBe('gmd')
  })

  it('requires S3 endpoint and credentials in production', () => {
    expect(() =>
      parseEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
      }),
    ).toThrow(
      /S3_ENDPOINT: missing required environment variable in production[\s\S]*S3_ACCESS_KEY_ID: missing required environment variable in production[\s\S]*S3_SECRET_ACCESS_KEY: missing required environment variable in production/,
    )
  })

  it('rejects whitespace-only required vars in development and production', () => {
    expect(() =>
      parseEnv({
        DATASOURCE_URL: '   ',
        JWT_SECRET: '   ',
        TWITCH_CALLBACK_URL: '',
      }),
    ).toThrow(
      /DATASOURCE_URL: missing required environment variable[\s\S]*JWT_SECRET: missing required environment variable[\s\S]*TWITCH_CALLBACK_URL: missing required environment variable/,
    )

    expect(() =>
      parseEnv({
        ...BASE_ENV,
        NODE_ENV: 'production',
        S3_ENDPOINT: '   ',
        S3_ACCESS_KEY_ID: '   ',
        S3_SECRET_ACCESS_KEY: '',
      }),
    ).toThrow(
      /S3_ENDPOINT: missing required environment variable in production[\s\S]*S3_ACCESS_KEY_ID: missing required environment variable in production[\s\S]*S3_SECRET_ACCESS_KEY: missing required environment variable in production/,
    )
  })

  it('strips unknown OS variables from the parsed object', () => {
    const parsed = parseEnv({
      ...BASE_ENV,
      PATH: '/usr/bin',
      UNRELATED_SECRET: 'nope',
    })

    expect('PATH' in parsed).toBe(false)
    expect('UNRELATED_SECRET' in parsed).toBe(false)
  })

  it('normalizes empty and whitespace strings to defaults or undefined', () => {
    const parsed = parseEnv({
      ...BASE_ENV,
      NODE_ENV: '   ',
      LOG_LEVEL: '',
      APP_PORT: '  ',
      S3_BUCKET: '',
      S3_REGION: '   ',
      LLM_REASONING_EFFORT: '',
      TELEGRAM_BOT_WEBHOOK_URL: '',
      TELEGRAM_BOT_WEBHOOK_SECRET: '   ',
      LLM_BASE_URL: '',
      PROXY: '',
      OTEL_EXPORTER_OTLP_ENDPOINT: '',
    })

    expect(parsed.NODE_ENV).toBe('development')
    expect(parsed.LOG_LEVEL).toBe('debug')
    expect(parsed.APP_PORT).toBe(3000)
    expect(parsed.S3_BUCKET).toBe('gmd')
    expect(parsed.S3_REGION).toBe('auto')
    expect(parsed.LLM_REASONING_EFFORT).toBe('')
    expect(parsed.TELEGRAM_BOT_WEBHOOK_URL).toBeUndefined()
    expect(parsed.TELEGRAM_BOT_WEBHOOK_SECRET).toBeUndefined()
    expect(parsed.LLM_BASE_URL).toBeUndefined()
    expect(parsed.PROXY).toBeUndefined()
    expect(parsed.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined()
  })

  it('trims surrounding whitespace in provided values', () => {
    const parsed = parseEnv({
      ...PROD_BASE_ENV,
      NODE_ENV: '  production  ',
      APP_PORT: ' 8080 ',
      S3_REGION: ' weur ',
      S3_BUCKET: '  gmd-custom  ',
    })

    expect(parsed.NODE_ENV).toBe('production')
    expect(parsed.APP_PORT).toBe(8080)
    expect(parsed.S3_REGION).toBe('weur')
    expect(parsed.S3_BUCKET).toBe('gmd-custom')
  })

  it('parses backend/.env.example without errors', () => {
    const examplePath = resolve(import.meta.dir, '../../../.env.example')
    const raw: Record<string, string> = {}

    for (const line of readFileSync(examplePath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq === -1) continue
      const key = trimmed.slice(0, eq).trim()
      const value = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^(['"])(.*)\1$/, '$2')
      raw[key] = value
    }

    const parsed = parseEnv(raw)
    expect(parsed.NODE_ENV).toBe('development')
    expect(parsed.APP_PORT).toBe(3000)
    expect(parsed.S3_BUCKET).toBe('gmd')
    expect(parsed.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined()
  })
})

describe('parseEnv APP_PORT validation', () => {
  it('accepts valid port boundaries (1..65535)', () => {
    expect(parseEnv({ ...BASE_ENV, APP_PORT: '1' }).APP_PORT).toBe(1)
    expect(parseEnv({ ...BASE_ENV, APP_PORT: '3000' }).APP_PORT).toBe(3000)
    expect(parseEnv({ ...BASE_ENV, APP_PORT: '65535' }).APP_PORT).toBe(65535)
  })

  it.each(['0', '-1', '65536', '3000.5', 'abc', 'true', '03000', '3000px'])(
    'rejects invalid APP_PORT %p',
    (invalidPort) => {
      expect(() => parseEnv({ ...BASE_ENV, APP_PORT: invalidPort })).toThrow(
        /APP_PORT: expected TCP port integer between 1 and 65535/,
      )
    },
  )
})

describe('parseEnv URL and origin validation', () => {
  it('accepts postgres://, rediss://, IPv6, and K8s internal service URLs', () => {
    const parsed = parseEnv({
      ...PROD_BASE_ENV,
      DATASOURCE_URL: 'postgres://user:pass@pg-rw.db.svc:5432/gmd?sslmode=require',
      REDIS_URL: 'rediss://:secret@redis.example.com:6380/0',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://alloy.observability.svc:4318',
      PROXY: 'http://[::1]:8888/fetch',
      LLM_BASE_URL: 'https://api.deepseek.com/v1',
      TELEGRAM_BOT_WEBHOOK_URL: 'https://le-xot.dev/api/telegram/webhook',
      KICK_CALLBACK_URL: 'https://le-xot.dev/auth/callback/kick',
      GITHUB_CALLBACK_URL: 'https://le-xot.dev/auth/callback/github',
    })

    expect(parsed.DATASOURCE_URL).toBe('postgres://user:pass@pg-rw.db.svc:5432/gmd?sslmode=require')
    expect(parsed.REDIS_URL).toBe('rediss://:secret@redis.example.com:6380/0')
    expect(parsed.OTEL_EXPORTER_OTLP_ENDPOINT).toBe('http://alloy.observability.svc:4318')
    expect(parsed.PROXY).toBe('http://[::1]:8888/fetch')
  })

  it('omits raw values for invalid URL fields so credentials never leak to startup logs', () => {
    let caught: Error | undefined
    try {
      parseEnv({
        ...BASE_ENV,
        DATASOURCE_URL: 'http://admin:supersecret@localhost:5432/lists',
        REDIS_URL: 'http://:redispass@localhost:6379',
        PROXY: 'socks5://proxyuser:proxysecret@proxy.local:1080?key=proxyquerysecret',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'https://oteluser:p#ssword@alloy.observability.svc:4318',
        LLM_BASE_URL: 'https:/llmuser:llmpass@api.example.com/v1?key=ai-secret&token=tok-secret',
        TELEGRAM_BOT_WEBHOOK_URL: 'ftp://botuser:botpass@le-xot.dev/webhook#access_token=fragsec',
      })
    } catch (error) {
      caught = error as Error
    }

    expect(caught).toBeDefined()
    expect(caught?.message).toContain(
      'DATASOURCE_URL: expected valid PostgreSQL URL (postgres:// or postgresql://)',
    )
    expect(caught?.message).toContain('REDIS_URL: expected valid Redis URL (redis:// or rediss://)')
    expect(caught?.message).toContain('PROXY: expected valid http(s) URL')
    expect(caught?.message).toContain('OTEL_EXPORTER_OTLP_ENDPOINT: expected valid http(s) URL')
    expect(caught?.message).toContain('LLM_BASE_URL: expected valid http(s) URL')
    expect(caught?.message).toContain('TELEGRAM_BOT_WEBHOOK_URL: expected valid http(s) URL')
    for (const leaked of [
      'supersecret',
      'redispass',
      'proxysecret',
      'proxyquerysecret',
      'p#ssword',
      'llmpass',
      'ai-secret',
      'tok-secret',
      'botpass',
      'fragsec',
    ]) {
      expect(caught?.message).not.toContain(leaked)
    }
  })

  it.each([
    'not-a-url',
    'ftp://example.com',
    'http://',
    'http:///path',
    'https:/le-xot.dev/api/telegram/webhook',
    'https:le-xot.dev',
    'http:\\\\example.com',
    'https://a.dev/b c',
  ])('rejects invalid http(s) URL %p across required and optional URL fields', (badUrl) => {
    expect(() =>
      parseEnv({
        ...BASE_ENV,
        TWITCH_CALLBACK_URL: badUrl,
        LLM_BASE_URL: badUrl,
        OTEL_EXPORTER_OTLP_ENDPOINT: badUrl,
      }),
    ).toThrow(
      /TWITCH_CALLBACK_URL: expected valid http\(s\) URL[\s\S]*LLM_BASE_URL: expected valid http\(s\) URL[\s\S]*OTEL_EXPORTER_OTLP_ENDPOINT: expected valid http\(s\) URL/,
    )
  })

  it('validates CORS_ORIGINS entries as canonical http(s) origins', () => {
    const parsed = parseEnv({
      ...BASE_ENV,
      CORS_ORIGINS: 'http://localhost:3000, https://le-xot.dev',
    })
    expect(parsed.CORS_ORIGINS).toBe('http://localhost:3000, https://le-xot.dev')

    for (const invalidCors of [
      ',,,',
      'https://le-xot.dev, ftp://bad.example',
      'https://le-xot.dev/',
      'https://le-xot.dev/app',
      'https://LE-XOT.DEV',
      'https://le-xot.dev:443',
      'https://le-xot.dev?foo=1',
      'https://le-xot.dev#top',
    ]) {
      expect(() => parseEnv({ ...BASE_ENV, CORS_ORIGINS: invalidCors })).toThrow(
        /CORS_ORIGINS: expected comma-separated list of valid http\(s\) origins/,
      )
    }
  })
})

describe('parseEnv S3_BUCKET validation', () => {
  it('accepts valid 3..63 char bucket names', () => {
    const maxBucket = 'a'.repeat(63)
    expect(parseEnv({ ...BASE_ENV, S3_BUCKET: 'gmd' }).S3_BUCKET).toBe('gmd')
    expect(parseEnv({ ...BASE_ENV, S3_BUCKET: '0-gmd-bucket-9' }).S3_BUCKET).toBe('0-gmd-bucket-9')
    expect(parseEnv({ ...BASE_ENV, S3_BUCKET: maxBucket }).S3_BUCKET).toBe(maxBucket)
  })

  it.each(['ab', 'a'.repeat(64), 'Gmd', '-gmd', 'gmd-', 'gmd_bucket', 'gmd.bucket', 'gmd bucket'])(
    'rejects invalid S3_BUCKET %p',
    (invalidBucket) => {
      expect(() => parseEnv({ ...BASE_ENV, S3_BUCKET: invalidBucket })).toThrow(
        /S3_BUCKET: expected valid S3 bucket name/,
      )
    },
  )
})

describe('parseEnv enums, times, webhook secret, and coordinates', () => {
  it('validates NODE_ENV, LOG_LEVEL, and LLM_REASONING_EFFORT choices', () => {
    for (const effort of ['', 'none', 'low', 'medium', 'high', 'max'] as const) {
      expect(parseEnv({ ...BASE_ENV, LLM_REASONING_EFFORT: effort }).LLM_REASONING_EFFORT).toBe(
        effort,
      )
    }

    expect(() =>
      parseEnv({
        ...BASE_ENV,
        NODE_ENV: 'staging',
        LOG_LEVEL: 'trace',
        LLM_REASONING_EFFORT: 'ultra',
      }),
    ).toThrow(
      /NODE_ENV: expected one of \[development, production\], got "staging"[\s\S]*LOG_LEVEL: expected one of \[debug, info, warn, error\], got "trace"[\s\S]*LLM_REASONING_EFFORT: expected one of \["", none, low, medium, high, max\], got "ultra"/,
    )
  })

  it('validates WORDLE_NOTIFY_MORNING and WORDLE_NOTIFY_EVENING in HH:MM format', () => {
    const parsed = parseEnv({
      ...BASE_ENV,
      WORDLE_NOTIFY_MORNING: '00:00',
      WORDLE_NOTIFY_EVENING: '23:59',
    })
    expect(parsed.WORDLE_NOTIFY_MORNING).toBe('00:00')
    expect(parsed.WORDLE_NOTIFY_EVENING).toBe('23:59')

    expect(() =>
      parseEnv({
        ...BASE_ENV,
        WORDLE_NOTIFY_MORNING: '9:05',
        WORDLE_NOTIFY_EVENING: '24:00',
      }),
    ).toThrow(
      /WORDLE_NOTIFY_MORNING: expected time in HH:MM format[\s\S]*WORDLE_NOTIFY_EVENING: expected time in HH:MM format/,
    )
  })

  it('validates TELEGRAM_BOT_WEBHOOK_SECRET pattern and length without leaking value', () => {
    const maxSecret = 'A_z-09'.repeat(42) + 'abcd'
    expect(maxSecret.length).toBe(256)
    expect(
      parseEnv({ ...BASE_ENV, TELEGRAM_BOT_WEBHOOK_SECRET: maxSecret }).TELEGRAM_BOT_WEBHOOK_SECRET,
    ).toBe(maxSecret)

    let caught: Error | undefined
    try {
      parseEnv({ ...BASE_ENV, TELEGRAM_BOT_WEBHOOK_SECRET: 'bad$secret!' })
    } catch (error) {
      caught = error as Error
    }
    expect(caught?.message).toContain(
      'TELEGRAM_BOT_WEBHOOK_SECRET: expected 1-256 characters matching [A-Za-z0-9_-]',
    )
    expect(caught?.message).not.toContain('bad$secret!')

    expect(() => parseEnv({ ...BASE_ENV, TELEGRAM_BOT_WEBHOOK_SECRET: 'a'.repeat(257) })).toThrow(
      /TELEGRAM_BOT_WEBHOOK_SECRET: expected 1-256 characters matching/,
    )
  })

  it('validates WEATHER_LAT and WEATHER_LON numeric boundaries', () => {
    const min = parseEnv({ ...BASE_ENV, WEATHER_LAT: '-90', WEATHER_LON: '-180' })
    expect(min.WEATHER_LAT).toBe('-90')
    expect(min.WEATHER_LON).toBe('-180')

    const max = parseEnv({ ...BASE_ENV, WEATHER_LAT: '90', WEATHER_LON: '180' })
    expect(max.WEATHER_LAT).toBe('90')
    expect(max.WEATHER_LON).toBe('180')

    const zero = parseEnv({ ...BASE_ENV, WEATHER_LAT: '0', WEATHER_LON: '0' })
    expect(zero.WEATHER_LAT).toBe('0')
    expect(zero.WEATHER_LON).toBe('0')

    expect(() => parseEnv({ ...BASE_ENV, WEATHER_LAT: '90.1', WEATHER_LON: '-180.5' })).toThrow(
      /WEATHER_LAT: expected latitude number between -90 and 90[\s\S]*WEATHER_LON: expected longitude number between -180 and 180/,
    )
    expect(() => parseEnv({ ...BASE_ENV, WEATHER_LAT: 'NaN', WEATHER_LON: 'abc' })).toThrow(
      /WEATHER_LAT: expected latitude number between -90 and 90[\s\S]*WEATHER_LON: expected longitude number between -180 and 180/,
    )
  })
})

describe('parseEnv unified error reporting', () => {
  it('aggregates all missing and invalid fields into one error without duplicate lines per key', () => {
    let caught: Error | undefined
    try {
      parseEnv({
        NODE_ENV: 'test',
        APP_PORT: '99999',
        S3_BUCKET: 'Invalid_Bucket',
      })
    } catch (error) {
      caught = error as Error
    }

    expect(caught).toBeDefined()
    const lines = caught!.message.split('\n').slice(1)

    expect(caught!.message).toStartWith('Invalid environment configuration:\n')
    expect(lines).toEqual([
      '  - DATASOURCE_URL: missing required environment variable',
      '  - JWT_SECRET: missing required environment variable',
      '  - TWITCH_CALLBACK_URL: missing required environment variable',
      '  - APP_PORT: expected TCP port integer between 1 and 65535, got "99999"',
      '  - NODE_ENV: expected one of [development, production], got "test"',
      '  - S3_BUCKET: expected valid S3 bucket name (3-63 lowercase letters, digits, or hyphens), got "Invalid_Bucket"',
    ])
  })
})
