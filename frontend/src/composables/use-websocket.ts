import {
  parseWsMessage,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type WsMessage,
} from '@gmdb/contract'
import { useQueryCache } from '@pinia/colada'
import { onMounted, onUnmounted, ref } from 'vue'
import { createEventCoalescer } from '@/composables/use-event-coalescer'
import {
  createConnectTracker,
  enqueueResync,
  invalidationKeysFor,
  type CoalescerKey,
} from '@/composables/websocket-resync'
import { buildWsHandlers } from '@/composables/ws-handlers'
import { useUser } from '@/stores/use-user'

/** Первая пауза перед переподключением и её потолок. */
const RECONNECT_BASE_MS = 1000
const RECONNECT_MAX_MS = 30_000
/** После какой паузы в фоне при возврате во вкладку делаем догоняющий resync. */
const VISIBILITY_RESYNC_AFTER_MS = 10_000

export function useWebSocket() {
  const socket = ref<WebSocket | null>(null)
  const isConnected = ref(false)
  const queryCache = useQueryCache()
  const userStore = useUser()

  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let reconnectAttempt = 0
  let stopped = false
  let hiddenAt: number | null = null

  const handlers = buildWsHandlers({
    invalidate: (key) => {
      void queryCache.invalidateQueries({ key })
    },
    refetchUser: () => {
      void userStore.refetchUser()
    },
  })

  const coalescer = createEventCoalescer<CoalescerKey>({ handlers })

  const trackConnect = createConnectTracker(() => enqueueResync(coalescer))

  function socketUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'

    return `${protocol}//${window.location.host}/ws`
  }

  function clearReconnectTimer() {
    if (!reconnectTimer) return
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer) return

    const delay = Math.min(RECONNECT_BASE_MS * 2 ** reconnectAttempt, RECONNECT_MAX_MS)
    const jitter = Math.random() * delay * 0.2
    reconnectAttempt += 1

    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      connect()
    }, delay + jitter)
  }

  function reconnectNow() {
    if (stopped) return
    clearReconnectTimer()
    reconnectAttempt = 0
    connect()
  }

  function handleMessage(message: WsMessage) {
    for (const key of invalidationKeysFor(message)) coalescer.enqueue(key)
  }

  function handleOnline() {
    if (stopped) return
    const current = socket.value
    if (!current || current.readyState === WebSocket.CLOSED) {
      reconnectNow()
      return
    }
    if (current.readyState === WebSocket.OPEN) {
      enqueueResync(coalescer)
    }
  }

  function handleVisibilityChange() {
    if (stopped) return
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      return
    }

    const hiddenDuration = hiddenAt !== null ? Date.now() - hiddenAt : 0
    hiddenAt = null

    const current = socket.value
    if (!current || current.readyState === WebSocket.CLOSED) {
      reconnectNow()
      return
    }

    if (current.readyState === WebSocket.OPEN && hiddenDuration >= VISIBILITY_RESYNC_AFTER_MS) {
      enqueueResync(coalescer)
    }
  }

  function connect() {
    if (stopped) return

    const existing = socket.value
    if (
      existing &&
      (existing.readyState === WebSocket.CONNECTING || existing.readyState === WebSocket.OPEN)
    ) {
      return
    }

    try {
      const client = new WebSocket(socketUrl())
      socket.value = client

      client.onopen = () => {
        if (socket.value !== client) return
        isConnected.value = true
        reconnectAttempt = 0
        trackConnect()
      }

      client.onmessage = (event: MessageEvent) => {
        if (socket.value !== client) return
        const message = parseWsMessage(event.data)
        if (message) handleMessage(message)
      }

      client.onclose = () => {
        if (socket.value !== client) return
        isConnected.value = false
        socket.value = null
        scheduleReconnect()
      }

      client.onerror = () => {
        if (socket.value !== client) return
        isConnected.value = false
        console.error('WebSocket connection error')
      }
    } catch (error) {
      console.error('WebSocket connection error:', error)
      isConnected.value = false
      scheduleReconnect()
    }
  }

  function disconnect() {
    stopped = true
    hiddenAt = null
    coalescer.cancel()
    clearReconnectTimer()

    window.removeEventListener('online', handleOnline)
    document.removeEventListener('visibilitychange', handleVisibilityChange)

    const current = socket.value
    socket.value = null
    current?.close()
    isConnected.value = false
  }

  onMounted(() => {
    stopped = false
    window.addEventListener('online', handleOnline)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    connect()
  })
  onUnmounted(() => disconnect())

  return {
    socket,
    isConnected,
    connect,
    disconnect,
  }
}

export type { ClientToServerEvents, ServerToClientEvents }
