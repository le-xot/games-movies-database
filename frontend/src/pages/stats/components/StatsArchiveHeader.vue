<script setup lang="ts">
import { computed, ref } from 'vue'
import { RecordStatus } from '@/lib/api'
import { toPercent, type StatusSegment } from '@/pages/stats/constants/stats-constants'
import { pluralRu } from '@/utils/plural-ru'

const RECORD_FORMS = ['запись', 'записи', 'записей'] as const
const VOTE_FORMS = ['голос', 'голоса', 'голосов'] as const

const props = defineProps<{
  total: number
  ratedTotal: number
  friendsVotes: number
  archiveSegments: StatusSegment[]
  activeSegments: StatusSegment[]
}>()

const hoveredStatus = ref<RecordStatus | null>(null)

const archiveTotal = computed(() =>
  props.archiveSegments.reduce((sum, segment) => sum + segment.count, 0),
)
const activeTotal = computed(() =>
  props.activeSegments.reduce((sum, segment) => sum + segment.count, 0),
)
const doneCount = computed(
  () => props.archiveSegments.find((segment) => segment.status === RecordStatus.DONE)?.count ?? 0,
)
const visibleArchive = computed(() => props.archiveSegments.filter((segment) => segment.count > 0))
const visibleActive = computed(() => props.activeSegments.filter((segment) => segment.count > 0))

const activeHoveredSegment = computed(() =>
  hoveredStatus.value
    ? (visibleArchive.value.find((segment) => segment.status === hoveredStatus.value) ?? null)
    : null,
)

function archiveShare(segment: StatusSegment): number {
  return archiveTotal.value <= 0 ? 0 : segment.count / archiveTotal.value
}
</script>

