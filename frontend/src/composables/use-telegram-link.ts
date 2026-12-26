import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, onScopeDispose, ref, toValue, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  ACCOUNT_CONNECTIONS_QUERY_KEY,
  TELEGRAM_BOT_INFO_QUERY_KEY,
  WEATHER_NOTIFICATION_QUERY_KEY,
  WORDLE_NOTIFICATION_QUERY_KEY,
} from '@/composables/query-keys'
import { AccountPlatform, assertOk, unwrap } from '@/lib/api'
import { PLATFORM_REGISTRY } from '@/lib/platform-registry'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import type {
  UserAccountEntity,
  WeatherNotificationStatus,
  WordleNotificationStatus,
} from '@/lib/api'
import type { MaybeRefOrGetter } from 'vue'

export const TELEGRAM_POLL_INTERVAL_MS = 3000
export const TELEGRAM_POLL_TIMEOUT_MS = 120_000

export interface UseTelegramLinkOptions {
  /** Загружать ли список привязанных OAuth-аккаунтов (по умолчанию `true`). */
  fetchAccounts?: MaybeRefOrGetter<boolean>
  pollIntervalMs?: number
  pollTimeoutMs?: number
}

export interface StartTelegramLinkingOptions {
  /** Проверка завершения привязки на каждом тике поллинга. */
  isConnected?: () => boolean
  /** Вызывается сразу после успешного завершения привязки. */
  onConnected?: () => void
}

