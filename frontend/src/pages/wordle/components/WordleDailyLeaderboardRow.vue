<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { useMediaQuery } from '@vueuse/core'
import { computed, onBeforeUnmount, ref } from 'vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { WordleGameStatus } from '@/lib/api'
import WordleGuessGrid from '@/pages/wordle/components/WordleGuessGrid.vue'
import {
  formatAttemptOrdinal,
  sanitizeDisplayLogin,
} from '@/pages/wordle/constants/wordle-constants'
import type { WordleDailyLeaderboardEntryDTO } from '@/lib/api'

const props = withDefaults(
  defineProps<{
    entry: WordleDailyLeaderboardEntryDTO
    rank?: number
    isCurrentUser?: boolean
    previewMode?: 'inline' | 'popover'
  }>(),
  { previewMode: 'popover' },
)

const isOpen = ref(false)
const hoverOpened = ref(false)
const hoverCapable = useMediaQuery('(hover: hover) and (pointer: fine)')
let closeTimer: ReturnType<typeof setTimeout> | undefined

function openPreview() {
  if (closeTimer) clearTimeout(closeTimer)
  hoverOpened.value = true
  isOpen.value = true
}

function scheduleClose() {
  if (closeTimer) clearTimeout(closeTimer)
  closeTimer = setTimeout(() => {
    isOpen.value = false
  }, 80)
}

function handleOpenChange(value: boolean) {
  if (value) hoverOpened.value = false
  if (closeTimer) clearTimeout(closeTimer)
  isOpen.value = value
}

/**
 * При закрытии reka возвращает фокус на триггер. Если поповер был открыт наведением,
 * этот фокус уходит на чужой триггер и соседний поповер воспринимает его как
 * focusOutside — и тоже закрывается. Для hover-сценария возврат фокуса не нужен.
 */
function handleCloseAutoFocus(event: Event) {
  if (hoverOpened.value) event.preventDefault()
}

function handleRowEnter() {
  if (props.previewMode === 'popover' && hoverCapable.value) openPreview()
}

function handleRowLeave() {
  if (props.previewMode === 'popover' && hoverCapable.value) scheduleClose()
}

const isWin = computed(() => props.entry.status === WordleGameStatus.WON)

const displayLogin = computed(() => sanitizeDisplayLogin(props.entry.login))

const resultLabel = computed(() =>
  isWin.value ? formatAttemptOrdinal(props.entry.attempts) : 'не угадал',
)

onBeforeUnmount(() => {
  if (closeTimer) clearTimeout(closeTimer)
})
</script>

<template>
  <li
    class="rounded-lg transition-colors"
    :class="isCurrentUser ? 'bg-white/[0.055]' : 'hover:bg-white/[0.045]'"
  >
    <Popover :open="isOpen" @update:open="handleOpenChange">
      <PopoverTrigger as-child>
        <button
          type="button"
          :aria-expanded="isOpen"
          class="focus-visible:ring-ring flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left focus-visible:ring-2 focus-visible:outline-none"
          @mouseenter="handleRowEnter"
          @mouseleave="handleRowLeave"
        >
          <span
            v-if="rank !== undefined"
            class="w-4 shrink-0 text-right font-mono text-xs tabular-nums"
            :class="rank === 1 && isWin ? 'font-bold text-amber-400' : 'text-muted-foreground'"
          >
            {{ rank }}
          </span>
          <UserAvatar
            :profile-image-url="entry.profileImageUrl"
            :login="entry.login"
            :frame-id="entry.avatarFrameId"
            size="size-8"
          />
          <span
            class="min-w-0 flex-1 truncate text-sm"
            :class="isCurrentUser ? 'font-semibold' : 'font-medium'"
          >
            {{ displayLogin }}
          </span>
          <span class="sr-only">{{ resultLabel }}</span>
          <span
            aria-hidden="true"
            class="shrink-0 pr-0.5 font-mono text-sm font-bold tabular-nums"
            :class="
              isWin
                ? entry.attempts <= 3
                  ? 'text-[#68b062]'
                  : 'text-foreground'
                : 'text-muted-foreground font-medium'
            "
          >
            {{ isWin ? entry.attempts : '×' }}
          </span>
          <ChevronDown
            v-if="previewMode === 'inline'"
            class="text-muted-foreground size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none"
            :class="isOpen ? 'rotate-180' : ''"
            aria-hidden="true"
          />
        </button>
      </PopoverTrigger>

      <PopoverContent
        v-if="previewMode === 'popover'"
        side="left"
        align="center"
        :side-offset="12"
        data-wordle-nonblocking=""
        class="bg-popover w-auto rounded-lg border border-white/[0.1] p-3.5 shadow-md"
        @mouseenter="openPreview"
        @mouseleave="scheduleClose"
        @open-auto-focus.prevent
        @close-auto-focus="handleCloseAutoFocus"
      >
        <div class="flex flex-col gap-2.5">
          <div class="flex items-baseline justify-between gap-3">
            <span class="text-foreground text-sm font-semibold">{{ displayLogin }}</span>
            <span class="text-muted-foreground text-xs">{{ resultLabel }}</span>
          </div>
          <WordleGuessGrid :guesses="entry.guesses" />
        </div>
      </PopoverContent>
    </Popover>

    <div v-if="previewMode === 'inline' && isOpen" class="px-2.5 pt-1 pb-2.5">
      <WordleGuessGrid :guesses="entry.guesses" />
    </div>
  </li>
</template>
