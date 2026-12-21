import { describe, expect, it } from 'bun:test'
import { parseEnv } from '@backend/utils/enviroments'

const BASE_ENV = {
  DATASOURCE_URL: 'postgresql://user:pass@localhost:5432/lists',
  JWT_SECRET: 'test-secret',
  TWITCH_CALLBACK_URL: 'http://localhost:5173/auth/callback/twitch',
}

describe('parseEnv S3 configuration', () => {
  it('uses local RustFS defaults and auto region in development', () => {
    const parsed = parseEnv({
      ...BASE_ENV,
      NODE_ENV: 'development',
    })

    expect(parsed.S3_ENDPOINT).toBe('http://localhost:9000')
    expect(parsed.S3_REGION).toBe('auto')
    expect(parsed.S3_ACCESS_KEY_ID).toBe('rustfsadmin')
    expect(parsed.S3_SECRET_ACCESS_KEY).toBe('rustfsadmin')
    expect(parsed.S3_BUCKET_IMAGES).toBe('images')
    expect(parsed.S3_BUCKET_AVATARS).toBe('avatars')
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

  it('accepts Cloudflare R2 endpoint with default auto region in production', () => {
    const parsed = parseEnv({
      ...BASE_ENV,
      NODE_ENV: 'production',
      S3_ENDPOINT: 'https://account123.r2.cloudflarestorage.com',
      S3_ACCESS_KEY_ID: 'r2-access-key',
      S3_SECRET_ACCESS_KEY: 'r2-secret-key',
    })

    expect(parsed.S3_ENDPOINT).toBe('https://account123.r2.cloudflarestorage.com')
    expect(parsed.S3_REGION).toBe('auto')
    expect(parsed.S3_ACCESS_KEY_ID).toBe('r2-access-key')
    expect(parsed.S3_SECRET_ACCESS_KEY).toBe('r2-secret-key')
  })

  it('respects explicit S3_REGION and bucket overrides', () => {
    const parsed = parseEnv({
      ...BASE_ENV,
      NODE_ENV: 'production',
      S3_ENDPOINT: 'https://account123.r2.cloudflarestorage.com',
      S3_REGION: 'weur',
      S3_ACCESS_KEY_ID: 'r2-access-key',
      S3_SECRET_ACCESS_KEY: 'r2-secret-key',
      S3_BUCKET_IMAGES: 'gmd-images',
      S3_BUCKET_AVATARS: 'gmd-avatars',
    })

    expect(parsed.S3_REGION).toBe('weur')
    expect(parsed.S3_BUCKET_IMAGES).toBe('gmd-images')
    expect(parsed.S3_BUCKET_AVATARS).toBe('gmd-avatars')
  })
})
