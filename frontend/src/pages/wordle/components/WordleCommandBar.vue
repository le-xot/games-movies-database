<script setup lang="ts">
import { Bell, Flag, Flame, HelpCircle, Lock, RotateCcw } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, toRefs, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { WordleGameStatus, assertOk, unwrap } from '@/lib/api'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import { formatWordleDateLong } from '@/pages/wordle/constants/wordle-constants'
import { useApi } from '@/stores/use-api'
import { formatUtcOffsetMinutes, getLocalUtcOffsetMinutes, mskToLocalClockTime } from '@/utils/time'
import type { WordleNotificationStatus } from '@/lib/api'
import type { WordleMode } from '@/pages/wordle/composables/use-wordle'

defineProps<{
  countdown: string
  miniApp?: boolean
}>()

const api = useApi()
const wordle = useWordle()
const {
  isGuest,
  isPractice,
  mode,
  state,
  practiceState,
  isFinished,
  isPracticeLoading,
  isStartingPractice,
  isGivingUpPractice,
} = toRefs(wordle)

const isNotifOpen = ref(false)
const isRulesOpen = ref(false)

// Двухшаговое подтверждение для «Сдаться» / «Другое слово», если уже сделаны попытки или есть серия.
const pendingAction = ref<'give-up' | 'next' | null>(null)
let confirmTimer: ReturnType<typeof setTimeout> | undefined

function clearPendingAction() {
  if (confirmTimer) {
    clearTimeout(confirmTimer)
    confirmTimer = undefined
  }
  pendingAction.value = null
}

function armConfirm(action: 'give-up' | 'next') {
  clearPendingAction()
  pendingAction.value = action
  confirmTimer = setTimeout(() => {
    pendingAction.value = null
  }, 3000)
}

const hasActivePracticeProgress = computed(
  () =>
    !isFinished.value &&
    ((practiceState.value?.attempts ?? 0) > 0 || (practiceState.value?.sessionStreak ?? 0) > 0),
)

function handleGiveUp() {
  if (hasActivePracticeProgress.value && pendingAction.value !== 'give-up') {
    armConfirm('give-up')
    return
  }
  clearPendingAction()
  void wordle.giveUpCurrentPractice()
}

function handleNextPractice() {
  if (hasActivePracticeProgress.value && pendingAction.value !== 'next') {
    armConfirm('next')
    return
  }
  clearPendingAction()
  void wordle.startNewPracticeRound()
}

watch([mode, () => practiceState.value?.attempts, isFinished], clearPendingAction)

const notifStatus = ref<WordleNotificationStatus | null>(null)
const isNotifLoading = ref(false)
const isNotifSaving = ref(false)
const isNotifConnecting = ref(false)
const isNotifDisconnecting = ref(false)
const pollHint = ref(false)

let pollTimer: ReturnType<typeof setInterval> | null = null
let pollDeadline = 0

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  pollHint.value = false
}

async function loadNotifStatus() {
  if (isGuest.value) return
  isNotifLoading.value = true
  try {
    notifStatus.value = await unwrap(api.wordle.notifications.get())
  } catch {
    if (isNotifOpen.value) {
      toast.error('Не удалось загрузить настройки уведомлений')
    }
  } finally {
    isNotifLoading.value = false
  }
}

onMounted(() => {
  if (!isGuest.value) void loadNotifStatus()
})

watch(isGuest, (guest) => {
  if (guest) {
    notifStatus.value = null
    stopPolling()
  } else {
    void loadNotifStatus()
  }
})

watch(isNotifOpen, (open) => {
  if (open && !isGuest.value && notifStatus.value === null && !isNotifLoading.value) {
    void loadNotifStatus()
  }
})

async function connectTelegram() {
  if (isNotifConnecting.value) return
  isNotifConnecting.value = true
  const tab = window.open('about:blank', '_blank')
  if (tab) tab.opener = null
  try {
    const { url } = await unwrap(api.telegram.notifications.link.post())
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') throw new Error('Invalid link protocol')
    if (tab) tab.location.href = parsed.toString()
    else window.open(parsed.toString(), '_blank', 'noopener,noreferrer')
    stopPolling()
    pollHint.value = true
    pollDeadline = Date.now() + 120_000
    pollTimer = setInterval(async () => {
      if (Date.now() > pollDeadline) {
        stopPolling()
        return
      }
      await loadNotifStatus()
      if (notifStatus.value?.connected) {
        stopPolling()
        toast.success('Telegram подключён')
      }
    }, 3000)
  } catch {
    tab?.close()
    toast.error('Не удалось создать ссылку на бота')
  } finally {
    isNotifConnecting.value = false
  }
}

