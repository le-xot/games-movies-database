import { describe, expect, it } from 'bun:test'
import { createOptimisticSync } from '@/utils/optimistic-sync'

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('createOptimisticSync', () => {
  it('updates UI immediately and commits once after debounce delay', async () => {
    const ui = new Map<number, boolean>()
    const commits: Array<{ key: number; value: boolean }> = []
    let settledCount = 0

    const sync = createOptimisticSync<number, boolean>({
      delayMs: 30,
      commit: async (key, value) => {
        commits.push({ key, value })
      },
      onChange: (key, value) => ui.set(key, value),
      onSettled: (key) => {
        ui.delete(key)
        settledCount += 1
      },
    })

    sync.set(1, { confirmed: false, desired: true })
    expect(ui.get(1)).toBe(true)
    expect(commits).toEqual([])

    await wait(55)
    expect(commits).toEqual([{ key: 1, value: true }])
    expect(ui.has(1)).toBe(false)
    expect(settledCount).toBe(1)
  })

  it('sends zero requests when toggled back to confirmed before delay elapses', async () => {
    const ui = new Map<number, boolean>()
    const commits: Array<{ key: number; value: boolean }> = []

    const sync = createOptimisticSync<number, boolean>({
      delayMs: 40,
      commit: async (key, value) => {
        commits.push({ key, value })
      },
      onChange: (key, value) => ui.set(key, value),
      onSettled: (key) => ui.delete(key),
    })

    sync.set(1, { confirmed: false, desired: true })
    expect(ui.get(1)).toBe(true)

    await wait(15)
    sync.set(1, { confirmed: false, desired: false })
    expect(ui.has(1)).toBe(false)

    await wait(60)
    expect(commits).toEqual([])
  })

  it('coalesces rapid multi-step changes into a single commit', async () => {
    const ui = new Map<number, string | null>()
    const commits: Array<{ key: number; value: string | null }> = []

    const sync = createOptimisticSync<number, string | null>({
      delayMs: 35,
      commit: async (key, value) => {
        commits.push({ key, value })
      },
      onChange: (key, value) => ui.set(key, value),
      onSettled: (key) => ui.delete(key),
    })

    sync.set(7, { confirmed: null, desired: 'DISLIKE' })
    await wait(10)
    sync.set(7, { confirmed: null, desired: 'BEER' })
    await wait(10)
    sync.set(7, { confirmed: null, desired: 'RECOMMEND' })

    expect(ui.get(7)).toBe('RECOMMEND')
    expect(commits).toEqual([])

    await wait(60)
    expect(commits).toEqual([{ key: 7, value: 'RECOMMEND' }])
  })

  it('syncs a follow-up toggle made while a commit is already in flight', async () => {
    const ui = new Map<number, boolean>()
    const commits: Array<{ key: number; value: boolean }> = []

    const sync = createOptimisticSync<number, boolean>({
      delayMs: 25,
      commit: async (key, value) => {
        commits.push({ key, value })
        await wait(30)
      },
      onChange: (key, value) => ui.set(key, value),
      onSettled: (key) => ui.delete(key),
    })

    sync.set(1, { confirmed: false, desired: true })
    await wait(35) // first commit started and is in flight
    sync.set(1, { confirmed: false, desired: false })
    expect(ui.get(1)).toBe(false)

    await wait(90) // first finishes, follow-up debounces and commits
    expect(commits).toEqual([
      { key: 1, value: true },
      { key: 1, value: false },
    ])
    expect(ui.has(1)).toBe(false)
  })

  it('rolls back and calls onError when commit rejects', async () => {
    const ui = new Map<number, boolean>()
    const errors: Array<{ key: number; confirmed: boolean }> = []

    const sync = createOptimisticSync<number, boolean>({
      delayMs: 20,
      commit: async () => {
        throw new Error('boom')
      },
      onChange: (key, value) => ui.set(key, value),
      onSettled: (key) => ui.delete(key),
      onError: (key, _err, confirmed) => errors.push({ key, confirmed }),
    })

    sync.set(3, { confirmed: false, desired: true })
    expect(ui.get(3)).toBe(true)

    await wait(45)
    expect(ui.has(3)).toBe(false)
    expect(errors).toEqual([{ key: 3, confirmed: false }])
  })
})
