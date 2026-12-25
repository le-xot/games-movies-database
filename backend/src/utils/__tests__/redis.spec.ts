import { describe, expect, it, mock } from 'bun:test'
import { claimRedisKey, deleteRedisKey, type RedisSender } from '../redis'

describe('redis dedup helpers', () => {
  it('claims a key when Redis answers OK and returns false otherwise', async () => {
    const okClient: RedisSender = { send: mock(async () => 'OK') }
    const takenClient: RedisSender = { send: mock(async () => null) }

    expect(await claimRedisKey(okClient, 'dedup:1', 60)).toBe(true)
    expect(okClient.send).toHaveBeenCalledWith('SET', ['dedup:1', '1', 'EX', '60', 'NX'])
    expect(await claimRedisKey(takenClient, 'dedup:1', 60)).toBe(false)
  })

  it('fails closed on Redis error and calls onError', async () => {
    const onError = mock(() => {})
    const brokenClient: RedisSender = {
      send: mock(async () => {
        throw new Error('redis down')
      }),
    }

    expect(await claimRedisKey(brokenClient, 'dedup:1', 60, onError)).toBe(false)
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('swallows Redis errors on deleteRedisKey and reports via onError', async () => {
    const onError = mock(() => {})
    const brokenClient: RedisSender = {
      send: mock(async () => {
        throw new Error('redis down')
      }),
    }

    await deleteRedisKey(brokenClient, 'dedup:1', onError)
    expect(onError).toHaveBeenCalledTimes(1)
  })
})
