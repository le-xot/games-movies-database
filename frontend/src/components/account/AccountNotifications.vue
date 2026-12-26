<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import AccountWeatherNotification from '@/components/account/AccountWeatherNotification.vue'
import TimeInput24 from '@/components/account/TimeInput24.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { WEATHER_NOTIFICATION_QUERY_KEY } from '@/composables/query-keys'
import { useTelegramLink } from '@/composables/use-telegram-link'
import { useWordleNotification } from '@/composables/use-wordle-notification'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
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

const MORNING_INPUT_ID = 'wordle-notify-morning-time'
const EVENING_INPUT_ID = 'wordle-notify-evening-time'

const api = useApi()
const userStore = useUser()

const {
  status: wordleStatus,
  isInitialLoading: isWordleInitialLoading,
  error: wordleError,
  isSaving: isWordleSaving,
  toggleSlot,
  updateTimes,
} = useWordleNotification()

const {
  data: weatherStatus,
  isLoading: isWeatherLoading,
  error: weatherError,
} = useQuery<WeatherNotificationStatus>({
  key: () => [WEATHER_NOTIFICATION_QUERY_KEY, userStore.currentUserId ?? 'guest'] as const,
  query: () => unwrap(api.weather.notifications.get()),
  enabled: () => userStore.isLoggedIn,
  placeholderData: (prev) => prev,
})

const isWeatherInitialLoading = computed(
  () => isWeatherLoading.value && weatherStatus.value === undefined,
)

const { isCreatingLink, isLinking, isDisconnecting, startTelegramLinking, disconnectTelegram } =
  useTelegramLink({ fetchAccounts: false })

const morningTimeDraft = ref('')
const eveningTimeDraft = ref('')
const timeError = ref('')

const localUtcOffset = formatUtcOffsetMinutes(getLocalUtcOffsetMinutes())
const mskOffsetDiffMinutes = getMskOffsetDiffMinutes()
const wordleDayStartLocal = formatClockTime(mskOffsetDiffMinutes)

const isInitialLoading = computed(
  () =>
    (isWordleInitialLoading.value || isWeatherInitialLoading.value) &&
    !wordleStatus.value &&
    !weatherStatus.value,
)
const available = computed(() =>
  Boolean(wordleStatus.value?.available || weatherStatus.value?.available),
)
const connected = computed(() =>
  Boolean(wordleStatus.value?.connected || weatherStatus.value?.connected),
)
const telegramUsername = computed(
  () => wordleStatus.value?.telegramUsername ?? weatherStatus.value?.telegramUsername ?? null,
)

function syncWordleDrafts(next: WordleNotificationStatus) {
  morningTimeDraft.value =
    mskToLocalClockTime(next.morningTime, mskOffsetDiffMinutes) ?? next.morningTime
  eveningTimeDraft.value =
    mskToLocalClockTime(next.eveningTime, mskOffsetDiffMinutes) ?? next.eveningTime
  timeError.value = ''
}

watch(
  wordleStatus,
  (next) => {
    if (!next) return
    if (!timeError.value) syncWordleDrafts(next)
  },
  { immediate: true },
)

watch([wordleError, weatherError], ([wErr, weatherErr], [prevWErr, prevWeatherErr]) => {
  const hasNewError =
    (Boolean(wErr) && wErr !== prevWErr) || (Boolean(weatherErr) && weatherErr !== prevWeatherErr)
  if (hasNewError) {
    toast.error('Не удалось загрузить настройки уведомлений')
  }
})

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

function connect() {
  void startTelegramLinking({
    isConnected: () => connected.value,
  })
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
  if (!wordleStatus.value || isWordleSaving.value) return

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

  const next = await updateTimes(payload)
  if (next) {
    syncWordleDrafts(next)
  } else if (wordleStatus.value) {
    syncWordleDrafts(wordleStatus.value)
  }
}

