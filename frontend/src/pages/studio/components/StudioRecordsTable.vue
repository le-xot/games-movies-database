<script setup lang="ts">
import { ExternalLink, Pencil, Trash2 } from '@lucide/vue'
import BadgePopover from '@/components/media/badge/BadgePopover.vue'
import MediaPoster from '@/components/media/MediaPoster.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { GENRE_REGISTRY } from '@/lib/genre-registry'
import { toSafeHttpUrl } from '@/utils/generate-watch-link'
import type { RecordEntity, RecordGenre, RecordGrade, RecordStatus } from '@/lib/api'

defineProps<{
  records: RecordEntity[]
  isFetching: boolean
}>()

const emit = defineEmits<{
  edit: [item: RecordEntity]
  delete: [item: RecordEntity]
  'update-status': [item: RecordEntity, status: RecordStatus | undefined]
  'update-grade': [item: RecordEntity, grade: RecordGrade | undefined]
}>()

function genreLabel(genre: RecordGenre | null): string {
  return genre ? GENRE_REGISTRY[genre].label : 'Без жанра'
}

function hasEpisodeColumn(genre: RecordGenre | null): boolean {
  return genre ? GENRE_REGISTRY[genre].hasEpisodeColumn : false
}
</script>

<template>
  <Card
    class="overflow-hidden border-white/[0.08] bg-white/[0.025] shadow-none transition-opacity"
    :class="isFetching ? 'opacity-65' : 'opacity-100'"
  >
    <div
      class="text-muted-foreground hidden grid-cols-[minmax(0,1fr)_136px_112px_84px] items-center gap-3 border-b border-white/[0.07] bg-white/[0.02] px-3 py-2 text-[0.6875rem] font-medium tracking-wider uppercase md:grid"
    >
      <span>Запись</span>
      <span>Статус</span>
      <span>Оценка</span>
      <span class="text-right">Действия</span>
    </div>

    <div class="divide-y divide-white/[0.07]">
      <div
        v-for="item in records"
        :key="item.id"
        data-testid="studio-record-row"
        class="flex flex-col gap-2.5 px-3 py-2.5 transition-colors hover:bg-white/[0.04] md:grid md:grid-cols-[minmax(0,1fr)_136px_112px_84px] md:items-center md:gap-3"
      >
        <div class="flex min-w-0 items-center gap-3">
          <button
            type="button"
            class="focus-visible:ring-ring shrink-0 cursor-pointer rounded focus-visible:ring-2 focus-visible:outline-none"
            title="Открыть редактор записи"
            :aria-label="`Редактировать «${item.title}»`"
            @click="emit('edit', item)"
          >
            <MediaPoster
              :url="item.posterUrl"
              :label="item.title.slice(0, 2).toUpperCase()"
              class="h-11 w-8 rounded"
            />
          </button>

          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <div class="flex items-center gap-1.5">
              <a
                :href="toSafeHttpUrl(item.link) ?? undefined"
                target="_blank"
                rel="noopener noreferrer"
                class="truncate text-sm font-medium hover:underline"
                :title="item.title"
              >
                {{ item.title }}
              </a>
              <ExternalLink class="text-muted-foreground/70 size-3 shrink-0" aria-hidden="true" />
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" class="h-5 px-1.5 text-[0.6875rem] font-normal">
                {{ genreLabel(item.genre) }}
              </Badge>
              <Badge
                v-if="hasEpisodeColumn(item.genre) && item.episode"
                variant="secondary"
                class="h-5 px-1.5 font-mono text-[0.6875rem] font-normal tabular-nums"
              >
                {{ item.episode }}
              </Badge>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2 md:contents">
          <div>
            <BadgePopover
              :value="item.status ?? undefined"
              kind="status"
              editable
              @update="emit('update-status', item, $event)"
            />
          </div>

          <div>
            <BadgePopover
              :value="item.grade ?? undefined"
              kind="grade"
              editable
              @update="emit('update-grade', item, $event)"
            />
          </div>

          <div class="ml-auto flex items-center justify-end gap-1 md:ml-0">
            <Button
              variant="ghost"
              size="icon"
              class="text-muted-foreground hover:text-foreground size-8"
              title="Редактировать запись"
              :aria-label="`Редактировать «${item.title}»`"
              data-testid="record-action-edit"
              @click="emit('edit', item)"
            >
              <Pencil class="size-4" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              class="text-muted-foreground size-8 hover:bg-red-500/10 hover:text-red-400"
              title="Удалить запись"
              :aria-label="`Удалить «${item.title}»`"
              data-testid="record-action-delete"
              @click="emit('delete', item)"
            >
              <Trash2 class="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  </Card>
</template>
