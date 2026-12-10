<script setup lang="ts">
import {
  isPoe2Live,
  resolvePoe2AscendancyLabel,
  resolvePoe2ClassLabel,
  resolvePoe2ZoneLabel,
} from '@gmdb/contract'
import { ArrowUpRight, Settings2 } from '@lucide/vue'
import { computed, onUnmounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import {
  formatEventTime,
  formatRelativeTime,
  formatReleaseDate,
  getCountdownParts,
  pad2,
} from '@/pages/poe2/utils/format-poe2'
import type { Poe2OverviewDTO } from '@/lib/api'

const props = defineProps<{
  overview: Poe2OverviewDTO
  isAdmin: boolean
}>()

const emit = defineEmits<{
  edit: []
}>()

const nowMs = ref(Date.now())
let timerId: ReturnType<typeof setInterval> | null = null

const profile = computed(() => props.overview.profile)
const stats = computed(() => props.overview.stats)

const countdown = computed(() => getCountdownParts(profile.value.releaseAt, nowMs.value))
const hasActivity = computed(
  () =>
    profile.value.lastEventAt !== null ||
    stats.value.firstEventAt !== null ||
    stats.value.zonesVisited > 0,
)
const showCountdown = computed(() => !countdown.value.isPast && !hasActivity.value)
const isLive = computed(() => isPoe2Live(profile.value.lastEventAt, nowMs.value))

watch(
  showCountdown,
  (isCountingDown) => {
    if (timerId !== null) clearInterval(timerId)
    const intervalMs = isCountingDown ? 1000 : 30_000
    timerId = setInterval(() => {
      nowMs.value = Date.now()
    }, intervalMs)
  },
  { immediate: true },
)

watch([() => profile.value.lastEventAt, () => profile.value.releaseAt], () => {
  nowMs.value = Date.now()
})

onUnmounted(() => {
  if (timerId !== null) clearInterval(timerId)
})

const characterMeta = computed(() => {
  const classLabel = resolvePoe2ClassLabel(profile.value.characterClass)
  const ascendancyLabel = resolvePoe2AscendancyLabel(profile.value.ascendancy)
  const parts = [
    classLabel,
    ascendancyLabel && ascendancyLabel !== classLabel ? ascendancyLabel : '',
    profile.value.buildName,
  ].filter(Boolean)
  return parts.join(' · ')
})

const currentZoneLabel = computed(() =>
  resolvePoe2ZoneLabel(profile.value.currentZoneId, profile.value.currentZone),
)

const statusText = computed(() => {
  if (isLive.value) return 'В игре'
  if (showCountdown.value) return `Старт ${formatReleaseDate(profile.value.releaseAt)}`
  if (profile.value.lastEventAt) {
    return `Не в сети · ${formatRelativeTime(profile.value.lastEventAt, nowMs.value)}`
  }
  return 'Не в сети'
})
</script>

<template>
  <header class="flex flex-col gap-5 border-b border-border pb-6">
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 class="text-2xl font-semibold tracking-tight text-foreground">Path of Exile 2</h1>
        <span class="text-sm text-muted-foreground">{{ profile.leagueName }}</span>
        <span class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <span
            class="size-1.5 shrink-0 rounded-full"
            :class="isLive ? 'bg-orange-400' : 'bg-muted-foreground/50'"
            aria-hidden="true"
          />
          <span :class="isLive ? 'font-medium text-foreground' : ''">
            {{ statusText }}
          </span>
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-3">
        <a
          v-if="profile.buildUrl"
          :href="profile.buildUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          Билд
          <ArrowUpRight class="size-3.5" aria-hidden="true" />
        </a>
        <a
          v-if="profile.poeNinjaUrl"
          :href="profile.poeNinjaUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          poe.ninja
          <ArrowUpRight class="size-3.5" aria-hidden="true" />
        </a>
        <Button
          v-if="isAdmin"
          variant="outline"
          size="sm"
          class="h-8 gap-1.5 text-xs"
          @click="emit('edit')"
        >
          <Settings2 class="size-3.5" aria-hidden="true" />
          Настроить
        </Button>
      </div>
    </div>

    <div
      v-if="showCountdown"
      class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
    >
      <div class="flex flex-col gap-1.5">
        <div
          class="flex items-baseline gap-2.5 font-mono tabular-nums sm:gap-3.5"
          role="timer"
          aria-label="Обратный отсчёт до старта"
        >
          <div class="flex items-baseline gap-1">
            <span class="text-3xl leading-none font-bold tracking-tight sm:text-[2.625rem]">
              {{ pad2(countdown.days) }}
            </span>
            <span class="text-xs text-muted-foreground">д</span>
          </div>
          <span class="text-xl text-muted-foreground/35" aria-hidden="true">:</span>
          <div class="flex items-baseline gap-1">
            <span class="text-3xl leading-none font-bold tracking-tight sm:text-[2.625rem]">
              {{ pad2(countdown.hours) }}
            </span>
            <span class="text-xs text-muted-foreground">ч</span>
          </div>
          <span class="text-xl text-muted-foreground/35" aria-hidden="true">:</span>
          <div class="flex items-baseline gap-1">
            <span class="text-3xl leading-none font-bold tracking-tight sm:text-[2.625rem]">
              {{ pad2(countdown.minutes) }}
            </span>
            <span class="text-xs text-muted-foreground">м</span>
          </div>
          <span class="text-xl text-muted-foreground/35" aria-hidden="true">:</span>
          <div class="flex items-baseline gap-1">
            <span
              class="text-3xl leading-none font-bold tracking-tight text-orange-400 sm:text-[2.625rem]"
            >
              {{ pad2(countdown.seconds) }}
            </span>
            <span class="text-xs text-muted-foreground">с</span>
          </div>
        </div>
      </div>

      <div
        v-if="characterMeta || profile.note"
        class="flex flex-col gap-1 border-t border-border/60 pt-3 sm:items-end sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6 sm:text-right"
      >
        <p v-if="characterMeta" class="text-sm font-medium text-foreground">{{ characterMeta }}</p>
        <p v-if="profile.note" class="max-w-md text-xs text-muted-foreground">
          {{ profile.note }}
        </p>
      </div>
    </div>

    <div v-else class="grid grid-cols-1 items-end gap-5 md:grid-cols-[1fr_auto] md:gap-8">
      <div class="flex min-w-0 flex-col gap-1.5">
        <div class="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span
            v-if="profile.currentLevel > 0"
            class="font-mono text-[2.625rem] leading-none font-bold tracking-tight text-orange-400 tabular-nums"
          >
            {{ profile.currentLevel }}
          </span>
          <div class="flex min-w-0 flex-col gap-0.5">
            <span
              class="truncate text-xl leading-tight font-semibold tracking-tight text-foreground sm:text-2xl"
            >
              {{ profile.characterName || 'Персонаж ещё не создан' }}
            </span>
            <span v-if="characterMeta" class="truncate text-xs text-muted-foreground">
              {{ characterMeta }}
            </span>
          </div>
        </div>

        <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span v-if="currentZoneLabel">
            Локация:
            <strong class="font-medium text-foreground">{{ currentZoneLabel }}</strong>
            <span v-if="profile.currentAreaLevel" class="ml-1 font-mono tabular-nums">
              ({{ profile.currentAreaLevel }})
            </span>
          </span>
          <span v-if="stats.firstEventAt">
            Старт:
            <span class="font-mono tabular-nums text-foreground/80">
              {{ formatEventTime(stats.firstEventAt) }}
            </span>
          </span>
        </div>

        <p v-if="profile.note" class="max-w-[65ch] text-xs text-muted-foreground">
          {{ profile.note }}
        </p>
      </div>

      <dl
        class="grid grid-cols-3 gap-x-6 gap-y-2 border-t border-border/60 pt-4 md:border-t-0 md:border-l md:border-border md:pt-0 md:pl-6"
      >
        <div class="flex flex-col gap-0.5">
          <dt class="text-xs text-muted-foreground">Смертей</dt>
          <dd
            class="font-mono text-xl font-semibold tabular-nums"
            :class="stats.deathCount > 0 ? 'text-rose-400' : 'text-foreground'"
          >
            {{ stats.deathCount }}
          </dd>
        </div>

        <div class="flex flex-col gap-0.5">
          <dt class="text-xs text-muted-foreground">Локаций</dt>
          <dd class="font-mono text-xl font-semibold text-foreground tabular-nums">
            {{ stats.zonesVisited }}
          </dd>
        </div>

        <div class="flex flex-col gap-0.5">
          <dt class="text-xs text-muted-foreground">Карт</dt>
          <dd class="font-mono text-xl font-semibold text-foreground tabular-nums">
            {{ stats.mapsVisited }}
            <span
              v-if="stats.highestAreaLevel"
              class="ml-1 text-xs font-normal text-muted-foreground"
            >
              до {{ stats.highestAreaLevel }}
            </span>
          </dd>
        </div>
      </dl>
    </div>
  </header>
</template>
