<script setup lang="ts">
import { Bell } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useTelegramLink } from '@/composables/use-telegram-link'
import { useWordleNotification } from '@/composables/use-wordle-notification'
import { formatUtcOffsetMinutes, getLocalUtcOffsetMinutes, mskToLocalClockTime } from '@/utils/time'

const isOpen = ref(false)
const confirmDisconnect = ref(false)
let disconnectTimer: ReturnType<typeof setTimeout> | undefined

const {
  status: notifStatus,
  isInitialLoading,
  isLoading,
  error: notifError,
  isActive: isTgActive,
  isSaving,
  refetch,
  toggleSlot,
} = useWordleNotification()

const { isCreatingLink, isLinking, isDisconnecting, startTelegramLinking, disconnectTelegram } =
  useTelegramLink({ fetchAccounts: false })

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

function clearDisconnectConfirm() {
  if (disconnectTimer) {
    clearTimeout(disconnectTimer)
    disconnectTimer = undefined
  }
  confirmDisconnect.value = false
}

function handleDisconnectClick() {
  if (!confirmDisconnect.value) {
    confirmDisconnect.value = true
    disconnectTimer = setTimeout(clearDisconnectConfirm, 3000)
    return
  }
  clearDisconnectConfirm()
  void disconnectTelegram()
}

watch(isOpen, (open) => {
  if (!open) {
    clearDisconnectConfirm()
    return
  }
  if (notifStatus.value === undefined && !isLoading.value) {
    void refetch()
  }
})

watch(notifError, (err, prev) => {
  if (isOpen.value && err && err !== prev) {
    toast.error('Не удалось загрузить настройки уведомлений')
  }
})

onBeforeUnmount(clearDisconnectConfirm)

function connectTelegram() {
  void startTelegramLinking({
    isConnected: () => Boolean(notifStatus.value?.connected),
  })
}
</script>

<template>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <Button
        variant="ghost"
        size="icon"
        class="text-muted-foreground hover:text-foreground relative size-10 hover:bg-white/[0.06] sm:size-8"
        aria-label="Уведомления в Telegram"
      >
        <Bell class="size-4" aria-hidden="true" />
        <span
          v-if="isTgActive"
          class="absolute top-2 right-2 size-1.5 rounded-full bg-violet-400 sm:top-1.5 sm:right-1.5"
        />
      </Button>
    </PopoverTrigger>
    <PopoverContent
      align="end"
      :side-offset="8"
      data-slot="popover-content"
      class="bg-popover w-80 rounded-lg border border-white/[0.1] p-3 shadow-md"
    >
      <div class="flex flex-col gap-2.5">
        <div class="flex items-center justify-between gap-2">
          <p class="text-foreground truncate text-xs font-semibold">Напоминания в Telegram</p>
          <button
            v-if="notifStatus?.available && notifStatus.connected"
            type="button"
            class="focus-visible:ring-ring shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[0.6875rem] whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
            :class="
              confirmDisconnect
                ? 'bg-amber-500/15 font-medium text-amber-300'
                : 'text-muted-foreground hover:text-destructive'
            "
            :disabled="isDisconnecting"
            @click="handleDisconnectClick"
          >
            {{ confirmDisconnect ? 'Точно отключить?' : 'Отключить' }}
          </button>
        </div>

        <div v-if="isInitialLoading" class="flex flex-col gap-2 py-1">
          <Skeleton class="h-3.5 w-32" />
          <Skeleton class="h-6 w-full" />
          <Skeleton class="h-6 w-full" />
        </div>

        <ErrorRetry
          v-else-if="notifError && !notifStatus"
          variant="block"
          message="Не удалось загрузить настройки"
          class="py-3"
          @retry="refetch()"
        />

        <p v-else-if="!notifStatus?.available" class="text-muted-foreground text-xs">
          Уведомления в Telegram сейчас недоступны
        </p>

        <template v-else-if="!notifStatus.connected">
          <p class="text-muted-foreground text-xs leading-relaxed">
            {{
              isLinking
                ? 'Нажми Start в открывшемся чате с ботом'
                : 'Утром о новом слове и вечером, если серия под угрозой.'
            }}
          </p>
          <Button
            size="sm"
            class="h-8 w-full text-xs font-semibold"
            :disabled="isCreatingLink"
            @click="connectTelegram"
          >
            Подключить Telegram
          </Button>
        </template>

        <template v-else>
          <div
            class="text-muted-foreground -mt-1 flex items-center justify-between gap-2 text-[0.6875rem]"
          >
            <span v-if="notifStatus.telegramUsername" class="truncate">
              @{{ notifStatus.telegramUsername }}
            </span>
            <span v-else>По вашему времени</span>
            <span class="shrink-0 font-mono tabular-nums">{{ localUtcOffset }}</span>
          </div>
          <div class="flex items-center justify-between gap-3 py-1">
            <span class="text-foreground text-xs tabular-nums">
              Утром ({{ morningLocalTime }})
            </span>
            <Switch
              :model-value="notifStatus.morningEnabled"
              :disabled="isSaving"
              aria-label="Утреннее напоминание"
              @update:model-value="toggleSlot('morningEnabled', $event)"
            />
          </div>
          <div class="h-px bg-white/[0.08]" />
          <div class="flex items-center justify-between gap-3 py-1">
            <span class="text-foreground text-xs tabular-nums">
              Вечером ({{ eveningLocalTime }})
            </span>
            <Switch
              :model-value="notifStatus.eveningEnabled"
              :disabled="isSaving"
              aria-label="Вечернее напоминание"
              @update:model-value="toggleSlot('eveningEnabled', $event)"
            />
          </div>
        </template>
      </div>
    </PopoverContent>
  </Popover>
</template>
