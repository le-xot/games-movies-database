import { describe, expect, it, mock } from 'bun:test'
import { createShutdownHandler } from '@backend/server/shutdown'

describe('createShutdownHandler', () => {
  it('drains, closes sockets, stops server, closes container, and exits 0 in order', async () => {
    const steps: string[] = []
    const exit = mock((code: number) => {
      steps.push(`exit:${code}`)
    })

    const shutdown = createShutdownHandler({
      drainDelayMs: 5,
      forceExitTimeoutMs: 1_000,
      markDraining: () => {
        steps.push('drain')
      },
      closeSockets: () => {
        steps.push('close-ws')
      },
      stopServer: async () => {
        steps.push('stop-server')
      },
      closeContainer: async () => {
        steps.push('close-container')
      },
      exit,
    })

    await shutdown('SIGTERM')

    expect(steps).toEqual(['drain', 'close-ws', 'stop-server', 'close-container', 'exit:0'])
    expect(exit).toHaveBeenCalledWith(0)
  })

  it('is idempotent when multiple signals arrive concurrently', async () => {
    let drainCalls = 0
    let stopCalls = 0

    const shutdown = createShutdownHandler({
      drainDelayMs: 10,
      forceExitTimeoutMs: 1_000,
      markDraining: () => {
        drainCalls += 1
      },
      closeSockets: () => {},
      stopServer: async () => {
        stopCalls += 1
      },
      closeContainer: async () => {},
      exit: () => {},
    })

    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT')])

    expect(drainCalls).toBe(1)
    expect(stopCalls).toBe(1)
  })

  it('forces exit(1) when shutdown hangs past forceExitTimeoutMs', async () => {
    const exit = mock((_code: number) => {})
    const pendingStop = Promise.withResolvers<void>()

    const shutdown = createShutdownHandler({
      drainDelayMs: 0,
      forceExitTimeoutMs: 20,
      markDraining: () => {},
      closeSockets: () => {},
      stopServer: () => pendingStop.promise,
      closeContainer: async () => {},
      exit,
    })

    const running = shutdown('SIGTERM')
    await new Promise((resolve) => setTimeout(resolve, 40))

    expect(exit).toHaveBeenCalledWith(1)

    pendingStop.resolve()
    await running
  })
})
