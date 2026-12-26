<script setup lang="ts">
import { Bell } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useTelegramLink } from '@/composables/use-telegram-link'
import { useWordleNotification } from '@/composables/use-wordle-notification'
import { formatUtcOffsetMinutes, getLocalUtcOffsetMinutes, mskToLocalClockTime } from '@/utils/time'

const isOpen = ref(false)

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

watch(isOpen, (open) => {
  if (open && notifStatus.value === undefined && !isLoading.value) {
    void refetch()
  }
})

watch(notifError, (err, prev) => {
  if (isOpen.value && err && err !== prev) {
    toast.error('Не удалось загрузить настройки уведомлений')
  }
})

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
        <Bell class="size-4" />
        <span
          v-if="isTgActive"
          class="absolute top-2 right-2 size-1.5 rounded-full bg-[#68b062] sm:top-1.5 sm:right-1.5"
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
          <p class="text-foreground text-xs font-semibold">Напоминания в Telegram</p>
          <button
            v-if="notifStatus?.available && notifStatus.connected"
            type="button"
            class="text-muted-foreground hover:text-destructive cursor-pointer text-[0.6875rem] transition-colors disabled:opacity-50"
            :disabled="isDisconnecting"
            @click="disconnectTelegram"
          >
            Отключить
          </button>
        </div>

        <p v-if="isInitialLoading" class="text-muted-foreground text-xs">Загрузка…</p>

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
            class="bg-foreground text-background hover:bg-foreground/90 h-8 w-full text-xs font-semibold"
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
