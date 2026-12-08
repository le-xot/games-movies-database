<script setup lang="ts">
import { Poe2EventType } from '@gmdb/contract'
import { ArrowUpCircle, History, MapPin, Skull } from '@lucide/vue'
import { formatEventTime } from '@/pages/poe2/utils/format-poe2'
import type { Poe2OverviewDTO } from '@/lib/api'

defineProps<{
  events: Poe2OverviewDTO['recentEvents']
}>()

function eventTitle(event: Poe2OverviewDTO['recentEvents'][number]): string {
  if (event.type === Poe2EventType.LEVEL_UP) {
    return `Взял ${event.level ?? '?'} уровень`
  }
  if (event.type === Poe2EventType.DEATH) {
    return event.zoneName ? `Погиб в «${event.zoneName}»` : 'Погиб'
  }
  return event.zoneName || 'Новая локация'
}

function eventSubtitle(event: Poe2OverviewDTO['recentEvents'][number]): string {
  const parts: string[] = []
  if (event.type === Poe2EventType.ZONE_ENTER) {
    if (event.act) parts.push(`Акт ${event.act}`)
    if (event.areaLevel) parts.push(`ур. зоны ${event.areaLevel}`)
  } else if (event.type === Poe2EventType.LEVEL_UP) {
    if (event.zoneName) parts.push(event.zoneName)
  } else if (event.type === Poe2EventType.DEATH) {
    if (event.level) parts.push(`ур. ${event.level}`)
    if (event.areaLevel) parts.push(`зона ${event.areaLevel}`)
  }
  return parts.join(' · ')
}
</script>

<template>
  <section class="flex flex-col gap-3 rounded-xl border border-border bg-white/[0.02] p-4 sm:p-5">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <History class="size-4 text-orange-400" />
        <h2 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Хроника событий
        </h2>
      </div>
      <span class="text-xs text-muted-foreground">Последние {{ events.length }}</span>
    </div>

    <ul v-if="events.length > 0" class="flex max-h-96 flex-col gap-1.5 overflow-y-auto pr-1">
      <li
        v-for="event in events"
        :key="event.id"
        class="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-black/35 px-3 py-2 text-xs"
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <Skull
            v-if="event.type === Poe2EventType.DEATH"
            class="size-3.5 shrink-0 text-rose-400"
          />
          <ArrowUpCircle
            v-else-if="event.type === Poe2EventType.LEVEL_UP"
            class="size-3.5 shrink-0 text-orange-400"
          />
          <MapPin v-else class="size-3.5 shrink-0 text-sky-400" />

          <div class="flex min-w-0 flex-col">
            <span class="truncate font-medium text-foreground">
              {{ eventTitle(event) }}
            </span>
            <span
              v-if="eventSubtitle(event)"
              class="truncate text-[0.6875rem] text-muted-foreground"
            >
              {{ eventSubtitle(event) }}
            </span>
          </div>
        </div>

        <span class="shrink-0 font-mono text-[0.6875rem] text-muted-foreground">
          {{ formatEventTime(event.occurredAt) }}
        </span>
      </li>
    </ul>

    <div
      v-else
      class="flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border/70 px-4 py-8 text-center text-xs text-muted-foreground"
    >
      <p class="font-medium text-foreground">Хроника пока пуста</p>
      <p>Локации, апы и смерти начнут прилетать в реальном времени после запуска вотчера.</p>
    </div>
  </section>
</template>
