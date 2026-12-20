import { afterEach, describe, expect, it } from 'bun:test'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { createWsRegistry, MAX_WS_CONNECTIONS_PER_IP, WS_PATH, WS_TOPIC } from '@backend/gateway/ws'
import { createHttpServer } from '@backend/server/http'

const servers: Array<{ stop: () => Promise<void> }> = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.stop()))
})

async function startServer(corsOrigins: string[] = []) {
  const wsRegistry = createWsRegistry()
  const app = createHttpServer(createTestGateway(), { corsOrigins, production: false, wsRegistry })
  const server = await app.listen({ port: 0, hostname: '127.0.0.1' })

  servers.push({
    stop: async () => {
      // force: апгрейженное соединение держит сервер открытым.
      await server.stop(true)
    },
  })

  return { app, port: server.server!.port, wsRegistry }
}

function nextMessage(socket: WebSocket, timeoutMs = 2000): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('сообщение не пришло')), timeoutMs)

    socket.addEventListener(
      'message',
      (event) => {
        clearTimeout(timer)
        resolve(String(event.data))
      },
      { once: true },
    )
  })
}

function opened(socket: WebSocket, timeoutMs = 2000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('сокет не открылся')), timeoutMs)

    socket.addEventListener(
      'open',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })
}

describe('native websocket', () => {
  it('delivers a frame published to the ws topic', async () => {
    const { app, port } = await startServer()
    const socket = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`)

    try {
      await opened(socket)
      const message = nextMessage(socket)

      app.server?.publish(WS_TOPIC, JSON.stringify({ event: 'update-likes', payload: { id: 1 } }))

      expect(JSON.parse(await message)).toEqual({
        event: 'update-likes',
        payload: { id: 1 },
      })
    } finally {
      socket.close()
    }
  })

  it('lets an allowed origin upgrade and rejects a foreign one', async () => {
    const { port } = await startServer(['https://le-xot.dev'])

    const upgrade = (origin: string) =>
      fetch(`http://127.0.0.1:${port}${WS_PATH}`, {
        headers: {
          origin,
          upgrade: 'websocket',
          connection: 'upgrade',
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'sec-websocket-version': '13',
        },
      })

    const allowed = await upgrade('https://le-xot.dev')
    const foreign = await upgrade('https://evil.example')

    expect(allowed.status).toBe(101)
    expect(foreign.status).toBe(403)
  })

  it('removes a socket from wsRegistry when the client disconnects', async () => {
    const { port, wsRegistry } = await startServer()
    const socket = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`)

    await opened(socket)
    expect(wsRegistry.size()).toBe(1)

    const closed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('сокет не закрылся')), 2000)
      socket.addEventListener(
        'close',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    })

    socket.close()
    await closed

    // Даём серверному close-хуку Elysia один тик на снятие сокета из реестра.
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(wsRegistry.size()).toBe(0)
  })

  it('closes active sockets with 1001 and lets graceful app.stop() finish', async () => {
    const { app, port, wsRegistry } = await startServer()
    const socket = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`)

    await opened(socket)
    expect(wsRegistry.size()).toBe(1)

    const closed = new Promise<CloseEvent>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('сокет не закрылся')), 2000)
      socket.addEventListener(
        'close',
        (event) => {
          clearTimeout(timer)
          resolve(event)
        },
        { once: true },
      )
    })

    wsRegistry.closeAll(1001, 'Server shutting down')

    const closeEvent = await closed
    expect(closeEvent.code).toBe(1001)
    expect(wsRegistry.size()).toBe(0)

    // Без force=true: раз сокеты закрыты, graceful stop не должен висеть.
    await app.stop()
  })

  it('rejects upgrades with 429 once the per-IP connection cap is reached', async () => {
    const { port } = await startServer()
    const sockets: WebSocket[] = []

    try {
      for (let i = 0; i < MAX_WS_CONNECTIONS_PER_IP; i += 1) {
        const socket = new WebSocket(`ws://127.0.0.1:${port}${WS_PATH}`)
        sockets.push(socket)
        await opened(socket)
      }

      const rejected = await fetch(`http://127.0.0.1:${port}${WS_PATH}`, {
        headers: {
          upgrade: 'websocket',
          connection: 'upgrade',
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'sec-websocket-version': '13',
        },
      })

      expect(rejected.status).toBe(429)
    } finally {
      for (const socket of sockets) socket.close()
    }
  })
})