<template>
  <section class="flex flex-col gap-3.5 border-b border-border pb-5 md:gap-4 md:pb-6">
    <!-- Мобильная шапка: компактная 2-колоночная сводка -->
    <div class="flex items-end justify-between gap-3 md:hidden">
      <div class="flex flex-col gap-0.5">
        <span class="font-mono text-4xl leading-none font-bold tracking-tight tabular-nums">
          {{ total }}
        </span>
        <span class="text-xs text-muted-foreground">
          {{ pluralRu(total, RECORD_FORMS) }} в кладовке
        </span>
      </div>

      <div class="flex flex-col items-end gap-0.5 text-right text-xs text-muted-foreground">
        <span>
          Завершено
          <strong class="font-mono font-semibold tabular-nums text-foreground">
            {{ toPercent(doneCount, total) }}
          </strong>
        </span>
        <span v-if="friendsVotes > 0">
          <strong class="font-mono font-semibold tabular-nums text-foreground">
            {{ friendsVotes }}
          </strong>
          {{ pluralRu(friendsVotes, VOTE_FORMS) }} друзей
        </span>
      </div>
    </div>

    <!-- Десктопная шапка -->
    <div class="hidden flex-wrap items-baseline justify-between gap-x-6 gap-y-2 md:flex">
      <div class="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
        <span class="font-mono text-[2.625rem] leading-none font-bold tracking-tight tabular-nums">
          {{ total }}
        </span>
        <span class="text-[15px] text-muted-foreground">
          {{ pluralRu(total, RECORD_FORMS) }} в кладовке
          <template v-if="friendsVotes > 0">
            ·
            <span class="font-mono tabular-nums text-foreground/85">{{ friendsVotes }}</span>
            {{ pluralRu(friendsVotes, VOTE_FORMS) }} друзей
          </template>
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span v-if="ratedTotal < total">
          Оценено
          <strong class="font-mono font-semibold tabular-nums text-foreground">
            {{ ratedTotal }} / {{ total }}
          </strong>
        </span>
        <span>
          Завершено
          <strong class="font-mono font-semibold tabular-nums text-foreground">
            {{ toPercent(doneCount, total) }}
          </strong>
        </span>
      </div>
    </div>

    <div class="grid grid-cols-1 items-stretch gap-3 md:grid-cols-[1fr_auto] md:gap-4">
      <div class="flex min-w-0 flex-col gap-2">
        <div class="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Итог архива ·
            <span class="font-mono tabular-nums text-foreground/80">{{ archiveTotal }}</span>
          </span>
          <span
            v-if="activeHoveredSegment"
            class="hidden font-mono tabular-nums text-foreground md:inline"
          >
            {{ activeHoveredSegment.label }}: {{ activeHoveredSegment.count }} ({{
              toPercent(activeHoveredSegment.count, total)
            }})
          </span>
          <span v-else-if="ratedTotal < total" class="font-mono text-[11px] tabular-nums md:hidden">
            оценено {{ ratedTotal }} / {{ total }}
          </span>
        </div>

        <div
          v-if="visibleArchive.length"
          class="flex h-7 w-full gap-0.5 overflow-hidden rounded-md bg-secondary/60"
          role="img"
          aria-label="Распределение итоговых статусов архива"
        >
          <div
            v-for="segment in visibleArchive"
            :key="segment.status"
            class="flex h-full cursor-default items-center justify-center overflow-hidden px-2 font-mono text-xs font-semibold whitespace-nowrap text-white/95 transition-[opacity,filter] duration-150"
            :class="
              hoveredStatus && hoveredStatus !== segment.status
                ? 'opacity-30'
                : 'hover:brightness-115'
            "
            :style="{
              width: `${archiveShare(segment) * 100}%`,
              backgroundColor: segment.color,
            }"
            :title="`${segment.label}: ${segment.count} (${toPercent(segment.count, total)})`"
            @mouseenter="hoveredStatus = segment.status"
            @mouseleave="hoveredStatus = null"
          >
            <span v-if="archiveShare(segment) >= 0.24" class="truncate">
              {{ segment.label }} · {{ segment.count }}
            </span>
            <span v-else-if="archiveShare(segment) >= 0.08">{{ segment.count }}</span>
          </div>
        </div>
        <div
          v-else
          class="flex h-7 items-center rounded-md bg-secondary/40 px-3 text-xs text-muted-foreground"
        >
          Нет завершённых записей
        </div>

        <!-- Мобилка: ровная 3-колоночная сетка итогов без переноса сирот -->
        <ul v-if="visibleArchive.length" class="grid grid-cols-3 gap-2 pt-0.5 md:hidden">
          <li
            v-for="segment in visibleArchive"
            :key="segment.status"
            class="flex flex-col gap-0.5 text-xs"
          >
            <span class="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span
                class="size-2 shrink-0 rounded-[2px]"
                :style="{ backgroundColor: segment.color }"
              />
              <span class="truncate">{{ segment.label }}</span>
            </span>
            <span class="font-mono tabular-nums">
              <strong class="font-semibold text-foreground">{{ segment.count }}</strong>
              <span class="ml-1 text-[11px] text-muted-foreground">
                {{ toPercent(segment.count, total) }}
              </span>
            </span>
          </li>
        </ul>

        <!-- Десктоп: однострочный ключ -->
        <ul
          v-if="visibleArchive.length"
          class="hidden flex-wrap gap-x-5 gap-y-1.5 pt-0.5 text-xs md:flex"
        >
          <li
            v-for="segment in visibleArchive"
            :key="segment.status"
            class="inline-flex cursor-default items-center gap-1.5 text-muted-foreground transition-opacity duration-150"
            :class="hoveredStatus && hoveredStatus !== segment.status ? 'opacity-35' : ''"
            @mouseenter="hoveredStatus = segment.status"
            @mouseleave="hoveredStatus = null"
          >
            <span
              class="size-2.5 shrink-0 rounded-[2px]"
              :style="{ backgroundColor: segment.color }"
            />
            <span>{{ segment.label }}</span>
            <strong class="font-mono font-medium tabular-nums text-foreground">
              {{ segment.count }}
            </strong>
            <span class="font-mono tabular-nums">({{ toPercent(segment.count, total) }})</span>
          </li>
        </ul>
      </div>

      <!-- Сейчас в работе: на мобилке компактная одна строка, на десктопе правый блок -->
      <div
        class="flex flex-row items-center justify-between gap-2 border-t border-border/60 pt-2.5 md:flex-col md:items-start md:justify-start md:border-t-0 md:border-l md:border-border md:pt-0 md:pl-4"
      >
        <div class="text-xs whitespace-nowrap text-muted-foreground">
          <span class="md:hidden">В работе · </span>
          <span class="hidden md:inline">Сейчас в работе · </span>
          <span class="font-mono tabular-nums text-foreground/80">{{ activeTotal }}</span>
        </div>

        <div
          v-if="visibleActive.length"
          class="flex flex-wrap items-center justify-end gap-1.5 md:justify-start md:gap-2"
        >
          <div
            v-for="segment in visibleActive"
            :key="segment.status"
            class="inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 px-2.5 text-xs font-medium whitespace-nowrap text-white/95 md:gap-2"
            :style="{ backgroundColor: segment.color }"
            :title="`${segment.label}: ${segment.count} (${toPercent(segment.count, total)})`"
          >
            <span>{{ segment.label }}</span>
            <span class="font-mono font-semibold tabular-nums">{{ segment.count }}</span>
          </div>
        </div>
        <div
          v-else
          class="inline-flex h-7 items-center rounded-md border border-border px-2.5 text-xs text-muted-foreground"
        >
          Очередь пуста
        </div>
      </div>
    </div>
  </section>
</template>
