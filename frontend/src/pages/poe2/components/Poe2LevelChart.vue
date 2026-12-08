<script setup lang="ts">
import { TrendingUp } from '@lucide/vue'
import { computed } from 'vue'
import { formatEventTime } from '@/pages/poe2/utils/format-poe2'
import type { Poe2OverviewDTO } from '@/lib/api'

const props = defineProps<{
  levelHistory: Poe2OverviewDTO['levelHistory']
}>()

const WIDTH = 640
const HEIGHT = 180
const PAD_LEFT = 34
const PAD_RIGHT = 14
const PAD_TOP = 14
const PAD_BOTTOM = 24

interface ChartPoint {
  x: number
  y: number
  level: number
  occurredAt: string
  zoneName: string | null
}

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

  const plotW = WIDTH - PAD_LEFT - PAD_RIGHT
  const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM

  const points: ChartPoint[] = history.map((item, idx) => {
    const t = times[idx] ?? minTime
    const x = PAD_LEFT + ((t - minTime) / timeSpan) * plotW
    const y = PAD_TOP + plotH - ((item.level - minLevel) / levelSpan) * plotH
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      level: item.level,
      occurredAt: item.occurredAt,
      zoneName: item.zoneName,
    }
  })

  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ')

  const baselineY = PAD_TOP + plotH
  const firstX = points[0]?.x ?? PAD_LEFT
  const lastX = points[points.length - 1]?.x ?? PAD_LEFT
  const areaPath = `${linePath} L ${lastX} ${baselineY} L ${firstX} ${baselineY} Z`

  const midLevel = Math.round((minLevel + maxLevel) / 2)
  const yTicks = [
    { label: String(maxLevel), y: PAD_TOP },
    { label: String(midLevel), y: PAD_TOP + plotH / 2 },
    { label: String(minLevel), y: baselineY },
  ]

  return {
    points,
    linePath,
    areaPath,
    yTicks,
    startLabel: formatEventTime(history[0]?.occurredAt ?? ''),
    endLabel: formatEventTime(history[history.length - 1]?.occurredAt ?? ''),
  }
})
</script>

<template>
  <section class="flex flex-col gap-3 rounded-xl border border-border bg-white/[0.02] p-4 sm:p-5">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <TrendingUp class="size-4 text-orange-400" />
        <h2 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          График прокачки
        </h2>
      </div>
      <span v-if="levelHistory.length > 0" class="text-xs text-muted-foreground">
        {{ levelHistory.length }} апов
      </span>
    </div>

    <div v-if="chart" class="w-full overflow-hidden">
      <svg
        :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
        class="h-44 w-full select-none"
        role="img"
        aria-label="График уровня персонажа по времени"
      >
        <defs>
          <linearGradient id="poe2-level-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="rgb(251 146 60)" stop-opacity="0.32" />
            <stop offset="100%" stop-color="rgb(251 146 60)" stop-opacity="0.02" />
          </linearGradient>
        </defs>

        <g v-for="tick in chart.yTicks" :key="tick.label">
          <line
            :x1="PAD_LEFT"
            :x2="WIDTH - PAD_RIGHT"
            :y1="tick.y"
            :y2="tick.y"
            stroke="currentColor"
            stroke-opacity="0.08"
            stroke-dasharray="3 4"
          />
          <text
            :x="PAD_LEFT - 8"
            :y="tick.y + 4"
            text-anchor="end"
            class="fill-muted-foreground font-mono text-[10px]"
          >
            {{ tick.label }}
          </text>
        </g>

        <path :d="chart.areaPath" fill="url(#poe2-level-fill)" />
        <path
          :d="chart.linePath"
          fill="none"
          stroke="rgb(251 146 60)"
          stroke-width="2"
          stroke-linejoin="round"
          stroke-linecap="round"
        />

        <circle
          v-for="point in chart.points"
          :key="point.level"
          :cx="point.x"
          :cy="point.y"
          r="3"
          class="fill-orange-400 stroke-black"
          stroke-width="1.5"
        >
          <title>
            Ур. {{ point.level }} · {{ formatEventTime(point.occurredAt)
            }}{{ point.zoneName ? ` · ${point.zoneName}` : '' }}
          </title>
        </circle>

        <text
          :x="PAD_LEFT"
          :y="HEIGHT - 4"
          text-anchor="start"
          class="fill-muted-foreground font-mono text-[10px]"
        >
          {{ chart.startLabel }}
        </text>
        <text
          :x="WIDTH - PAD_RIGHT"
          :y="HEIGHT - 4"
          text-anchor="end"
          class="fill-muted-foreground font-mono text-[10px]"
        >
          {{ chart.endLabel }}
        </text>
      </svg>
    </div>

    <div
      v-else
      class="flex h-32 items-center justify-center rounded-lg border border-dashed border-border/70 px-4 text-center text-xs text-muted-foreground"
    >
      Кривая прокачки появится после пары полученных уровней в игре.
    </div>
  </section>
</template>
