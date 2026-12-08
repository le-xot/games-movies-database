<script setup lang="ts">
import { ShieldCheck, Skull } from '@lucide/vue'
import { formatEventTime } from '@/pages/poe2/utils/format-poe2'
import { pluralRu } from '@/utils/plural-ru'
import type { Poe2OverviewDTO } from '@/lib/api'

defineProps<{
  deaths: Poe2OverviewDTO['deaths']
  deathCount: number
  deadliestZone: Poe2OverviewDTO['stats']['deadliestZone']
}>()

const DEATH_FORMS = ['смерть', 'смерти', 'смертей'] as const
</script>

<template>
  <section class="flex flex-col gap-3 rounded-xl border border-border bg-white/[0.02] p-4 sm:p-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <Skull class="size-4 text-rose-400" />
        <h2 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Кладбище
        </h2>
      </div>
      <span class="font-mono text-xs text-muted-foreground">
        {{ deathCount }} {{ pluralRu(deathCount, DEATH_FORMS) }}
      </span>
    </div>

    <div
      v-if="deadliestZone && deadliestZone.count > 1"
      class="flex items-center justify-between gap-2 rounded-lg border border-rose-500/25 bg-rose-500/[0.08] px-3 py-2 text-xs"
    >
      <span class="text-rose-200/90">
        Главная мясорубка: <strong class="font-semibold">{{ deadliestZone.zoneName }}</strong>
      </span>
      <span class="shrink-0 font-mono text-rose-300">×{{ deadliestZone.count }}</span>
    </div>

    <ul v-if="deaths.length > 0" class="flex max-h-96 flex-col gap-1.5 overflow-y-auto pr-1">
      <li
        v-for="(death, index) in deaths"
        :key="death.id"
        class="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-black/35 px-3 py-2 text-xs"
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="w-7 shrink-0 font-mono text-[0.6875rem] text-muted-foreground/70">
            #{{ deathCount - index }}
          </span>
          <div class="flex min-w-0 flex-col">
            <span class="truncate font-medium text-foreground">
              {{ death.zoneName || 'Неизвестная локация' }}
            </span>
            <span class="text-[0.6875rem] text-muted-foreground">
              <template v-if="death.level">Ур. {{ death.level }}</template>
              <template v-if="death.level && death.areaLevel"> · </template>
              <template v-if="death.areaLevel">зона {{ death.areaLevel }}</template>
            </span>
          </div>
        </div>
        <span class="shrink-0 font-mono text-[0.6875rem] text-muted-foreground">
          {{ formatEventTime(death.occurredAt) }}
        </span>
      </li>
    </ul>

    <div
      v-else
      class="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/70 px-4 py-8 text-center"
    >
      <ShieldCheck class="size-6 text-emerald-400/80" />
      <p class="text-sm font-medium text-foreground">Пока без смертей</p>
      <p class="text-xs text-muted-foreground">Как только откиснет — всё запишется сюда само.</p>
    </div>
  </section>
</template>
