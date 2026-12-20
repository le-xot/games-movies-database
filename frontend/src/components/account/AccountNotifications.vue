<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import AccountWeatherNotification from '@/components/account/AccountWeatherNotification.vue'
import TimeInput24 from '@/components/account/TimeInput24.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { assertOk, unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import {
  formatClockTime,
  formatUtcOffsetMinutes,
  getLocalUtcOffsetMinutes,
  getMskOffsetDiffMinutes,
  localToMskClockTime,
  mskToLocalClockTime,
  parseClockTime,
} from '@/utils/time'
import type { WeatherNotificationStatus, WordleNotificationStatus } from '@/lib/api'

const POLL_INTERVAL_MS = 3000
const POLL_TIMEOUT_MS = 120_000
const MORNING_INPUT_ID = 'wordle-notify-morning-time'
const EVENING_INPUT_ID = 'wordle-notify-evening-time'

const api = useApi()

const wordleStatus = ref<WordleNotificationStatus | null>(null)
const weatherStatus = ref<WeatherNotificationStatus | null>(null)
const morningTimeDraft = ref('')
const eveningTimeDraft = ref('')
const timeError = ref('')
const isLoading = ref(true)
const isConnecting = ref(false)
const isSaving = ref(false)
const isDisconnecting = ref(false)
const pollHint = ref(false)

let pollTimer: ReturnType<typeof setInterval> | null = null
let pollDeadline = 0

const localUtcOffset = formatUtcOffsetMinutes(getLocalUtcOffsetMinutes())
const mskOffsetDiffMinutes = getMskOffsetDiffMinutes()
const wordleDayStartLocal = formatClockTime(mskOffsetDiffMinutes)

const available = computed(() =>
  Boolean(wordleStatus.value?.available || weatherStatus.value?.available),
)
const connected = computed(() =>
  Boolean(wordleStatus.value?.connected || weatherStatus.value?.connected),
)
const telegramUsername = computed(
  () => wordleStatus.value?.telegramUsername ?? weatherStatus.value?.telegramUsername ?? null,
)

onMounted(loadStatus)
onBeforeUnmount(stopPolling)

function syncWordleDrafts(next: WordleNotificationStatus) {
  morningTimeDraft.value =
    mskToLocalClockTime(next.morningTime, mskOffsetDiffMinutes) ?? next.morningTime
  eveningTimeDraft.value =
    mskToLocalClockTime(next.eveningTime, mskOffsetDiffMinutes) ?? next.eveningTime
  timeError.value = ''
}

function validateDraftTimes(): string {
  const morningLocal = parseClockTime(morningTimeDraft.value)
  const eveningLocal = parseClockTime(eveningTimeDraft.value)
  if (morningLocal === null || eveningLocal === null) {
    return 'Укажи время в формате ЧЧ:ММ'
  }
  const morningMsk = localToMskClockTime(morningTimeDraft.value, mskOffsetDiffMinutes)
  const eveningMsk = localToMskClockTime(eveningTimeDraft.value, mskOffsetDiffMinutes)
  const morningMskMinutes = morningMsk !== null ? parseClockTime(morningMsk) : null
  const eveningMskMinutes = eveningMsk !== null ? parseClockTime(eveningMsk) : null
  if (
    morningMskMinutes !== null &&
    eveningMskMinutes !== null &&
    morningMskMinutes >= eveningMskMinutes
  ) {
    if (mskOffsetDiffMinutes !== 0 && morningLocal < eveningLocal) {
      return `Новое слово появляется в ${wordleDayStartLocal} — утреннее должно быть после него и раньше вечернего`
    }
    return 'Утреннее напоминание должно быть раньше вечернего'
  }
  return ''
}

async function loadStatus() {
  try {
    const [wordle, weather] = await Promise.all([
      unwrap(api.wordle.notifications.get()),
      unwrap(api.weather.notifications.get()),
    ])
    wordleStatus.value = wordle
    weatherStatus.value = weather
    syncWordleDrafts(wordle)
  } catch {
    toast.error('Не удалось загрузить настройки уведомлений')
  } finally {
    isLoading.value = false
  }
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  pollHint.value = false
}