async function disconnect() {
  const ok = await disconnectTelegram()
  if (ok) timeError.value = ''
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div v-if="isInitialLoading" class="flex flex-col gap-4">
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

    <p v-else-if="!available" class="text-muted-foreground text-sm">
      Уведомления в Telegram сейчас недоступны.
    </p>

    <div v-else-if="!connected" class="flex flex-col gap-3">
      <div
        class="flex flex-col gap-3 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between"
      >
        <div class="min-w-0">
          <div class="text-foreground text-sm font-medium">Telegram-бот</div>
          <div class="text-muted-foreground text-xs">
            Напоминания про Вордли и ежедневный прогноз погоды в личку
          </div>
        </div>
        <Button size="sm" class="w-fit shrink-0" :disabled="isCreatingLink" @click="connect">
          Подключить
        </Button>
      </div>
      <p
        v-if="isLinking"
        class="text-muted-foreground rounded-md border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs"
      >
        Нажми Start в открывшемся чате с ботом — статус обновится сам.
      </p>
    </div>

    <template v-else>
      <div class="flex items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
          <div class="min-w-0">
            <div class="text-foreground truncate text-sm font-medium">
              {{ telegramUsername ? `@${telegramUsername}` : 'Telegram подключён' }}
            </div>
            <div class="text-muted-foreground text-xs">Личные сообщения от бота</div>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          class="text-muted-foreground h-8 shrink-0 px-2.5 text-xs hover:bg-red-500/10 hover:text-red-400"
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
              <h3 class="text-foreground text-sm font-medium">Напоминания про Вордли</h3>
              <div class="text-muted-foreground text-xs">По вашему времени</div>
            </div>
            <span class="text-muted-foreground shrink-0 font-mono text-xs tabular-nums">
              {{ localUtcOffset }}
            </span>
          </div>

          <div class="divide-y divide-white/[0.06]">
            <div class="flex items-center justify-between gap-3 py-2.5">
              <label :for="MORNING_INPUT_ID" class="text-foreground min-w-0 text-sm">Утром</label>
              <div class="flex shrink-0 items-center gap-3">
                <TimeInput24
                  :id="MORNING_INPUT_ID"
                  :model-value="morningTimeDraft"
                  label="Время утреннего напоминания"
                  :disabled="isWordleSaving"
                  :dimmed="!wordleStatus.morningEnabled"
                  @update:model-value="onTimeInput('morningTime', $event)"
                  @commit="commitTimes"
                />
                <Switch
                  :model-value="wordleStatus.morningEnabled"
                  :disabled="isWordleSaving"
                  @update:model-value="toggleSlot('morningEnabled', $event)"
                />
              </div>
            </div>

            <div class="flex items-center justify-between gap-3 py-2.5">
              <label :for="EVENING_INPUT_ID" class="text-foreground min-w-0 text-sm">Вечером</label>
              <div class="flex shrink-0 items-center gap-3">
                <TimeInput24
                  :id="EVENING_INPUT_ID"
                  :model-value="eveningTimeDraft"
                  label="Время вечернего напоминания"
                  :disabled="isWordleSaving"
                  :dimmed="!wordleStatus.eveningEnabled"
                  @update:model-value="onTimeInput('eveningTime', $event)"
                  @commit="commitTimes"
                />
                <Switch
                  :model-value="wordleStatus.eveningEnabled"
                  :disabled="isWordleSaving"
                  @update:model-value="toggleSlot('eveningEnabled', $event)"
                />
              </div>
            </div>
          </div>

          <p v-if="timeError" class="text-xs text-red-400" role="alert">{{ timeError }}</p>
        </section>
      </template>

      <template v-if="isWeatherInitialLoading || weatherStatus">
        <div class="h-px bg-white/[0.08]" />
        <div v-if="isWeatherInitialLoading" class="flex flex-col gap-3">
          <Skeleton class="h-4 w-36" />
          <Skeleton class="h-9 w-full rounded-md" />
        </div>
        <AccountWeatherNotification v-else-if="weatherStatus" />
      </template>
    </template>
  </div>
</template>
