import { afterEach, describe, expect, it, jest, mock, spyOn } from 'bun:test'
import { Logger } from '@backend/utils/logger'
import { Scheduler } from '@backend/utils/scheduler'

describe('Scheduler', () => {
  afterEach(() => {
    jest.useRealTimers()
  })

  it('validates registration arguments', () => {
    const scheduler = new Scheduler()
    expect(() => scheduler.register({ name: 'bad', everyMinutes: 0, run: () => {} })).toThrow()
    expect(() => scheduler.register({ name: 'bad', everyMinutes: 1.5, run: () => {} })).toThrow()
    expect(() =>
      scheduler.register({ name: 'bad-neg', everyMinutes: 5, offsetMinutes: -1, run: () => {} }),
    ).toThrow()
    expect(() =>
      scheduler.register({ name: 'bad-high', everyMinutes: 5, offsetMinutes: 5, run: () => {} }),
    ).toThrow()
    expect(() =>
      scheduler.register({ name: 'bad-frac', everyMinutes: 5, offsetMinutes: 1.5, run: () => {} }),
    ).toThrow()

    scheduler.register({ name: 'dup', everyMinutes: 1, run: () => {} })
    expect(() => scheduler.register({ name: 'dup', everyMinutes: 5, run: () => {} })).toThrow()
  })

  it('runs only jobs whose everyMinutes divides the tick minute', async () => {
    const calls: string[] = []
    const scheduler = new Scheduler()
      .register({ name: 'every-1', everyMinutes: 1, run: () => void calls.push('1') })
      .register({ name: 'every-5', everyMinutes: 5, run: () => void calls.push('5') })
      .register({ name: 'every-60', everyMinutes: 60, run: () => void calls.push('60') })

    await scheduler.tick(new Date('2026-09-20T10:01:00.000Z'))
    expect(calls).toEqual(['1'])

    calls.length = 0
    await scheduler.tick(new Date('2026-09-20T10:05:00.000Z'))
    expect(calls).toEqual(['1', '5'])

    calls.length = 0
    await scheduler.tick(new Date('2026-09-20T11:00:00.000Z'))
    expect(calls).toEqual(['1', '5', '60'])
  })

  it('shifts periodic jobs by offsetMinutes without affecting zero-offset jobs', async () => {
    const calls: string[] = []
    const scheduler = new Scheduler()
      .register({ name: 'every-1', everyMinutes: 1, run: () => void calls.push('1') })
      .register({
        name: 'weather',
        everyMinutes: 5,
        offsetMinutes: 3,
        run: () => void calls.push('weather'),
      })

    await scheduler.tick(new Date('2026-09-20T10:00:00.000Z'))
    expect(calls).toEqual(['1'])

    calls.length = 0
    await scheduler.tick(new Date('2026-09-20T10:03:00.000Z'))
    expect(calls).toEqual(['1', 'weather'])

    calls.length = 0
    await scheduler.tick(new Date('2026-09-20T10:05:00.000Z'))
    expect(calls).toEqual(['1'])

    calls.length = 0
    await scheduler.tick(new Date('2026-09-20T10:08:00.000Z'))
    expect(calls).toEqual(['1', 'weather'])
  })

  it('isolates errors so a failing job does not block other jobs', async () => {
    const errorSpy = spyOn(Logger.prototype, 'error').mockImplementation(() => {})
    const healthy = mock(() => {})
    const scheduler = new Scheduler()
      .register({
        name: 'broken',
        everyMinutes: 1,
        run: () => {
          throw new Error('boom')
        },
      })
      .register({ name: 'healthy', everyMinutes: 1, run: healthy })

    try {
      await scheduler.tick(new Date('2026-09-20T10:00:00.000Z'))
      expect(healthy).toHaveBeenCalledTimes(1)
      expect(errorSpy).toHaveBeenCalledTimes(1)
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('skips overlapping ticks while a job is still in flight', async () => {
    let release!: () => void
    let callCount = 0
    const run = mock(() => {
      callCount += 1
      if (callCount === 1) {
        return new Promise<void>((resolve) => {
          release = resolve
        })
      }
      return Promise.resolve()
    })
    const scheduler = new Scheduler().register({ name: 'slow', everyMinutes: 1, run })

    const first = scheduler.tick(new Date('2026-09-20T10:00:00.000Z'))
    await scheduler.tick(new Date('2026-09-20T10:01:00.000Z'))
    expect(run).toHaveBeenCalledTimes(1)

    release()
    await first

    await scheduler.tick(new Date('2026-09-20T10:02:00.000Z'))
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('runs onStart hooks on init, aligns ticks to the minute boundary, and stops on destroy', async () => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2026-09-20T10:00:40.000Z')) // 20s until 10:01:00

    const startup = mock(() => {})
    const everyMinute = mock(() => {})
    const everyFive = mock(() => {})

    const scheduler = new Scheduler()
      .register({
        name: 'with-custom-start',
        everyMinutes: 1,
        onStart: startup,
        run: everyMinute,
      })
      .register({
        name: 'with-self-start',
        everyMinutes: 5,
        onStart: true,
        run: everyFive,
      })

    scheduler.onModuleInit()
    await jest.advanceTimersByTimeAsync(0)
    expect(startup).toHaveBeenCalledTimes(1)
    expect(everyMinute).toHaveBeenCalledTimes(0)
    expect(everyFive).toHaveBeenCalledTimes(1)

    // 19s later: still 10:00:59, not yet the minute boundary
    await jest.advanceTimersByTimeAsync(19_000)
    expect(everyMinute).toHaveBeenCalledTimes(0)

    // +1s -> 10:01:00 exact boundary
    await jest.advanceTimersByTimeAsync(1_000)
    expect(everyMinute).toHaveBeenCalledTimes(1)
    expect(everyMinute).toHaveBeenLastCalledWith(new Date('2026-09-20T10:01:00.000Z'))
    expect(everyFive).toHaveBeenCalledTimes(1)

    // +4 minutes -> 10:05:00
    await jest.advanceTimersByTimeAsync(240_000)
    expect(everyMinute).toHaveBeenCalledTimes(5)
    expect(everyFive).toHaveBeenCalledTimes(2)

    await scheduler.onModuleDestroy()
    await jest.advanceTimersByTimeAsync(300_000)
    expect(everyMinute).toHaveBeenCalledTimes(5)
    expect(everyFive).toHaveBeenCalledTimes(2)
  })

  it('waits for in-flight jobs to finish before resolving onModuleDestroy', async () => {
    let release!: () => void
    let finished = false
    const scheduler = new Scheduler().register({
      name: 'draining-job',
      everyMinutes: 1,
      run: () =>
        new Promise<void>((resolve) => {
          release = () => {
            finished = true
            resolve()
          }
        }),
    })

    const tickPromise = scheduler.tick(new Date('2026-09-20T10:00:00.000Z'))
    let destroyResolved = false
    const destroyPromise = scheduler.onModuleDestroy().then(() => {
      destroyResolved = true
    })

    await Promise.resolve()
    expect(destroyResolved).toBe(false)
    expect(finished).toBe(false)

    release()
    await destroyPromise
    await tickPromise
    expect(destroyResolved).toBe(true)
    expect(finished).toBe(true)
  })
})