async function connect() {
  if (isConnecting.value) return
  isConnecting.value = true
  const tab = window.open('about:blank', '_blank')
  if (tab) tab.opener = null
  try {
    const { url } = await unwrap(api.telegram.notifications.link.post())
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') throw new Error('Invalid link protocol')
    if (tab) tab.location.href = parsed.toString()
    else window.open(parsed.toString(), '_blank', 'noopener,noreferrer')
    pollHint.value = true
    startPolling()
  } catch {
    tab?.close()
    toast.error('Не удалось создать ссылку на бота')
  } finally {
    isConnecting.value = false
  }
}

function startPolling() {
  stopPolling()
  pollHint.value = true
  pollDeadline = Date.now() + POLL_TIMEOUT_MS
  pollTimer = setInterval(async () => {
    if (Date.now() > pollDeadline) {
      stopPolling()
      return
    }
    await loadStatus()
    if (connected.value) {
      stopPolling()
      toast.success('Telegram подключён')
    }
  }, POLL_INTERVAL_MS)
}

async function toggleSlot(key: 'morningEnabled' | 'eveningEnabled', value: boolean) {
  if (!wordleStatus.value || isSaving.value) return
  const previous = wordleStatus.value[key]
  isSaving.value = true
  wordleStatus.value = { ...wordleStatus.value, [key]: value } as WordleNotificationStatus
  try {
    const next = await unwrap(
      api.wordle.notifications.patch(
        key === 'morningEnabled' ? { morningEnabled: value } : { eveningEnabled: value },
      ),
    )
    wordleStatus.value = next
    if (!timeError.value) syncWordleDrafts(next)
  } catch {
    wordleStatus.value = { ...wordleStatus.value, [key]: previous } as WordleNotificationStatus
    toast.error('Не удалось сохранить настройку')
  } finally {
    isSaving.value = false
  }
}

function onTimeInput(slot: 'morningTime' | 'eveningTime', value: string) {
  if (slot === 'morningTime') morningTimeDraft.value = value
  else eveningTimeDraft.value = value

  if (
    parseClockTime(morningTimeDraft.value) !== null &&
    parseClockTime(eveningTimeDraft.value) !== null
  ) {
    timeError.value = validateDraftTimes()
  } else {
    timeError.value = ''
  }
}

async function commitTimes() {
  if (!wordleStatus.value || isSaving.value) return

  const error = validateDraftTimes()
  timeError.value = error
  if (error) return

  const morningMsk = localToMskClockTime(morningTimeDraft.value, mskOffsetDiffMinutes)
  const eveningMsk = localToMskClockTime(eveningTimeDraft.value, mskOffsetDiffMinutes)
  if (morningMsk === null || eveningMsk === null) return

  const payload: { morningTime?: string; eveningTime?: string } = {}
  if (morningMsk !== wordleStatus.value.morningTime) {
    payload.morningTime = morningMsk
  }
  if (eveningMsk !== wordleStatus.value.eveningTime) {
    payload.eveningTime = eveningMsk
  }
  if (Object.keys(payload).length === 0) return

  isSaving.value = true
  try {
    const next = await unwrap(api.wordle.notifications.patch(payload))
    wordleStatus.value = next
    syncWordleDrafts(next)
    toast.success('Время напоминаний сохранено')
  } catch (err) {
    syncWordleDrafts(wordleStatus.value)
    toast.error(await parseApiError(err, 'Не удалось сохранить время'))
  } finally {
    isSaving.value = false
  }
}