async function toggleSlot(key: 'morningEnabled' | 'eveningEnabled', value: boolean) {
  if (!notifStatus.value || isNotifSaving.value) return
  const previous = notifStatus.value[key]
  isNotifSaving.value = true
  notifStatus.value = { ...notifStatus.value, [key]: value }
  try {
    notifStatus.value = await unwrap(
      api.wordle.notifications.patch(
        key === 'morningEnabled' ? { morningEnabled: value } : { eveningEnabled: value },
      ),
    )
  } catch {
    notifStatus.value = { ...notifStatus.value, [key]: previous }
    toast.error('Не удалось сохранить настройку')
  } finally {
    isNotifSaving.value = false
  }
}

async function disconnectTelegram() {
  if (isNotifDisconnecting.value) return
  isNotifDisconnecting.value = true
  try {
    await assertOk(api.telegram.notifications.delete())
    if (notifStatus.value) {
      notifStatus.value = { ...notifStatus.value, connected: false, telegramUsername: null }
    }
    toast.success('Уведомления отключены')
  } catch {
    toast.error('Не удалось отключить уведомления')
  } finally {
    isNotifDisconnecting.value = false
  }
}

onBeforeUnmount(() => {
  stopPolling()
  clearPendingAction()
})

const dailyBadge = computed(() => {
  const current = state.value
  if (!current || current.status === WordleGameStatus.IN_PROGRESS) return null
  return current.status === WordleGameStatus.WON
    ? `${current.attempts}/${current.maxAttempts}`
    : `×/${current.maxAttempts}`
})

const practiceStreak = computed(() => practiceState.value?.sessionStreak ?? 0)
const dateLabel = computed(() => (state.value?.date ? formatWordleDateLong(state.value.date) : ''))
const canGiveUp = computed(
  () =>
    isPractice.value &&
    !isFinished.value &&
    !isPracticeLoading.value &&
    !isStartingPractice.value &&
    Boolean(practiceState.value),
)

const localUtcOffset = formatUtcOffsetMinutes(getLocalUtcOffsetMinutes())
const morningLocalTime = computed(() =>
  notifStatus.value
    ? (mskToLocalClockTime(notifStatus.value.morningTime) ?? notifStatus.value.morningTime)
    : '',
)
const eveningLocalTime = computed(() =>
  notifStatus.value
    ? (mskToLocalClockTime(notifStatus.value.eveningTime) ?? notifStatus.value.eveningTime)
    : '',
)

const isTgActive = computed(
  () =>
    Boolean(notifStatus.value?.available) &&
    Boolean(notifStatus.value?.connected) &&
    Boolean(notifStatus.value?.morningEnabled || notifStatus.value?.eveningEnabled),
)

function selectMode(next: WordleMode) {
  wordle.setMode(next)
}
</script>

