<script setup lang="ts">
import { Compass, ExternalLink, Flame, MapPin, Settings2, Skull, Swords, Timer } from '@lucide/vue'
import { computed, onMounted, onUnmounted, ref } from 'vue'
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

onMounted(() => {
  timerId = setInterval(() => {
    nowMs.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  if (timerId !== null) clearInterval(timerId)
})

const profile = computed(() => props.overview.profile)
const stats = computed(() => props.overview.stats)

const countdown = computed(() => getCountdownParts(profile.value.releaseAt, nowMs.value))
const hasActivity = computed(
  () => profile.value.lastEventAt !== null || stats.value.zonesVisited > 0,
)
const showCountdown = computed(() => !countdown.value.isPast && !hasActivity.value)

const classLabel = computed(() => {
  const parts = [profile.value.characterClass, profile.value.ascendancy].filter(Boolean)
  return parts.join(' · ')
})

const statusLabel = computed(() => {
  if (profile.value.isLive) return 'В Рэкласте'
  if (showCountdown.value) return 'До старта 1.0'
  if (profile.value.lastEventAt) {
    return `Не в сети · ${formatRelativeTime(profile.value.lastEventAt, nowMs.value)}`
  }
  return 'Ждём первый заход'
})
</script>

<template>
  <section
    class="relative overflow-hidden rounded-xl border border-border bg-white/[0.025] p-5 sm:p-6"
  >
    <div
      class="pointer-events-none absolute -right-24 -top-24 size-64 rounded-full bg-orange-500/10 blur-3xl"
      aria-hidden="true"
    />

    <div class="relative flex flex-col gap-5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 rounded-full border border-orange-500/30 bg-orange-500/10 px-2.5 py-1 text-xs font-medium text-orange-300"
          >
            <Swords class="size-3.5 shrink-0" />
            {{ profile.leagueName }}
          </span>

          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
            :class="
              profile.isLive
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                : 'border-border bg-white/[0.03] text-muted-foreground'
            "
          >
            <span
              class="size-1.5 rounded-full"
              :class="profile.isLive ? 'bg-emerald-400' : 'bg-muted-foreground/60'"
            />
            {{ statusLabel }}
          </span>
        </div>

        <Button
          v-if="isAdmin"
          variant="outline"
          size="sm"
          class="h-8 gap-1.5 border-border bg-white/[0.03] text-xs hover:bg-white/[0.08]"
          @click="emit('edit')"
        >
          <Settings2 class="size-3.5" />
          Настроить
        </Button>
      </div>

      <div
        v-if="showCountdown"
        class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
      >
        <div class="flex flex-col gap-1.5">
          <p
            class="flex items-center gap-1.5 text-xs uppercase tracking-wider text-muted-foreground"
          >
            <Timer class="size-3.5 text-orange-400" />
            Старт {{ formatReleaseDate(profile.releaseAt) }}
          </p>
          <div class="flex items-baseline gap-3 font-mono">
            <div class="flex flex-col">
              <span class="text-3xl font-bold tracking-tight sm:text-4xl">
                {{ pad2(countdown.days) }}
              </span>
              <span class="text-[0.6875rem] uppercase text-muted-foreground">дней</span>
            </div>
            <span class="text-2xl text-muted-foreground/40">:</span>
            <div class="flex flex-col">
              <span class="text-3xl font-bold tracking-tight sm:text-4xl">
                {{ pad2(countdown.hours) }}
              </span>
              <span class="text-[0.6875rem] uppercase text-muted-foreground">часов</span>
            </div>
            <span class="text-2xl text-muted-foreground/40">:</span>
            <div class="flex flex-col">
              <span class="text-3xl font-bold tracking-tight sm:text-4xl">
                {{ pad2(countdown.minutes) }}
              </span>
              <span class="text-[0.6875rem] uppercase text-muted-foreground">минут</span>
            </div>
            <span class="text-2xl text-muted-foreground/40">:</span>
            <div class="flex flex-col">
              <span class="text-3xl font-bold tracking-tight text-orange-400 sm:text-4xl">
                {{ pad2(countdown.seconds) }}
              </span>
              <span class="text-[0.6875rem] uppercase text-muted-foreground">секунд</span>
            </div>
          </div>
        </div>

        <div
          v-if="profile.buildName || classLabel || profile.note"
          class="flex flex-col gap-1 sm:items-end sm:text-right"
        >
          <p v-if="profile.buildName" class="text-sm font-semibold text-foreground">
            {{ profile.buildName }}
          </p>
          <p v-if="classLabel" class="text-xs text-muted-foreground">{{ classLabel }}</p>
          <p v-if="profile.note" class="max-w-md text-xs text-muted-foreground">
            {{ profile.note }}
          </p>
        </div>
      </div>

      <div v-else class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div class="flex min-w-0 flex-col gap-1.5">
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 class="truncate text-2xl font-bold tracking-tight sm:text-3xl">
              {{ profile.characterName || 'Персонаж пока не назван' }}
            </h2>
            <span
              v-if="profile.currentLevel > 0"
              class="inline-flex items-center rounded-md bg-orange-500/15 px-2 py-0.5 font-mono text-sm font-semibold text-orange-300 ring-1 ring-inset ring-orange-500/30"
            >
              Ур. {{ profile.currentLevel }}
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span v-if="classLabel">{{ classLabel }}</span>
            <span v-if="profile.buildName" class="text-foreground/90">{{ profile.buildName }}</span>
            <span v-if="profile.currentZone" class="inline-flex items-center gap-1 text-foreground">
              <MapPin class="size-3.5 shrink-0 text-orange-400" />
              {{ profile.currentZone }}
              <span v-if="profile.currentAreaLevel" class="text-xs text-muted-foreground">
                (ур. {{ profile.currentAreaLevel }})
              </span>
            </span>
          </div>

          <p v-if="profile.note" class="max-w-2xl text-xs text-muted-foreground">
            {{ profile.note }}
          </p>
        </div>

        <div
          v-if="profile.buildUrl || profile.poeNinjaUrl"
          class="flex shrink-0 flex-wrap items-center gap-2"
        >
          <a
            v-if="profile.buildUrl"
            :href="profile.buildUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-white/[0.04] px-3 text-xs font-medium text-foreground transition-colors hover:bg-white/[0.09]"
          >
            Билд / PoB
            <ExternalLink class="size-3 text-muted-foreground" />
          </a>
          <a
            v-if="profile.poeNinjaUrl"
            :href="profile.poeNinjaUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-white/[0.04] px-3 text-xs font-medium text-foreground transition-colors hover:bg-white/[0.09]"
          >
            poe.ninja
            <ExternalLink class="size-3 text-muted-foreground" />
          </a>
        </div>
      </div>

      <div
        v-if="(profile.buildUrl || profile.poeNinjaUrl) && showCountdown"
        class="flex flex-wrap items-center gap-2"
      >
        <a
          v-if="profile.buildUrl"
          :href="profile.buildUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-white/[0.04] px-3 text-xs font-medium text-foreground transition-colors hover:bg-white/[0.09]"
        >
          Стартовый билд / PoB
          <ExternalLink class="size-3 text-muted-foreground" />
        </a>
        <a
          v-if="profile.poeNinjaUrl"
          :href="profile.poeNinjaUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-white/[0.04] px-3 text-xs font-medium text-foreground transition-colors hover:bg-white/[0.09]"
        >
          poe.ninja
          <ExternalLink class="size-3 text-muted-foreground" />
        </a>
      </div>

      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div class="rounded-lg border border-border/70 bg-black/40 px-3.5 py-2.5">
          <div class="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Flame class="size-3.5 text-orange-400" />
            Уровень
          </div>
          <p class="mt-1 font-mono text-xl font-bold">
            {{ stats.highestLevel > 0 ? stats.highestLevel : '—' }}
          </p>
        </div>

        <div class="rounded-lg border border-border/70 bg-black/40 px-3.5 py-2.5">
          <div class="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Skull class="size-3.5 text-rose-400" />
            Смертей
          </div>
          <p class="mt-1 font-mono text-xl font-bold">{{ stats.deathCount }}</p>
        </div>

        <div class="rounded-lg border border-border/70 bg-black/40 px-3.5 py-2.5">
          <div class="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Compass class="size-3.5 text-sky-400" />
            Переходов
          </div>
          <p class="mt-1 font-mono text-xl font-bold">{{ stats.zonesVisited }}</p>
        </div>

        <div class="rounded-lg border border-border/70 bg-black/40 px-3.5 py-2.5">
          <div class="flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin class="size-3.5 text-amber-400" />
            Карт (эндгейм)
          </div>
          <p class="mt-1 font-mono text-xl font-bold">
            {{ stats.mapsVisited }}
            <span
              v-if="stats.highestAreaLevel"
              class="ml-1 text-xs font-normal text-muted-foreground"
            >
              макс. {{ stats.highestAreaLevel }}
            </span>
          </p>
        </div>
      </div>

      <p v-if="stats.firstEventAt" class="text-xs text-muted-foreground">
        Залёт начался {{ formatEventTime(stats.firstEventAt) }}
      </p>
    </div>
  </section>
</template>