export function useTelegramLink(options: UseTelegramLinkOptions = {}) {
  const api = useApi()
  const queryCache = useQueryCache()
  const userStore = useUser()

  const pollIntervalMs = options.pollIntervalMs ?? TELEGRAM_POLL_INTERVAL_MS
  const pollTimeoutMs = options.pollTimeoutMs ?? TELEGRAM_POLL_TIMEOUT_MS

  const userKeySegment = () => userStore.currentUserId ?? 'guest'
  const accountsQueryKey = () => [ACCOUNT_CONNECTIONS_QUERY_KEY, userKeySegment()] as const

  const {
    data: accountsData,
    isLoading: isAccountsLoading,
    error: accountsError,
    refetch: refetchAccounts,
  } = useQuery<UserAccountEntity[]>({
    key: accountsQueryKey,
    query: () => unwrap(api.auth.accounts.get()),
    enabled: () => userStore.isLoggedIn && toValue(options.fetchAccounts ?? true),
    placeholderData: (prev) => prev,
  })

  const accounts = computed(() => accountsData.value ?? [])
  const hasTelegramAccount = computed(() =>
    accounts.value.some((account) => account.platform === AccountPlatform.TELEGRAM),
  )
  const isAccountsInitialLoading = computed(
    () => isAccountsLoading.value && accountsData.value === undefined,
  )

  const { mutateAsync: unlinkMutation, isLoading: isUnlinkingAccount } = useMutation({
    key: [ACCOUNT_CONNECTIONS_QUERY_KEY, 'unlink'],
    mutation: (platform: AccountPlatform) => assertOk(api.auth.accounts({ platform }).delete()),
  })

  const { mutateAsync: createLinkMutation, isLoading: isCreatingLink } = useMutation({
    key: [TELEGRAM_BOT_INFO_QUERY_KEY, 'link'],
    mutation: () => unwrap(api.telegram.notifications.link.post()),
  })

  const { mutateAsync: disconnectMutation, isLoading: isDisconnecting } = useMutation({
    key: [TELEGRAM_BOT_INFO_QUERY_KEY, 'disconnect'],
    mutation: () => assertOk(api.telegram.notifications.delete()),
  })

  const isLinking = ref(false)
  let pollTimer: ReturnType<typeof setInterval> | null = null

  function stopLinking() {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
    isLinking.value = false
  }

  function isTelegramConnectedInCache(): boolean {
    const segment = userKeySegment()
    const wordle = queryCache.getQueryData<WordleNotificationStatus>([
      WORDLE_NOTIFICATION_QUERY_KEY,
      segment,
    ])
    const weather = queryCache.getQueryData<WeatherNotificationStatus>([
      WEATHER_NOTIFICATION_QUERY_KEY,
      segment,
    ])
    return (wordle?.connected ?? false) || (weather?.connected ?? false) || hasTelegramAccount.value
  }

  async function refreshConnectionCaches() {
    await Promise.allSettled([
      queryCache.invalidateQueries({ key: [ACCOUNT_CONNECTIONS_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [WORDLE_NOTIFICATION_QUERY_KEY] }),
      queryCache.invalidateQueries({ key: [WEATHER_NOTIFICATION_QUERY_KEY] }),
    ])
  }

  function startPolling(linkOptions?: StartTelegramLinkingOptions) {
    stopLinking()
    isLinking.value = true
    const deadline = Date.now() + pollTimeoutMs
    const checkConnected = linkOptions?.isConnected ?? isTelegramConnectedInCache
    let inFlight = false

    pollTimer = setInterval(() => {
      if (Date.now() > deadline) {
        stopLinking()
        return
      }
      if (inFlight) return
      inFlight = true

      void refreshConnectionCaches()
        .then(() => {
          if (!isLinking.value) return
          if (checkConnected()) {
            stopLinking()
            toast.success('Telegram подключён')
            linkOptions?.onConnected?.()
          }
        })
        .finally(() => {
          inFlight = false
        })
    }, pollIntervalMs)
  }

  async function startTelegramLinking(linkOptions?: StartTelegramLinkingOptions): Promise<boolean> {
    if (isCreatingLink.value) return false

    const tab = typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null
    if (tab) tab.opener = null

    try {
      const { url } = await createLinkMutation()
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:') {
        throw new Error('Invalid link protocol')
      }

      if (tab) {
        tab.location.href = parsed.toString()
      } else if (typeof window !== 'undefined') {
        window.open(parsed.toString(), '_blank', 'noopener,noreferrer')
      }

      startPolling(linkOptions)
      return true
    } catch (error) {
      tab?.close()
      toast.error(await parseApiError(error, 'Не удалось создать ссылку на бота'))
      return false
    }
  }

  async function disconnectTelegram(): Promise<boolean> {
    if (isDisconnecting.value) return false

    try {
      await disconnectMutation()
      stopLinking()

      const segment = userKeySegment()
      const wordleKey = [WORDLE_NOTIFICATION_QUERY_KEY, segment] as const
      const weatherKey = [WEATHER_NOTIFICATION_QUERY_KEY, segment] as const

      const currentWordle = queryCache.getQueryData<WordleNotificationStatus>(wordleKey)
      if (currentWordle) {
        queryCache.setQueryData<WordleNotificationStatus>(wordleKey, {
          ...currentWordle,
          connected: false,
          telegramUsername: null,
        })
      }

      const currentWeather = queryCache.getQueryData<WeatherNotificationStatus>(weatherKey)
      if (currentWeather) {
        queryCache.setQueryData<WeatherNotificationStatus>(weatherKey, {
          ...currentWeather,
          connected: false,
          telegramUsername: null,
        })
      }

      void refreshConnectionCaches()
      toast.success('Уведомления отключены')
      return true
    } catch (error) {
      toast.error(await parseApiError(error, 'Не удалось отключить уведомления'))
      return false
    }
  }

  async function unlinkAccount(platform: AccountPlatform): Promise<boolean> {
    if (isUnlinkingAccount.value) return false

    try {
      await unlinkMutation(platform)
      queryCache.setQueryData<UserAccountEntity[]>(
        accountsQueryKey(),
        (prev) => prev?.filter((item) => item.platform !== platform) ?? [],
      )
      void queryCache.invalidateQueries({ key: [ACCOUNT_CONNECTIONS_QUERY_KEY] })
      toast.success('Аккаунт отвязан', {
        description: `${PLATFORM_REGISTRY[platform].label} отвязан от профиля`,
      })
      return true
    } catch (error) {
      toast.error(await parseApiError(error, 'Не удалось отвязать аккаунт'))
      return false
    }
  }

  watch(
    () => userStore.isLoggedIn,
    (loggedIn) => {
      if (!loggedIn) stopLinking()
    },
  )

  onScopeDispose(stopLinking)

  return {
    accounts,
    hasTelegramAccount,
    isAccountsLoading,
    isAccountsInitialLoading,
    accountsError,
    refetchAccounts,
    isCreatingLink,
    isLinking,
    isDisconnecting,
    isUnlinkingAccount,
    startTelegramLinking,
    stopLinking,
    disconnectTelegram,
    unlinkAccount,
  }
}
