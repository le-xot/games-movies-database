<script setup lang="ts">
import { resolvePoe2ZoneLabel } from '@gmdb/contract'
import { computed, ref } from 'vue'
import { formatEventTime } from '@/pages/poe2/utils/format-poe2'
import type { Poe2OverviewDTO } from '@/lib/api'

const props = defineProps<{
  levelHistory: Poe2OverviewDTO['levelHistory']
}>()

const VIEW_W = 1000
const VIEW_H = 160
const PAD_Y = 10

interface ChartPoint {
  xPct: number
  yPct: number
  x: number
  y: number
  level: number
  occurredAt: string
  zoneName: string | null
}

const hoveredLevel = ref<number | null>(null)

const chart = computed(() => {
  const history = props.levelHistory
  if (history.length < 2) return null

  const times = history.map((item) => Date.parse(item.occurredAt))
  const minTime = Math.min(...times)
  const maxTime = Math.max(...times)
  const timeSpan = Math.max(maxTime - minTime, 60_000)

  const maxLevel = Math.max(10, ...history.map((item) => item.level))
  const minLevel = Math.min(1, ...history.map((item) => item.level))
  const levelSpan = Math.max(maxLevel - minLevel, 1)
  const plotH = VIEW_H - PAD_Y * 2

  const points: ChartPoint[] = history.map((item, idx) => {
    const t = times[idx] ?? minTime
    const ratioX = (t - minTime) / timeSpan
    const ratioY = (item.level - minLevel) / levelSpan
    const x = Math.round(ratioX * VIEW_W * 10) / 10
    const y = Math.round((PAD_Y + plotH - ratioY * plotH) * 10) / 10
    return {
      xPct: ratioX * 100,
      yPct: ((PAD_Y + plotH - ratioY * plotH) / VIEW_H) * 100,
      x,
      y,
      level: item.level,
      occurredAt: item.occurredAt,
      zoneName: resolvePoe2ZoneLabel(item.zoneId, item.zoneName) || null,
    }
  })

  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ')

  const midLevel = Math.round((minLevel + maxLevel) / 2)

  return {
    points,
    linePath,
    maxLevel,
    midLevel,
    minLevel,
    firstLevel: history[0]?.level ?? 1,
    lastLevel: history[history.length - 1]?.level ?? 1,
    startLabel: formatEventTime(history[0]?.occurredAt ?? ''),
    endLabel: formatEventTime(history[history.length - 1]?.occurredAt ?? ''),
  }
})

const activePoint = computed(() =>
  hoveredLevel.value !== null
    ? (chart.value?.points.find((point) => point.level === hoveredLevel.value) ?? null)
    : null,
)
</script>

<template>
  <section class="flex flex-col gap-3 border-b border-border pb-6">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 class="text-[15px] font-semibold tracking-tight text-foreground">Прокачка</h2>

      <span v-if="activePoint" class="font-mono text-xs text-foreground tabular-nums">
        Ур. {{ activePoint.level }} · {{ formatEventTime(activePoint.occurredAt)
        }}<template v-if="activePoint.zoneName"> · {{ activePoint.zoneName }}</template>
      </span>
      <span v-else-if="chart" class="font-mono text-xs text-muted-foreground tabular-nums">
        {{ chart.firstLevel }} → {{ chart.lastLevel }} ур.
      </span>
    </div>

    <div v-if="chart" class="flex flex-col gap-1.5">
      <div class="grid grid-cols-[2rem_1fr] items-stretch gap-2.5">
        <div
          class="flex flex-col justify-between py-1 text-right font-mono text-xs leading-none text-muted-foreground tabular-nums"
          aria-hidden="true"
        >
          <span>{{ chart.maxLevel }}</span>
          <span>{{ chart.midLevel }}</span>
          <span>{{ chart.minLevel }}</span>
        </div>

        <div class="relative h-36 w-full sm:h-44" @mouseleave="hoveredLevel = null">
          <svg
            :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`"
            preserveAspectRatio="none"
            class="block size-full select-none"
            role="img"
            aria-label="График уровня персонажа по времени"
          >
            <line
              x1="0"
              :x2="VIEW_W"
              :y1="PAD_Y"
              :y2="PAD_Y"
              stroke="currentColor"
              stroke-opacity="0.1"
              vector-effect="non-scaling-stroke"
            />
            <line
              x1="0"
              :x2="VIEW_W"
              :y1="VIEW_H / 2"
              :y2="VIEW_H / 2"
              stroke="currentColor"
              stroke-opacity="0.1"
              vector-effect="non-scaling-stroke"
            />
            <line
              x1="0"
              :x2="VIEW_W"
              :y1="VIEW_H - PAD_Y"
              :y2="VIEW_H - PAD_Y"
              stroke="currentColor"
              stroke-opacity="0.1"
              vector-effect="non-scaling-stroke"
            />
            <line
              v-if="activePoint"
              :x1="activePoint.x"
              :x2="activePoint.x"
              :y1="PAD_Y"
              :y2="VIEW_H - PAD_Y"
              stroke="currentColor"
              stroke-opacity="0.22"
              stroke-dasharray="2 3"
              vector-effect="non-scaling-stroke"
            />
            <path
              :d="chart.linePath"
              fill="none"
              stroke="rgb(251 146 60)"
              stroke-width="2"
              stroke-linejoin="round"
              stroke-linecap="round"
              vector-effect="non-scaling-stroke"
            />
          </svg>

          <button
            v-for="point in chart.points"
            :key="point.level"
            type="button"
            class="group absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer p-2 focus-visible:outline-none"
            :style="{ left: `${point.xPct}%`, top: `${point.yPct}%` }"
            :aria-label="`Уровень ${point.level}, ${formatEventTime(point.occurredAt)}${point.zoneName ? `, ${point.zoneName}` : ''}`"
            @mouseenter="hoveredLevel = point.level"
            @focus="hoveredLevel = point.level"
            @blur="hoveredLevel = null"
          >
            <span
              class="block rounded-full bg-orange-400 ring-2 ring-background transition-transform duration-150 group-focus-visible:ring-ring"
              :class="hoveredLevel === point.level ? 'size-2.5 scale-110' : 'size-1.5'"
            />
          </button>
        </div>
      </div>

      <div
        class="flex items-center justify-between pl-[2.625rem] font-mono text-xs text-muted-foreground tabular-nums"
      >
        <span>{{ chart.startLabel }}</span>
        <span>{{ chart.endLabel }}</span>
      </div>
    </div>

    <p v-else class="text-sm text-muted-foreground">Пока недостаточно данных для графика.</p>
  </section>
</template>
