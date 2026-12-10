<script setup lang="ts">
import { Poe2EventType, resolvePoe2ZoneLabel } from '@gmdb/contract'
import { formatEventTime } from '@/pages/poe2/utils/format-poe2'
import type { Poe2OverviewDTO } from '@/lib/api'

defineProps<{
  events: Poe2OverviewDTO['recentEvents']
}>()

function typeLabel(type: Poe2EventType): string {
  switch (type) {
    case Poe2EventType.DEATH:
      return 'Смерть'
    case Poe2EventType.LEVEL_UP:
      return 'Уровень'
    case Poe2EventType.ZONE_ENTER:
      return 'Локация'
    default: {
      const unreachable: never = type
      return unreachable
    }
  }
}

function eventDescription(event: Poe2OverviewDTO['recentEvents'][number]): string {
  const zoneLabel = resolvePoe2ZoneLabel(event.zoneId, event.zoneName)
  if (event.type === Poe2EventType.LEVEL_UP) {
    const base = `${event.level ?? '?'} уровень`
    return zoneLabel ? `${base} · ${zoneLabel}` : base
  }
  if (event.type === Poe2EventType.DEATH) {
    return zoneLabel || 'Неизвестная локация'
  }
  return zoneLabel || 'Новая локация'
}

function eventMeta(event: Poe2OverviewDTO['recentEvents'][number]): string {
  if (event.type === Poe2EventType.ZONE_ENTER) {
    const parts: string[] = []
    if (event.act) parts.push(`Акт ${event.act}`)
    if (event.areaLevel) parts.push(`ур. ${event.areaLevel}`)
    return parts.join(' · ')
  }
  if (event.type === Poe2EventType.DEATH && event.level) {
    return `ур. ${event.level}`
  }
  return ''
}
</script>

<template>
  <section class="flex min-w-0 flex-col gap-3">
    <div class="flex items-baseline justify-between gap-4">
      <h2 class="text-[15px] font-semibold tracking-tight text-foreground">Последние события</h2>
      <span v-if="events.length > 0" class="font-mono text-xs text-muted-foreground tabular-nums">
        {{ events.length >= 30 ? `последние ${events.length}` : events.length }}
      </span>
    </div>

    <div v-if="events.length > 0" class="max-h-96 overflow-y-auto">
      <ul class="divide-y divide-border/50 text-xs">
        <li
          v-for="event in events"
          :key="event.id"
          class="grid grid-cols-[4.5rem_1fr_auto] items-baseline gap-x-3 py-2"
        >
          <span
            class="font-medium"
            :class="
              event.type === Poe2EventType.DEATH
                ? 'text-rose-400'
                : event.type === Poe2EventType.LEVEL_UP
                  ? 'text-orange-400'
                  : 'text-muted-foreground'
            "
          >
            {{ typeLabel(event.type) }}
          </span>

          <div class="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span class="truncate font-medium text-foreground">
              {{ eventDescription(event) }}
            </span>
            <span v-if="eventMeta(event)" class="shrink-0 text-xs text-muted-foreground">
              {{ eventMeta(event) }}
            </span>
          </div>

          <span class="font-mono whitespace-nowrap text-muted-foreground tabular-nums">
            {{ formatEventTime(event.occurredAt) }}
          </span>
        </li>
      </ul>
    </div>

    <p v-else class="text-sm text-muted-foreground">Событий пока нет.</p>
  </section>
</template>
