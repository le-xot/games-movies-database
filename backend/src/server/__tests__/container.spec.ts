import { describe, expect, it } from 'bun:test'
import { createContainer } from '@backend/server/container'

describe('createContainer', () => {
  it('wires real services without a Nest DI container', async () => {
    const container = createContainer()

    try {
      // Мусорный токен не должен ни бросать, ни находить пользователя.
      expect(await container.deps.auth.resolve('not-a-jwt')).toBeNull()
      expect(typeof container.deps.weather.getWeatherData).toBe('function')
      expect(typeof container.deps.rateLimit.hit).toBe('function')
      expect(typeof container.deps.health.isReady).toBe('function')

      container.markDraining()
      expect(await container.deps.health.isReady()).toBe(false)
    } finally {
      await container.close()
    }
  })
})
