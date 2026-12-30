<script setup lang="ts">
import { computed } from 'vue'
import { RecordGrade } from '@/lib/api'
import {
  toPercent,
  toWholePercent,
  type GradeComparisonRow,
} from '@/pages/stats/constants/stats-constants'
import { pluralRu } from '@/utils/plural-ru'

const RECORD_FORMS = ['запись', 'записи', 'записей'] as const
const VOTE_FORMS = ['голос', 'голоса', 'голосов'] as const

const props = defineProps<{
  rows: GradeComparisonRow[]
  myTotal: number
  friendsTotal: number
  hoveredGrade: RecordGrade | null
}>()

const emit = defineEmits<{
  'update:hoveredGrade': [grade: RecordGrade | null]
}>()

const hasData = computed(() => props.myTotal > 0 || props.friendsTotal > 0)

const maxShare = computed(() => {
  const shares = props.rows.flatMap((row) => [
    props.myTotal > 0 ? row.myCount / props.myTotal : 0,
    props.friendsTotal > 0 ? row.friendsCount / props.friendsTotal : 0,
  ])
  return Math.max(...shares, 0.01)
})

function barWidth(count: number, total: number): string {
  if (total <= 0 || count <= 0) return '0%'
  const share = count / total
  return `${Math.max((share / maxShare.value) * 100, 2).toFixed(1)}%`
}

function stackedShare(count: number, total: number): number {
  return total <= 0 ? 0 : count / total
}

function isDimmed(grade: RecordGrade): boolean {
  return props.hoveredGrade !== null && props.hoveredGrade !== grade
}

function toggleMobileGrade(grade: RecordGrade) {
  emit('update:hoveredGrade', props.hoveredGrade === grade ? null : grade)
}
</script>

