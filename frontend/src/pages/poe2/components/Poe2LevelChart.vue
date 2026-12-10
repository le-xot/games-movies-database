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

const activeIndex = ref<number | null>(null)

const chart = computed(() => {
  const dated = props.levelHistory
    .map((item) => ({ item, t: Date.parse(item.occurredAt) }))
    .filter((entry) => !Number.isNaN(entry.t))
    .sort((a, b) => a.t - b.t || a.item.level - b.item.level)

  if (dated.length < 2) return null

  const minTime = dated[0]!.t
  const maxTime = dated[dated.length - 1]!.t
  const timeSpan = Math.max(maxTime - minTime, 60_000)

  const maxLevel = Math.max(5, ...dated.map((entry) => entry.item.level))
  const minLevel = Math.min(1, ...dated.map((entry) => entry.item.level))
  const levelSpan = Math.max(maxLevel - minLevel, 1)
  const plotH = VIEW_H - PAD_Y * 2

  const points: ChartPoint[] = dated.map(({ item, t }) => {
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
    firstLevel: dated[0]!.item.level,
    lastLevel: dated[dated.length - 1]!.item.level,
    startLabel: formatEventTime(new Date(minTime).toISOString()),
    endLabel: formatEventTime(new Date(maxTime).toISOString()),
  }
})

const activePoint = computed(() => {
  const idx = activeIndex.value
  if (idx === null || !chart.value) return null
  const clamped = Math.min(chart.value.points.length - 1, Math.max(0, idx))
  return chart.value.points[clamped] ?? null
})

function selectNearestPoint(event: PointerEvent) {
  const current = chart.value
  const target = event.currentTarget as HTMLElement | null
  if (!current || !target) return
  const rect = target.getBoundingClientRect()
  if (rect.width <= 0) return

  const xPct = Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100))
  let closestIdx = 0
  let closestDist = Infinity
  for (let i = 0; i < current.points.length; i += 1) {
    const dist = Math.abs(current.points[i]!.xPct - xPct)
    if (dist < closestDist) {
      closestDist = dist
      closestIdx = i
    }
  }
  activeIndex.value = closestIdx
}

function handlePointerLeave(event: PointerEvent) {
  if (event.pointerType === 'touch') return
  if (document.activeElement === event.currentTarget) return
  activeIndex.value = null
}

function handleKeydown(event: KeyboardEvent) {
  const current = chart.value
  if (!current) return
  const lastIdx = current.points.length - 1
  const currentIdx = activeIndex.value === null ? null : Math.min(lastIdx, activeIndex.value)

  if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
    event.preventDefault()
    activeIndex.value = currentIdx === null ? 0 : Math.min(lastIdx, currentIdx + 1)
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
    event.preventDefault()
    activeIndex.value = currentIdx === null ? lastIdx : Math.max(0, currentIdx - 1)
  } else if (event.key === 'Home') {
    event.preventDefault()
    activeIndex.value = 0
  } else if (event.key === 'End') {
    event.preventDefault()
    activeIndex.value = lastIdx
  } else if (event.key === 'Escape') {
    activeIndex.value = null
  }
}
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

        <div
          class="relative h-36 w-full cursor-crosshair rounded-sm focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none sm:h-44"
          tabindex="0"
          role="slider"
          aria-label="График уровня персонажа по времени"
          :aria-valuemin="1"
          :aria-valuemax="chart.points.length"
          :aria-valuenow="
            Math.min(chart.points.length - 1, activeIndex ?? chart.points.length - 1) + 1
          "
          :aria-valuetext="
            activePoint
              ? `Уровень ${activePoint.level}, ${formatEventTime(activePoint.occurredAt)}${activePoint.zoneName ? `, ${activePoint.zoneName}` : ''}`
              : `${chart.firstLevel} → ${chart.lastLevel} ур.`
          "
          @pointerdown="selectNearestPoint"
          @pointermove="selectNearestPoint"
          @pointerleave="handlePointerLeave"
          @focus="activeIndex = activeIndex ?? chart.points.length - 1"
          @blur="activeIndex = null"
          @keydown="handleKeydown"
        >
          <svg
            :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`"
            preserveAspectRatio="none"
            class="block size-full select-none"
            aria-hidden="true"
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

          <span
            v-for="(point, index) in chart.points"
            :key="`${point.level}-${point.occurredAt}`"
            class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-orange-400 ring-2 ring-background transition-transform duration-150"
            :class="activeIndex === index ? 'z-10 size-2.5 scale-110' : 'size-1.5'"
            :style="{ left: `${point.xPct}%`, top: `${point.yPct}%` }"
            aria-hidden="true"
          />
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
