<script setup lang="ts">
import { resolvePoe2ZoneLabel } from '@gmdb/contract'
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
  <section class="flex min-w-0 flex-col gap-3">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 class="text-[15px] font-semibold tracking-tight text-foreground">Смерти</h2>
      <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        <span v-if="deadliestZone && deadliestZone.count > 1">
          чаще всего:
          <strong class="font-medium text-foreground">
            {{ resolvePoe2ZoneLabel(deadliestZone.zoneId, deadliestZone.zoneName) }}
          </strong>
          <span class="ml-1 font-mono text-rose-400 tabular-nums">×{{ deadliestZone.count }}</span>
        </span>
        <span class="font-mono tabular-nums">
          {{ deathCount }} {{ pluralRu(deathCount, DEATH_FORMS)
          }}<template v-if="deathCount > deaths.length"> (последние {{ deaths.length }})</template>
        </span>
      </div>
    </div>

    <div v-if="deaths.length > 0" class="max-h-96 overflow-y-auto">
      <table class="w-full border-collapse text-xs">
        <thead class="sticky top-0 bg-background">
          <tr class="border-b border-border text-xs text-muted-foreground">
            <th scope="col" class="w-8 pb-2 text-left font-medium">#</th>
            <th scope="col" class="pb-2 text-left font-medium">Локация</th>
            <th scope="col" class="w-16 pb-2 text-right font-medium">Уровень</th>
            <th scope="col" class="w-28 pb-2 pl-3 text-right font-medium">Время</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border/50">
          <tr v-for="(death, index) in deaths" :key="death.id">
            <td class="py-2 pr-2 font-mono text-muted-foreground tabular-nums">
              {{ deathCount - index }}
            </td>
            <td class="py-2 pr-3">
              <div class="flex min-w-0 items-baseline gap-1.5">
                <span class="truncate font-medium text-foreground">
                  {{ resolvePoe2ZoneLabel(death.zoneId, death.zoneName) || 'Неизвестная локация' }}
                </span>
                <span
                  v-if="death.areaLevel"
                  class="shrink-0 font-mono text-muted-foreground tabular-nums"
                >
                  ур. {{ death.areaLevel }}
                </span>
              </div>
            </td>
            <td
              class="py-2 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums"
            >
              {{ death.level ?? '—' }}
            </td>
            <td
              class="py-2 pl-3 text-right font-mono whitespace-nowrap text-muted-foreground tabular-nums"
            >
              {{ formatEventTime(death.occurredAt) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p v-else class="text-sm text-muted-foreground">Смертей пока нет.</p>
  </section>
</template>