async function disconnect() {
  if (isDisconnecting.value) return
  isDisconnecting.value = true
  try {
    await assertOk(api.telegram.notifications.delete())
    if (wordleStatus.value) {
      wordleStatus.value = { ...wordleStatus.value, connected: false, telegramUsername: null }
    }
    if (weatherStatus.value) {
      weatherStatus.value = { ...weatherStatus.value, connected: false, telegramUsername: null }
    }
    timeError.value = ''
    toast.success('Уведомления отключены')
  } catch {
    toast.error('Не удалось отключить уведомления')
  } finally {
    isDisconnecting.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div v-if="isLoading" class="flex flex-col gap-4">
      <div class="flex items-center justify-between gap-3">
        <div class="flex flex-col gap-1.5">
          <Skeleton class="h-4 w-32" />
          <Skeleton class="h-3 w-48" />
        </div>
        <Skeleton class="h-8 w-24 rounded-md" />
      </div>
      <div class="h-px bg-white/[0.08]" />
      <div class="flex items-center justify-between gap-3">
        <Skeleton class="h-4 w-24" />
        <Skeleton class="h-8 w-36 rounded-md" />
      </div>
    </div>

    <p v-else-if="!available" class="text-sm text-muted-foreground">
      Уведомления в Telegram сейчас недоступны.
    </p>

    <div v-else-if="!connected" class="flex flex-col gap-3">
      <div
        class="flex flex-col gap-3 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between"
      >
        <div class="min-w-0">
          <div class="text-sm font-medium text-foreground">Telegram-бот</div>
          <div class="text-xs text-muted-foreground">
            Напоминания про Вордли и ежедневный прогноз погоды в личку
          </div>
        </div>
        <Button size="sm" class="w-fit shrink-0" :disabled="isConnecting" @click="connect">
          Подключить
        </Button>
      </div>
      <p
        v-if="pollHint"
        class="rounded-md border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-muted-foreground"
      >
        Нажми Start в открывшемся чате с ботом — статус обновится сам.
      </p>
    </div>

    <template v-else>
      <div class="flex items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
          <div class="min-w-0">
            <div class="truncate text-sm font-medium text-foreground">
              {{ telegramUsername ? `@${telegramUsername}` : 'Telegram подключён' }}
            </div>
            <div class="text-xs text-muted-foreground">Личные сообщения от бота</div>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          class="h-8 shrink-0 px-2.5 text-xs text-muted-foreground hover:bg-red-500/10 hover:text-red-400"
          :disabled="isDisconnecting"
          @click="disconnect"
        >
          Отключить
        </Button>
      </div>

      <template v-if="wordleStatus">
        <div class="h-px bg-white/[0.08]" />

        <section class="flex flex-col gap-2">
          <div class="flex items-baseline justify-between gap-2">
            <div class="min-w-0">
              <h3 class="text-sm font-medium text-foreground">Напоминания про Вордли</h3>
              <div class="text-xs text-muted-foreground">По вашему времени</div>
            </div>
            <span class="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
              {{ localUtcOffset }}
            </span>
          </div>

          <div class="divide-y divide-white/[0.06]">
            <div class="flex items-center justify-between gap-3 py-2.5">
              <label :for="MORNING_INPUT_ID" class="min-w-0 text-sm text-foreground">Утром</label>
              <div class="flex shrink-0 items-center gap-3">
                <TimeInput24
                  :id="MORNING_INPUT_ID"
                  :model-value="morningTimeDraft"
                  label="Время утреннего напоминания"
                  :disabled="isSaving"
                  :dimmed="!wordleStatus.morningEnabled"
                  @update:model-value="onTimeInput('morningTime', $event)"
                  @commit="commitTimes"
                />
                <Switch
                  :model-value="wordleStatus.morningEnabled"
                  :disabled="isSaving"
                  @update:model-value="toggleSlot('morningEnabled', $event)"
                />
              </div>
            </div>

            <div class="flex items-center justify-between gap-3 py-2.5">
              <label :for="EVENING_INPUT_ID" class="min-w-0 text-sm text-foreground">Вечером</label>
              <div class="flex shrink-0 items-center gap-3">
                <TimeInput24
                  :id="EVENING_INPUT_ID"
                  :model-value="eveningTimeDraft"
                  label="Время вечернего напоминания"
                  :disabled="isSaving"
                  :dimmed="!wordleStatus.eveningEnabled"
                  @update:model-value="onTimeInput('eveningTime', $event)"
                  @commit="commitTimes"
                />
                <Switch
                  :model-value="wordleStatus.eveningEnabled"
                  :disabled="isSaving"
                  @update:model-value="toggleSlot('eveningEnabled', $event)"
                />
              </div>
            </div>
          </div>

          <p v-if="timeError" class="text-xs text-red-400" role="alert">{{ timeError }}</p>
        </section>
      </template>

      <template v-if="weatherStatus">
        <div class="h-px bg-white/[0.08]" />
        <AccountWeatherNotification v-model:status="weatherStatus" />
      </template>
    </template>
  </div>
</template>
