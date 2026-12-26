import { describe, expect, it } from 'bun:test'
import {
  ACCOUNT_CONNECTIONS_QUERY_KEY,
  RECORDS_QUERY_KEYS,
  STUDIO_ARTIFACTS_QUERY_KEY,
  STUDIO_STEAM_QUERY_KEY,
  STUDIO_USERS_QUERY_KEY,
  TELEGRAM_BOT_INFO_QUERY_KEY,
  WEATHER_NOTIFICATION_QUERY_KEY,
  WORDLE_NOTIFICATION_QUERY_KEY,
} from '@/composables/query-keys'

describe('RECORDS_QUERY_KEYS', () => {
  it('maps every genre to its query key', () => {
    expect(RECORDS_QUERY_KEYS).toEqual({
      GAME: 'games',
      MOVIE: 'movie',
      ANIME: 'anime',
      CARTOON: 'cartoon',
      SERIES: 'series',
    })
  })
})

describe('canonical query keys', () => {
  it('exports studio, account, and notification keys with distinct values', () => {
    const keys = [
      STUDIO_USERS_QUERY_KEY,
      STUDIO_STEAM_QUERY_KEY,
      STUDIO_ARTIFACTS_QUERY_KEY,
      ACCOUNT_CONNECTIONS_QUERY_KEY,
      TELEGRAM_BOT_INFO_QUERY_KEY,
      WORDLE_NOTIFICATION_QUERY_KEY,
      WEATHER_NOTIFICATION_QUERY_KEY,
    ]

    expect(keys).toEqual([
      'studio-users',
      'studio-steam',
      'studio-artifacts',
      'account-connections',
      'telegram/bot-info',
      'wordle/notification',
      'weather/notification',
    ])
    expect(new Set(keys).size).toBe(keys.length)
  })
})
