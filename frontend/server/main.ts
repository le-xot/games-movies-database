import { resolve } from 'node:path'
import process from 'node:process'
import { createFrontendHandler } from './handler'
import { DEFAULT_SITE_URL } from './page-meta'

const DEFAULT_PORT = 8080
const DRAIN_DELAY_MS = 5_000
const FORCE_EXIT_TIMEOUT_MS = 12_000

const parsedPort = Number(process.env.PORT ?? DEFAULT_PORT)
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : DEFAULT_PORT
const production = process.env.NODE_ENV === 'production'
const root = resolve(process.env.STATIC_ROOT ?? resolve(import.meta.dir, '../dist'))
const siteUrl = process.env.APP_PUBLIC_URL || DEFAULT_SITE_URL

let draining = false
let shutdownPromise: Promise<void> | null = null

const fetch = createFrontendHandler({
  root,
  siteUrl,
  production,
  isDraining: () => draining,
})

const server = Bun.serve({
  port,
  hostname: '0.0.0.0',
  fetch,
})

console.log(
  `✨ info    gmd·Frontend             🚀 Serving ${root} on http://0.0.0.0:${server.port}`,
)

function shutdown(signal: string): Promise<void> {
  if (shutdownPromise) return shutdownPromise

  shutdownPromise = (async () => {
    console.log(`✨ info    gmd·Frontend             🛑 Received ${signal}, starting drain`)
    const guard = setTimeout(() => {
      console.error(
        `❌ error   gmd·Frontend             💥 Shutdown timed out after ${FORCE_EXIT_TIMEOUT_MS}ms`,
      )
      process.exit(1)
    }, FORCE_EXIT_TIMEOUT_MS)
    guard.unref?.()

    try {
      draining = true
      if (production) {
        await new Promise((resolveDelay) => setTimeout(resolveDelay, DRAIN_DELAY_MS))
      }
      await server.stop()
      clearTimeout(guard)
      console.log('✨ info    gmd·Frontend             ✅ Shutdown completed cleanly')
      process.exit(0)
    } catch (error) {
      clearTimeout(guard)
      console.error(`❌ error   gmd·Frontend             Shutdown error: ${String(error)}`)
      process.exit(1)
    }
  })()

  return shutdownPromise
}

process.on('SIGTERM', () => void shutdown('SIGTERM'))
process.on('SIGINT', () => void shutdown('SIGINT'))
