<script setup lang="ts">
import { ExternalLink, Pencil } from '@lucide/vue'
import BadgePopover from '@/components/media/badge/BadgePopover.vue'
import MediaCardFriendsRating from '@/components/media/MediaCardFriendsRating.vue'
import MediaPoster from '@/components/media/MediaPoster.vue'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { RecordStatus } from '@/lib/api'
import { useRecordEditor } from '@/stores/use-record-editor'
import { useUser } from '@/stores/use-user'
import { generateWatchLink } from '@/utils/generate-watch-link'
import type { MediaCardItem } from '@/components/media/media-card.types'

defineProps<{
  item: MediaCardItem
  hasEpisodeColumn: boolean
}>()

const user = useUser()
const recordEditor = useRecordEditor()

const spanTwoStatuses: RecordStatus[] = [
  RecordStatus.NOTINTERESTED,
  RecordStatus.QUEUE,
  RecordStatus.PROGRESS,
]

function shouldHideGrade(status?: RecordStatus | null): boolean {
  return status !== undefined && status !== null && spanTwoStatuses.includes(status)
}

const posterStatuses: RecordStatus[] = [
  RecordStatus.DONE,
  RecordStatus.UNFINISHED,
  RecordStatus.DROP,
]

function isPosterStatus(status?: RecordStatus | null): boolean {
  return status !== undefined && status !== null && posterStatuses.includes(status)
}

const overlayButtonClass =
  'bg-black/40 backdrop-blur-sm border-white/40 text-white hover:text-white hover:bg-black/60'

function getInitials(title: string): string {
  return title.slice(0, 2).toUpperCase()
}
</script>

<template>
  <Card data-testid="record-card" class="group h-full overflow-hidden">
    <div class="flex h-full flex-row sm:flex-col">
      <MediaPoster
        :url="item.posterUrl"
        :label="getInitials(item.title)"
        class="aspect-[2/3] w-[108px] shrink-0 sm:w-full"
      >
        <Button
          v-if="user.isRealAdmin"
          type="button"
          variant="outline"
          size="icon"
          data-testid="record-action-edit"
          title="Редактировать запись"
          class="absolute right-1.5 top-1.5 z-10 size-7 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 sm:size-8"
          :class="overlayButtonClass"
          @click.stop="recordEditor.open(item)"
        >
          <Pencil class="size-3.5 sm:size-4" />
        </Button>
        <a
          :href="item.link"
          target="_blank"
          class="absolute bottom-1.5 left-1.5 z-10 flex items-center justify-center"
        >
          <Button
            variant="outline"
            size="icon"
            class="size-7 sm:size-8"
            :class="overlayButtonClass"
          >
            <ExternalLink class="size-3.5 sm:size-4" />
          </Button>
        </a>
        <div v-if="isPosterStatus(item.status)" class="absolute bottom-1.5 right-1.5 z-10">
          <BadgePopover :value="item.status ?? undefined" kind="status" compact />
        </div>
      </MediaPoster>

      <div class="flex min-w-0 flex-1 flex-col gap-2 p-2.5 sm:p-3">
        <CardHeader class="p-0">
          <TooltipProvider :delay-duration="300">
            <Tooltip>
              <TooltipTrigger as-child>
                <CardTitle
                  class="line-clamp-2 overflow-hidden text-base leading-snug sm:line-clamp-3 sm:text-lg sm:leading-tight"
                >
                  <a
                    :href="generateWatchLink(item.link) || item.link"
                    target="_blank"
                    class="hover:underline"
                  >
                    {{ item.title }}
                  </a>
                </CardTitle>
              </TooltipTrigger>
              <TooltipContent side="top" class="max-w-[300px]">
                <p>{{ item.title }}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </CardHeader>

        <div v-if="hasEpisodeColumn && item.episode" class="text-sm">
          <span class="text-white">Серии: </span>
          <span
            v-for="(char, i) in item.episode"
            :key="i"
            :class="/^[SE]$/.test(char) ? 'text-gray-400' : 'text-white'"
            >{{ char }}</span
          >
        </div>

        <div class="mt-auto flex flex-col gap-2">
          <BadgePopover
            v-if="!isPosterStatus(item.status)"
            :value="item.status ?? undefined"
            kind="status"
          />

          <BadgePopover
            v-if="!shouldHideGrade(item.status)"
            :value="item.grade ?? undefined"
            kind="grade"
          />

          <MediaCardFriendsRating :item="item" />
        </div>
      </div>
    </div>
  </Card>
</template>