<template>
  <header
    class="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08]"
    :class="miniApp ? 'px-1' : 'px-3 sm:px-5'"
  >
    <div role="tablist" aria-label="Режим игры" class="flex h-full items-center gap-4 sm:gap-5">
      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'daily'"
        class="relative flex h-full cursor-pointer items-center gap-1.5 whitespace-nowrap text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="
          mode === 'daily'
            ? 'font-semibold text-foreground'
            : 'font-medium text-muted-foreground hover:text-foreground/80'
        "
        @click="selectMode('daily')"
      >
        <span>Слово дня</span>
        <Lock v-if="isGuest" class="size-3 text-muted-foreground" aria-label="Требуется вход" />
        <span
          v-else-if="dailyBadge"
          class="font-mono text-xs font-semibold tabular-nums"
          :class="
            state?.status === WordleGameStatus.WON ? 'text-[#68b062]' : 'text-muted-foreground'
          "
        >
          {{ dailyBadge }}
        </span>
        <span v-if="mode === 'daily'" class="absolute inset-x-0 -bottom-px h-0.5 bg-[#538d4e]" />
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="mode === 'practice'"
        class="relative flex h-full cursor-pointer items-center gap-1.5 whitespace-nowrap text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        :class="
          mode === 'practice'
            ? 'font-semibold text-foreground'
            : 'font-medium text-muted-foreground hover:text-foreground/80'
        "
        @click="selectMode('practice')"
      >
        <span>Тренировка</span>
        <span
          v-if="practiceStreak > 0"
          title="Серия побед в тренировке"
          class="inline-flex items-center gap-0.5 font-mono text-xs font-semibold tabular-nums text-[#68b062]"
        >
          <Flame class="size-3" aria-hidden="true" />
          <span class="sr-only">Серия: </span>{{ practiceStreak }}
        </span>
        <span v-if="mode === 'practice'" class="absolute inset-x-0 -bottom-px h-0.5 bg-[#538d4e]" />
      </button>
    </div>

    <div class="flex shrink-0 items-center gap-2 sm:gap-3.5">
      <!-- Действия тренировки в шапке только на sm+ (на мобилке они вынесены в слот над доской, чтобы ничего не резалось) -->
      <template v-if="isPractice">
        <div class="hidden items-center gap-3 text-xs sm:flex">
          <button
            v-if="canGiveUp"
            type="button"
            aria-label="Сдаться"
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium transition-colors disabled:pointer-events-none disabled:opacity-40"
            :class="
              pendingAction === 'give-up'
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'
            "
            :disabled="isGivingUpPractice"
            @click="handleGiveUp"
          >
            <Flag class="size-3.5" aria-hidden="true" />
            <span>{{ pendingAction === 'give-up' ? 'Точно сдаться?' : 'Сдаться' }}</span>
          </button>
          <button
            type="button"
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 font-medium transition-colors disabled:pointer-events-none disabled:opacity-40"
            :class="
              pendingAction === 'next'
                ? 'bg-amber-500/15 text-amber-300'
                : 'text-foreground/85 hover:bg-white/[0.06] hover:text-foreground'
            "
            :disabled="isStartingPractice || isPracticeLoading"
            @click="handleNextPractice"
          >
            <RotateCcw class="size-3.5" aria-hidden="true" />
            <span>
              {{
                pendingAction === 'next'
                  ? 'Сменить слово?'
                  : isFinished
                    ? 'Ещё слово'
                    : 'Другое слово'
              }}
            </span>
          </button>
        </div>
        <span class="hidden h-3.5 w-px bg-white/[0.08] sm:block" aria-hidden="true" />
      </template>

      <template v-else-if="!isGuest && countdown">
        <div class="hidden items-baseline gap-2 text-xs text-muted-foreground sm:flex">
          <span v-if="dateLabel" class="hidden md:inline">{{ dateLabel }} ·</span>
          <span>Новое слово</span>
          <span class="font-mono font-medium tabular-nums text-foreground/85">{{ countdown }}</span>
        </div>
        <span class="hidden h-3.5 w-px bg-white/[0.08] sm:block" aria-hidden="true" />
      </template>

      <div class="flex items-center gap-0.5">
        <Popover v-model:open="isRulesOpen">
          <PopoverTrigger as-child>
            <Button
              variant="ghost"
              size="icon"
              class="size-10 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground sm:size-8"
              aria-label="Правила игры"
            >
              <HelpCircle class="size-4" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            :side-offset="8"
            class="w-72 rounded-xl border-zinc-800 bg-[#111114] p-4 shadow-2xl"
          >
            <div class="flex flex-col gap-3 text-xs leading-relaxed text-muted-foreground">
              <p class="text-sm font-semibold text-foreground">Как играть</p>
              <p>Угадай слово из 5 русских букв за 6 попыток. Буква «ё» считается за «е».</p>
              <div class="flex flex-col gap-2">
                <div class="flex items-center gap-2.5">
                  <span
                    class="flex size-6 shrink-0 items-center justify-center border border-[#538d4e] bg-[#538d4e] font-mono text-xs font-bold text-white"
                  >
                    Б
                  </span>
                  <span>Буква есть и стоит на своём месте</span>
                </div>
                <div class="flex items-center gap-2.5">
                  <span
                    class="flex size-6 shrink-0 items-center justify-center border border-[#b59f3b] bg-[#b59f3b] font-mono text-xs font-bold text-white"
                  >
                    А
                  </span>
                  <span>Буква есть в слове, но в другой клетке</span>
                </div>
                <div class="flex items-center gap-2.5">
                  <span
                    class="flex size-6 shrink-0 items-center justify-center border border-zinc-700 bg-zinc-700 font-mono text-xs font-bold text-white"
                  >
                    К
                  </span>
                  <span>Этой буквы в слове нет</span>
                </div>
              </div>
              <div
                class="flex flex-col gap-1.5 border-t border-white/[0.08] pt-2.5 text-[0.6875rem]"
              >
                <p>
                  Серые буквы в активной строке — подсказки на уже угаданных позициях, их нужно
                  ввести вручную.
                </p>
                <p>
                  Буквы можно перетаскивать с клавиатуры, менять местами в строке или выкидывать за
                  край поля.
                </p>
              </div>
            </div>
          </PopoverContent>
        </Popover>

        <Popover v-if="!isGuest" v-model:open="isNotifOpen">
          <PopoverTrigger as-child>
            <Button
              variant="ghost"
              size="icon"
              class="relative size-10 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground sm:size-8"
              aria-label="Уведомления в Telegram"
            >
              <Bell class="size-4" />
              <span
                v-if="isTgActive"
                class="absolute right-2 top-2 size-1.5 rounded-full bg-[#68b062] sm:right-1.5 sm:top-1.5"
              />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            :side-offset="8"
            class="w-72 rounded-xl border-zinc-800 bg-[#111114] p-3 shadow-2xl"
          >
            <div class="flex flex-col gap-2.5">
              <div class="flex items-center justify-between gap-2">
                <p class="text-xs font-semibold text-foreground">Напоминания в Telegram</p>
                <button
                  v-if="notifStatus?.available && notifStatus.connected"
                  type="button"
                  class="cursor-pointer text-[0.6875rem] text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50"
                  :disabled="isNotifDisconnecting"
                  @click="disconnectTelegram"
                >
                  Отключить
                </button>
              </div>

              <p v-if="isNotifLoading" class="text-xs text-muted-foreground">Загрузка…</p>

              <p v-else-if="!notifStatus?.available" class="text-xs text-muted-foreground">
                Уведомления в Telegram сейчас недоступны
              </p>

              <template v-else-if="!notifStatus.connected">
                <p class="text-xs leading-relaxed text-muted-foreground">
                  {{
                    pollHint
                      ? 'Нажми Start в открывшемся чате с ботом'
                      : 'Утром о новом слове и вечером, если серия под угрозой.'
                  }}
                </p>
                <Button
                  size="sm"
                  class="h-8 w-full bg-foreground text-xs font-semibold text-background hover:bg-foreground/90"
                  :disabled="isNotifConnecting"
                  @click="connectTelegram"
                >
                  Подключить Telegram
                </Button>
              </template>

              <template v-else>
                <div
                  class="-mt-1 flex items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground"
                >
                  <span v-if="notifStatus.telegramUsername" class="truncate">
                    @{{ notifStatus.telegramUsername }}
                  </span>
                  <span v-else>По вашему времени</span>
                  <span class="shrink-0 font-mono tabular-nums">{{ localUtcOffset }}</span>
                </div>
                <div class="flex items-center justify-between gap-3 py-1">
                  <span class="text-xs tabular-nums text-foreground">
                    Утром ({{ morningLocalTime }})
                  </span>
                  <Switch
                    :model-value="notifStatus.morningEnabled"
                    :disabled="isNotifSaving"
                    aria-label="Утреннее напоминание"
                    @update:model-value="toggleSlot('morningEnabled', $event)"
                  />
                </div>
                <div class="h-px bg-white/[0.08]" />
                <div class="flex items-center justify-between gap-3 py-1">
                  <span class="text-xs tabular-nums text-foreground">
                    Вечером ({{ eveningLocalTime }})
                  </span>
                  <Switch
                    :model-value="notifStatus.eveningEnabled"
                    :disabled="isNotifSaving"
                    aria-label="Вечернее напоминание"
                    @update:model-value="toggleSlot('eveningEnabled', $event)"
                  />
                </div>
              </template>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  </header>
</template>
