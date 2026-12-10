<script setup lang="ts">
import { resolvePoe2ZoneLabel } from '@gmdb/contract'
import { computed } from 'vue'
import { formatElapsed } from '@/pages/poe2/utils/format-poe2'
import type { Poe2OverviewDTO } from '@/lib/api'

const props = defineProps<{
  actSplits: Poe2OverviewDTO['actSplits']
  endgameSplit: Poe2OverviewDTO['endgameSplit']
}>()

interface StageItem {
  key: string
  label: string
  reached: boolean
  isCurrent: boolean
  elapsed: string | null
  level: number | null
  zoneName: string | null
}

const stages = computed<StageItem[]>(() => {
  const byAct = new Map(props.actSplits.map((split) => [split.act, split]))
  const items: StageItem[] = []

  for (let act = 1; act <= 6; act += 1) {
    const split = byAct.get(act)
    items.push({
      key: `act-${act}`,
      label: `Акт ${act}`,
      reached: Boolean(split),
      isCurrent: false,
      elapsed: split
        ? act === 1 && split.elapsedSeconds === 0
          ? 'старт'
          : formatElapsed(split.elapsedSeconds)
        : null,
      level: split?.level ?? null,
      zoneName: split ? resolvePoe2ZoneLabel(split.zoneId, split.zoneName) || null : null,
    })
  }

  items.push({
    key: 'endgame',
    label: 'Эндгейм',
    reached: Boolean(props.endgameSplit),
    isCurrent: false,
    elapsed: props.endgameSplit ? formatElapsed(props.endgameSplit.elapsedSeconds) : null,
    level: props.endgameSplit?.level ?? null,
    zoneName: props.endgameSplit
      ? resolvePoe2ZoneLabel(props.endgameSplit.zoneId, props.endgameSplit.zoneName) || null
      : null,
  })

  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i]?.reached) {
      items[i]!.isCurrent = true
      break
    }
  }

  return items
})

const reachedCount = computed(() => stages.value.filter((stage) => stage.reached).length)
</script>

<template>
  <section class="flex flex-col gap-3.5 border-b border-border pb-6">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 class="text-[15px] font-semibold tracking-tight text-foreground">Акты</h2>
      <span class="font-mono text-xs text-muted-foreground tabular-nums">
        {{ reachedCount }} / {{ stages.length }}
      </span>
    </div>

    <div
      class="grid grid-cols-7 gap-1"
      role="img"
      :aria-label="`Пройдено этапов: ${reachedCount} из ${stages.length}`"
    >
      <div
        v-for="stage in stages"
        :key="`bar-${stage.key}`"
        class="h-1.5 rounded-[2px] transition-colors"
        :class="
          stage.isCurrent ? 'bg-orange-400' : stage.reached ? 'bg-orange-500/55' : 'bg-secondary/70'
        "
        :title="
          stage.reached
            ? `${stage.label}: ${stage.elapsed}${stage.zoneName ? ` · ${stage.zoneName}` : ''}`
            : stage.label
        "
      />
    </div>

    <ol class="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 lg:grid-cols-7">
      <li v-for="stage in stages" :key="stage.key" class="flex min-w-0 flex-col gap-0.5">
        <div class="flex items-baseline justify-between gap-2 lg:flex-col lg:gap-0.5">
          <span
            class="text-xs font-medium"
            :class="
              stage.isCurrent
                ? 'text-orange-400'
                : stage.reached
                  ? 'text-foreground'
                  : 'text-muted-foreground'
            "
          >
            {{ stage.label }}
          </span>
          <span
            class="font-mono text-xs tabular-nums"
            :class="stage.reached ? 'font-semibold text-foreground' : 'text-muted-foreground'"
            :title="stage.reached ? 'Активное игровое время от начала забега' : undefined"
          >
            {{ stage.elapsed ?? '—' }}
          </span>
        </div>

        <span
          v-if="stage.reached && (stage.level || stage.zoneName)"
          class="truncate text-xs text-muted-foreground"
          :title="stage.zoneName ?? undefined"
        >
          <template v-if="stage.level">ур. {{ stage.level }}</template>
          <template v-if="stage.level && stage.zoneName"> · </template>
          <template v-if="stage.zoneName">{{ stage.zoneName }}</template>
        </span>
      </li>
    </ol>
  </section>
</template>