<template>
  <section class="border-border flex flex-col gap-3.5 border-b pb-5 sm:gap-4 sm:pb-6">
    <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h2 class="text-foreground text-[15px] font-semibold tracking-tight">Оценки: мои и друзей</h2>
      <p class="text-muted-foreground hidden text-xs sm:block">
        Доли внутри каждой группы — мои
        <span class="text-foreground/80 font-mono tabular-nums">{{ myTotal }}</span>
        {{ pluralRu(myTotal, RECORD_FORMS) }} и
        <span class="text-foreground/80 font-mono tabular-nums">{{ friendsTotal }}</span>
        {{ pluralRu(friendsTotal, VOTE_FORMS) }} друзей
      </p>
    </div>

    <p v-if="!hasData" class="text-muted-foreground py-4 text-sm">Пока нет оценок</p>

    <template v-else>
      <!-- Десктоп: расходящееся зеркало с фиксированными внешними колонками цифр -->
      <div
        class="hidden items-center gap-x-3.5 gap-y-2.5 sm:grid sm:grid-cols-[6.75rem_1fr_9.5rem_1fr_6.75rem]"
      >
        <div
          class="border-border text-muted-foreground col-span-2 border-b pb-1.5 text-right text-[11px] font-medium"
        >
          Мои оценки · <span class="font-mono tabular-nums">{{ myTotal }}</span>
        </div>
        <div
          class="border-border text-muted-foreground border-b pb-1.5 text-center text-[11px] font-medium"
        >
          Оценка
        </div>
        <div
          class="border-border text-muted-foreground col-span-2 border-b pb-1.5 text-left text-[11px] font-medium"
        >
          Голоса друзей · <span class="font-mono tabular-nums">{{ friendsTotal }}</span>
        </div>

        <template v-for="row in rows" :key="row.grade">
          <div
            class="grid cursor-default grid-cols-[2.5rem_3.5rem] items-baseline justify-end gap-3 text-right font-mono tabular-nums transition-opacity duration-150"
            :class="isDimmed(row.grade) ? 'opacity-25' : ''"
            @mouseenter="emit('update:hoveredGrade', row.grade)"
            @mouseleave="emit('update:hoveredGrade', null)"
          >
            <span class="text-muted-foreground text-xs">{{ row.myCount }}</span>
            <span class="text-foreground text-[13px] font-semibold">
              {{ toPercent(row.myCount, myTotal) }}
            </span>
          </div>

          <div
            class="bg-secondary/65 flex h-6 cursor-default justify-end overflow-hidden rounded transition-opacity duration-150"
            :class="isDimmed(row.grade) ? 'opacity-25' : ''"
            :title="`Мои · ${row.label}: ${row.myCount} (${toPercent(row.myCount, myTotal)})`"
            @mouseenter="emit('update:hoveredGrade', row.grade)"
            @mouseleave="emit('update:hoveredGrade', null)"
          >
            <div
              class="h-full rounded-l transition-[width,filter] duration-200 hover:brightness-115"
              :style="{
                width: barWidth(row.myCount, myTotal),
                backgroundColor: row.color,
              }"
            />
          </div>

          <div
            class="text-foreground mx-auto flex w-[8.75rem] cursor-default items-center justify-start gap-2 text-[13px] font-medium whitespace-nowrap transition-opacity duration-150"
            :class="isDimmed(row.grade) ? 'opacity-30' : ''"
            @mouseenter="emit('update:hoveredGrade', row.grade)"
            @mouseleave="emit('update:hoveredGrade', null)"
          >
            <span class="w-4 text-center" aria-hidden="true">{{ row.emoji }}</span>
            <span>{{ row.label }}</span>
          </div>

          <div
            class="bg-secondary/65 flex h-6 cursor-default justify-start overflow-hidden rounded transition-opacity duration-150"
            :class="isDimmed(row.grade) ? 'opacity-25' : ''"
            :title="`Друзья · ${row.label}: ${row.friendsCount} (${toPercent(row.friendsCount, friendsTotal)})`"
            @mouseenter="emit('update:hoveredGrade', row.grade)"
            @mouseleave="emit('update:hoveredGrade', null)"
          >
            <div
              class="h-full rounded-r transition-[width,filter] duration-200 hover:brightness-115"
              :style="{
                width: barWidth(row.friendsCount, friendsTotal),
                backgroundColor: row.color,
              }"
            />
          </div>

          <div
            class="grid cursor-default grid-cols-[3.5rem_2.5rem] items-baseline justify-start gap-3 text-right font-mono tabular-nums transition-opacity duration-150"
            :class="isDimmed(row.grade) ? 'opacity-25' : ''"
            @mouseenter="emit('update:hoveredGrade', row.grade)"
            @mouseleave="emit('update:hoveredGrade', null)"
          >
            <span class="text-foreground text-[13px] font-semibold">
              {{ toPercent(row.friendsCount, friendsTotal) }}
            </span>
            <span class="text-muted-foreground text-xs">{{ row.friendsCount }}</span>
          </div>
        </template>
      </div>

      <!-- Мобилка: две стековые полосы вплотную + компактная таблица сравнения -->
      <div class="flex flex-col gap-3.5 sm:hidden">
        <div class="flex flex-col gap-2">
          <div class="grid grid-cols-[3.5rem_1fr] items-center gap-2.5">
            <span class="text-muted-foreground text-xs font-medium">Мои</span>
            <div class="bg-secondary/60 flex h-6 gap-0.5 overflow-hidden rounded-[5px]">
              <button
                v-for="row in rows"
                v-show="row.myCount > 0"
                :key="row.grade"
                type="button"
                class="flex h-full items-center justify-center overflow-hidden font-mono text-[11px] font-semibold text-white/95 tabular-nums transition-opacity duration-150"
                :class="isDimmed(row.grade) ? 'opacity-25' : ''"
                :style="{
                  width: `${stackedShare(row.myCount, myTotal) * 100}%`,
                  backgroundColor: row.color,
                }"
                :aria-label="`Мои · ${row.label}: ${row.myCount} (${toPercent(row.myCount, myTotal)})`"
                @click="toggleMobileGrade(row.grade)"
              >
                <span v-if="stackedShare(row.myCount, myTotal) >= 0.11">
                  {{ toWholePercent(row.myCount, myTotal) }}
                </span>
              </button>
            </div>
          </div>

          <div v-if="friendsTotal > 0" class="grid grid-cols-[3.5rem_1fr] items-center gap-2.5">
            <span class="text-muted-foreground text-xs font-medium">Друзья</span>
            <div class="bg-secondary/60 flex h-6 gap-0.5 overflow-hidden rounded-[5px]">
              <button
                v-for="row in rows"
                v-show="row.friendsCount > 0"
                :key="row.grade"
                type="button"
                class="flex h-full items-center justify-center overflow-hidden font-mono text-[11px] font-semibold text-white/95 tabular-nums transition-opacity duration-150"
                :class="isDimmed(row.grade) ? 'opacity-25' : ''"
                :style="{
                  width: `${stackedShare(row.friendsCount, friendsTotal) * 100}%`,
                  backgroundColor: row.color,
                }"
                :aria-label="`Друзья · ${row.label}: ${row.friendsCount} (${toPercent(row.friendsCount, friendsTotal)})`"
                @click="toggleMobileGrade(row.grade)"
              >
                <span v-if="stackedShare(row.friendsCount, friendsTotal) >= 0.11">
                  {{ toWholePercent(row.friendsCount, friendsTotal) }}
                </span>
              </button>
            </div>
          </div>
        </div>

        <table class="w-full border-collapse text-xs">
          <thead>
            <tr class="border-border text-muted-foreground border-b text-[11px]">
              <th class="pb-1.5 text-left font-medium">Оценка</th>
              <th class="pb-1.5 text-right font-medium">
                Мои <span class="font-mono tabular-nums">({{ myTotal }})</span>
              </th>
              <th v-if="friendsTotal > 0" class="pb-1.5 text-right font-medium">
                Друзья <span class="font-mono tabular-nums">({{ friendsTotal }})</span>
              </th>
            </tr>
          </thead>
          <tbody class="divide-border/50 divide-y">
            <tr
              v-for="row in rows"
              :key="row.grade"
              class="transition-opacity duration-150"
              :class="isDimmed(row.grade) ? 'opacity-30' : ''"
              @click="toggleMobileGrade(row.grade)"
            >
              <td class="py-2 pr-2">
                <span class="text-foreground inline-flex items-center gap-1.5 font-medium">
                  <span
                    class="inline-flex h-[18px] w-5 shrink-0 items-center justify-center rounded text-[11px] leading-none"
                    :style="{ backgroundColor: row.color }"
                    aria-hidden="true"
                  >
                    {{ row.emoji }}
                  </span>
                  <span>{{ row.label }}</span>
                </span>
              </td>
              <td class="py-2 pl-2 text-right font-mono whitespace-nowrap tabular-nums">
                <span
                  class="inline-grid grid-cols-[2.75rem_1.75rem] items-baseline gap-1.5 text-right"
                >
                  <strong class="text-foreground font-semibold">
                    {{ toPercent(row.myCount, myTotal) }}
                  </strong>
                  <span class="text-muted-foreground text-[11px]">{{ row.myCount }}</span>
                </span>
              </td>
              <td
                v-if="friendsTotal > 0"
                class="py-2 pl-2.5 text-right font-mono whitespace-nowrap tabular-nums"
              >
                <span
                  class="inline-grid grid-cols-[2.75rem_1.75rem] items-baseline gap-1.5 text-right"
                >
                  <strong class="text-foreground font-semibold">
                    {{ toPercent(row.friendsCount, friendsTotal) }}
                  </strong>
                  <span class="text-muted-foreground text-[11px]">{{ row.friendsCount }}</span>
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </section>
</template>
