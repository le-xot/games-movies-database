<script setup lang="ts">
import { Clock } from '@lucide/vue'
import { computed, nextTick, ref, watch } from 'vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { normalizeClockTime, parseClockTime, stepClockTime } from '@/utils/time'

const HOURS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
const MINUTES = Array.from({ length: 12 }, (_, index) => String(index * 5).padStart(2, '0'))

const props = withDefaults(
  defineProps<{
    id?: string
    modelValue: string
    label: string
    disabled?: boolean
    dimmed?: boolean
  }>(),
  {
    id: undefined,
    disabled: false,
    dimmed: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  commit: []
}>()

const inputRef = ref<HTMLInputElement | null>(null)
const hoursListRef = ref<HTMLElement | null>(null)
const minutesListRef = ref<HTMLElement | null>(null)
const popoverOpen = ref(false)
const lastValidValue = ref(parseClockTime(props.modelValue) !== null ? props.modelValue : '12:00')

watch(
  () => props.modelValue,
  (next) => {
    if (parseClockTime(next) !== null) {
      lastValidValue.value = next
    }
  },
)

const parsedParts = computed(() => {
  const valid = parseClockTime(props.modelValue) !== null ? props.modelValue : lastValidValue.value
  const [hour = '12', minute = '00'] = valid.split(':')
  return { hour, minute }
})

function scrollSelected(container: HTMLElement | null) {
  if (!container) return
  const selected = container.querySelector<HTMLElement>('[data-selected="true"]')
  if (!selected) return
  container.scrollTop = selected.offsetTop - container.clientHeight / 2 + selected.clientHeight / 2
}

watch(
  [popoverOpen, hoursListRef, minutesListRef],
  async ([open, hoursEl, minutesEl]) => {
    if (!open) return
    await nextTick()
    scrollSelected(hoursEl)
    scrollSelected(minutesEl)
  },
  { flush: 'post' },
)

function onInput(event: Event) {
  const target = event.target as HTMLInputElement
  const raw = target.value.replace(/[^\d:]/g, '')

  let formatted = raw
  if (!raw.includes(':') && raw.length > 2) {
    formatted = `${raw.slice(0, 2)}:${raw.slice(2, 4)}`
  } else if (raw.includes(':')) {
    const [left = '', ...rest] = raw.split(':')
    formatted = `${left.slice(0, 2)}:${rest.join('').slice(0, 2)}`
  }

  if (formatted !== target.value) {
    target.value = formatted
  }
  emit('update:modelValue', formatted)
}

function finalizeAndCommit() {
  const normalized = normalizeClockTime(props.modelValue)
  if (normalized === null) {
    emit('update:modelValue', lastValidValue.value)
    return
  }
  lastValidValue.value = normalized
  if (normalized !== props.modelValue) {
    emit('update:modelValue', normalized)
  }
  emit('commit')
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    finalizeAndCommit()
    inputRef.value?.blur()
    return
  }

  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  event.preventDefault()

  const input = inputRef.value
  const caret = input?.selectionStart ?? 0
  const part: 'hour' | 'minute' = caret <= 2 ? 'hour' : 'minute'
  const delta = event.key === 'ArrowUp' ? 1 : -1
  const base = normalizeClockTime(props.modelValue) ?? lastValidValue.value
  const next = stepClockTime(base, part, delta)
  if (!next) return

  lastValidValue.value = next
  emit('update:modelValue', next)
  void nextTick(() => {
    if (!input) return
    if (part === 'hour') input.setSelectionRange(0, 2)
    else input.setSelectionRange(3, 5)
  })
}

function pickHour(hour: string) {
  const next = `${hour}:${parsedParts.value.minute}`
  lastValidValue.value = next
  emit('update:modelValue', next)
  emit('commit')
}

function pickMinute(minute: string) {
  const next = `${parsedParts.value.hour}:${minute}`
  lastValidValue.value = next
  emit('update:modelValue', next)
  emit('commit')
  popoverOpen.value = false
}
</script>

<template>
  <div
    :class="
      cn(
        'inline-flex h-8 w-[5.75rem] items-center rounded-md border border-white/[0.12] bg-white/[0.03] transition-colors focus-within:border-white/25 focus-within:ring-1 focus-within:ring-ring',
        dimmed && 'opacity-50',
        disabled && 'cursor-not-allowed opacity-50',
      )
    "
  >
    <input
      :id="id"
      ref="inputRef"
      :value="modelValue"
      type="text"
      inputmode="numeric"
      maxlength="5"
      placeholder="00:00"
      autocomplete="off"
      :aria-label="label"
      :disabled="disabled"
      class="h-full min-w-0 flex-1 bg-transparent pl-2.5 pr-0.5 text-sm tabular-nums text-foreground outline-none placeholder:text-muted-foreground/50 disabled:cursor-not-allowed"
      @input="onInput"
      @blur="finalizeAndCommit"
      @keydown="onKeydown"
    />

    <Popover v-model:open="popoverOpen">
      <PopoverTrigger as-child>
        <button
          type="button"
          :disabled="disabled"
          :aria-label="`Выбрать время: ${label}`"
          class="flex h-full w-7 shrink-0 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed"
        >
          <Clock class="size-3.5" aria-hidden="true" />
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        :side-offset="6"
        class="w-[152px] border-white/[0.12] bg-black p-1.5 shadow-xl"
      >
        <div class="grid grid-cols-2 gap-1">
          <div class="flex flex-col">
            <div class="pb-1 text-center text-[0.6875rem] font-medium text-muted-foreground">
              Часы
            </div>
            <div
              ref="hoursListRef"
              class="flex max-h-48 flex-col gap-0.5 overflow-y-auto overscroll-contain pr-0.5"
            >
              <button
                v-for="hour in HOURS"
                :key="hour"
                type="button"
                :data-selected="parsedParts.hour === hour"
                class="flex h-7 shrink-0 cursor-pointer items-center justify-center rounded text-xs tabular-nums transition-colors"
                :class="
                  parsedParts.hour === hour
                    ? 'bg-white/15 font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'
                "
                @click="pickHour(hour)"
              >
                {{ hour }}
              </button>
            </div>
          </div>

          <div class="flex flex-col border-l border-white/[0.08] pl-1">
            <div class="pb-1 text-center text-[0.6875rem] font-medium text-muted-foreground">
              Мин
            </div>
            <div
              ref="minutesListRef"
              class="flex max-h-48 flex-col gap-0.5 overflow-y-auto overscroll-contain pr-0.5"
            >
              <button
                v-for="minute in MINUTES"
                :key="minute"
                type="button"
                :data-selected="parsedParts.minute === minute"
                class="flex h-7 shrink-0 cursor-pointer items-center justify-center rounded text-xs tabular-nums transition-colors"
                :class="
                  parsedParts.minute === minute
                    ? 'bg-white/15 font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'
                "
                @click="pickMinute(minute)"
              >
                {{ minute }}
              </button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  </div>
</template>
