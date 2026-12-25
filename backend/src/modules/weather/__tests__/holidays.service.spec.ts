import { describe, expect, it, mock } from 'bun:test'
import {
  HolidaysService,
  parseCalendRuHtml,
  parseMyCalendHtml,
} from '@backend/modules/weather/holidays.service'
import type { RedisClient } from 'bun'

const MY_CALEND_HTML = `
<html><body>
  <ul class="holidays-items">
    <li><a href="/h1">Всемирный день ниндзя</a> &nbsp; 2652</li>
    <li>День ванной вечеринки &nbsp; 2642</li>
    <li>День торта &laquo;Захер&raquo; &nbsp; 3191</li>
  </ul>
</body></html>
`

const CALEND_RU_HTML = `
<html><body>
  <span class="title"><a href="/holiday/1/">День пряника</a></span>
  <span class="title"><a href="/holiday/2/">День сетевика</a></span>
</body></html>
`

describe('HolidaysService', () => {
  it('parses my-calend.ru and calend.ru HTML cleanly', () => {
    expect(parseMyCalendHtml(MY_CALEND_HTML)).toEqual([
      'Всемирный день ниндзя',
      'День ванной вечеринки',
      'День торта «Захер»',
    ])
    expect(parseCalendRuHtml(CALEND_RU_HTML)).toEqual(['День пряника', 'День сетевика'])
  })

  it('caches holidays in Redis and skips network on cache hit', async () => {
    const store = new Map<string, string>()
    const redis = {
      send: mock(async (cmd: string, args: string[]) => {
        if (cmd === 'GET') return store.get(args[0]!) ?? null
        if (cmd === 'SET') {
          store.set(args[0]!, args[1]!)
          return 'OK'
        }
        return null
      }),
    }
    const fetchMock = mock(() => Promise.resolve(new Response(MY_CALEND_HTML, { status: 200 })))
    const service = new HolidaysService(redis as unknown as RedisClient, {
      fetch: fetchMock as unknown as typeof fetch,
    })

    const first = await service.getHolidays('2026-12-05')
    expect(first).toContain('Всемирный день ниндзя')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const second = await service.getHolidays('2026-12-05')
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to calend.ru when my-calend.ru fails', async () => {
    const redis = { send: mock(() => Promise.resolve(null)) }
    const fetchMock = mock((url: string | URL | Request) => {
      const target = url instanceof Request ? url.url : url.toString()
      if (target.includes('my-calend.ru')) {
        return Promise.resolve(new Response('blocked', { status: 503 }))
      }
      return Promise.resolve(new Response(CALEND_RU_HTML, { status: 200 }))
    })
    const service = new HolidaysService(redis as unknown as RedisClient, {
      fetch: fetchMock as unknown as typeof fetch,
    })

    const result = await service.getHolidays('2026-12-06')
    expect(result).toEqual(['День пряника', 'День сетевика'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('deduplicates concurrent cache-miss fetches for the same date via Singleflight', async () => {
    const redis = { send: mock(() => Promise.resolve(null)) }
    const { promise: gate, resolve } = Promise.withResolvers<Response>()
    const fetchMock = mock(() => gate)
    const service = new HolidaysService(redis as unknown as RedisClient, {
      fetch: fetchMock as unknown as typeof fetch,
    })

    const first = service.getHolidays('2026-12-07')
    const second = service.getHolidays('2026-12-07')
    resolve(new Response(MY_CALEND_HTML, { status: 200 }))
    const results = await Promise.all([first, second])

    expect(results[0]).toEqual(results[1])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
