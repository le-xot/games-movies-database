<script setup lang="ts">
import { Check, Flag } from '@lucide/vue'
import { computed } from 'vue'
import { formatElapsed } from '@/pages/poe2/utils/format-poe2'
import type { Poe2OverviewDTO } from '@/lib/api'

const props = defineProps<{
  actSplits: Poe2OverviewDTO['actSplits']
  endgameSplit: Poe2OverviewDTO['endgameSplit']
}>()

interface StageCard {
  key: string
  label: string
  reached: boolean
  elapsed: string | null
  level: number | null
  zoneName: string | null
  isEndgame?: boolean
}

const stages = computed<StageCard[]>(() => {
  const byAct = new Map(props.actSplits.map((split) => [split.act, split]))
  const items: StageCard[] = []

  for (let act = 1; act <= 6; act += 1) {
    const split = byAct.get(act)
    items.push({
      key: `act-${act}`,
      label: `Акт ${act}`,
      reached: Boolean(split),
      elapsed: split ? formatElapsed(split.elapsedSeconds) : null,
      level: split?.level ?? null,
      zoneName: split?.zoneName ?? null,
    })
  }

  items.push({
    key: 'endgame',
    label: 'Эндгейм',
    reached: Boolean(props.endgameSplit),
    elapsed: props.endgameSplit ? formatElapsed(props.endgameSplit.elapsedSeconds) : null,
    level: props.endgameSplit?.level ?? null,
    zoneName: props.endgameSplit?.zoneName ?? null,
    isEndgame: true,
  })

  return items
})
</script>

<template>
  <section class="flex flex-col gap-3">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Сплиты по актам
      </h2>
      <span class="text-xs text-muted-foreground">Автоматически по логу локаций</span>
    </div>

    <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
      <div
        v-for="stage in stages"
        :key="stage.key"
        class="flex flex-col justify-between gap-2 rounded-lg border p-3 transition-colors"
        :class="
          stage.reached
            ? stage.isEndgame
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-orange-500/35 bg-orange-500/[0.07]'
            : 'border-border/60 bg-white/[0.015] opacity-60'
        "
      >
        <div class="flex items-center justify-between gap-1.5">
          <span
            class="text-xs font-semibold"
            :class="
              stage.reached
                ? stage.isEndgame
                  ? 'text-amber-300'
                  : 'text-orange-300'
                : 'text-muted-foreground'
            "
          >
            {{ stage.label }}
          </span>
          <Flag v-if="stage.isEndgame && stage.reached" class="size-3.5 shrink-0 text-amber-400" />
          <Check v-else-if="stage.reached" class="size-3.5 shrink-0 text-orange-400" />
        </div>

        <div v-if="stage.reached" class="flex flex-col gap-0.5">
          <p class="font-mono text-sm font-bold text-foreground">{{ stage.elapsed }}</p>
          <p v-if="stage.level" class="text-[0.6875rem] text-muted-foreground">
            Ур. {{ stage.level }}
          </p>
          <p
            v-if="stage.zoneName"
            class="truncate text-[0.6875rem] text-muted-foreground/80"
            :title="stage.zoneName"
          >
            {{ stage.zoneName }}
          </p>
        </div>
        <p v-else class="text-xs text-muted-foreground/70">Впереди</p>
      </div>
    </div>
  </section>
</template>
