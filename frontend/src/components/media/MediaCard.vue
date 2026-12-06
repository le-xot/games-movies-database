<script setup lang="ts">
import { ExternalLink, Pencil } from '@lucide/vue'
import { computed } from 'vue'
import MediaCardFriendsRating from '@/components/media/MediaCardFriendsRating.vue'
import MediaGradePill from '@/components/media/MediaGradePill.vue'
import MediaPoster from '@/components/media/MediaPoster.vue'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { RecordStatus } from '@/lib/api'
import { STATUS_VOCABULARY } from '@/lib/record-vocabulary'
import { useOwner } from '@/stores/use-owner'
import { useRecordEditor } from '@/stores/use-record-editor'
import { useUser } from '@/stores/use-user'
import { generateWatchLink } from '@/utils/generate-watch-link'
import type { MediaCardItem } from '@/components/media/media-card.types'

const props = withDefaults(
  defineProps<{
    item: MediaCardItem
    hasEpisodeColumn: boolean
    layout?: 'vertical' | 'horizontal'
  }>(),
  { layout: 'vertical' },
)

const user = useUser()
const ownerStore = useOwner()
const recordEditor = useRecordEditor()

const authorLogin = computed(() => ownerStore.owner?.login ?? 'Лешот')
const authorProfileImageUrl = computed(() => ownerStore.owner?.profileImageUrl ?? '')
const authorAvatarFrameId = computed(() => ownerStore.owner?.avatarFrameId ?? null)

const spanTwoStatuses: RecordStatus[] = [
  RecordStatus.NOTINTERESTED,
  RecordStatus.QUEUE,
  RecordStatus.PROGRESS,
]

function shouldHideGrade(status?: RecordStatus | null): boolean {
  return status !== undefined && status !== null && spanTwoStatuses.includes(status)
}

const authorGrade = computed(() => {
  if (shouldHideGrade(props.item.status)) return null
  return props.item.grade ?? null
})

const statusMeta = computed(() => {
  if (!props.item.status) return null
  return STATUS_VOCABULARY[props.item.status] ?? null
})

const statusPillStyle = computed(() => {
  if (!statusMeta.value) return undefined
  const { tone } = statusMeta.value
  return {
    backgroundColor: `color-mix(in srgb, ${tone} 78%, rgba(9, 9, 11, 0.92))`,
    borderColor: `color-mix(in srgb, ${tone} 85%, rgba(255, 255, 255, 0.25))`,
  }
})

const overlayButtonClass =
  'bg-black/55 backdrop-blur-sm border-white/25 text-white hover:text-white hover:bg-black/80 hover:border-white/40'

function getInitials(title: string): string {
  return title.slice(0, 2).toUpperCase()
}
</script>

<template>
  <Card
    data-testid="record-card"
    class="group h-full overflow-hidden border-white/[0.08] bg-white/[0.025] shadow-none transition-colors duration-150 hover:border-white/[0.16] hover:bg-white/[0.04]"
  >
    <div class="flex h-full" :class="layout === 'horizontal' ? 'flex-row' : 'flex-col'">
      <MediaPoster
        :url="item.posterUrl"
        :label="getInitials(item.title)"
        class="aspect-[2/3] shrink-0"
        :class="layout === 'horizontal' ? 'w-[116px]' : 'w-full'"
      >
        <div
          aria-hidden="true"
          class="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/30 to-transparent"
        />

        <Button
          v-if="user.isRealAdmin"
          type="button"
          variant="outline"
          size="icon"
          data-testid="record-action-edit"
          title="Редактировать запись"
          aria-label="Редактировать запись"
          class="absolute right-2 top-2 z-10 size-7 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100 sm:size-8"
          :class="overlayButtonClass"
          @click.stop="recordEditor.open(item)"
        >
          <Pencil class="size-3.5 sm:size-4" />
        </Button>

        <a
          v-if="item.link"
          :href="item.link"
          target="_blank"
          rel="noopener noreferrer"
          title="Открыть источник"
          aria-label="Открыть источник"
          class="absolute z-10 flex items-center justify-center"
          :class="layout === 'horizontal' ? 'left-2 top-2' : 'bottom-2 left-2'"
        >
          <Button
            type="button"
            variant="outline"
            size="icon"
            tabindex="-1"
            class="size-7 sm:size-8"
            :class="overlayButtonClass"
          >
            <ExternalLink class="size-3.5 sm:size-4" />
          </Button>
        </a>

        <span
          v-if="statusMeta"
          class="absolute bottom-2 right-2 z-10 inline-flex items-center rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium leading-none text-white/95 backdrop-blur-md select-none"
          :class="layout === 'horizontal' ? 'max-w-[calc(100%-1rem)]' : 'max-w-[calc(100%-3.5rem)]'"
          :style="statusPillStyle"
        >
          <span class="truncate">{{ statusMeta.name }}</span>
        </span>
      </MediaPoster>

      <div class="flex min-w-0 flex-1 flex-col gap-2.5 p-3">
        <div class="flex flex-col gap-1">
          <CardHeader class="p-0">
            <TooltipProvider :delay-duration="300">
              <Tooltip>
                <TooltipTrigger as-child>
                  <CardTitle
                    class="line-clamp-2 overflow-hidden text-[0.9375rem] font-semibold leading-snug tracking-[-0.01em] text-foreground"
                  >
                    <a
                      :href="generateWatchLink(item.link) || item.link"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="transition-colors hover:text-white hover:underline underline-offset-4"
                    >
                      {{ item.title }}
                    </a>
                  </CardTitle>
                </TooltipTrigger>
                <TooltipContent side="top" class="max-w-[18.75rem]">
                  <p>{{ item.title }}</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </CardHeader>

          <div
            v-if="hasEpisodeColumn && item.episode"
            class="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground"
          >
            <span>Серии</span>
            <span class="font-mono tabular-nums">
              <span
                v-for="(char, i) in item.episode"
                :key="i"
                :class="/^[SE]$/.test(char) ? 'text-muted-foreground' : 'text-zinc-200'"
                >{{ char }}</span
              >
            </span>
          </div>
        </div>

        <div class="mt-auto flex flex-col gap-2 border-t border-white/[0.07] pt-2.5">
          <div class="flex min-h-6 items-center justify-between gap-1.5">
            <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <UserAvatar
                :profile-image-url="authorProfileImageUrl"
                :login="authorLogin"
                :frame-id="authorAvatarFrameId"
                size="size-5"
                fallback-class="text-[0.625rem]"
                :class="authorAvatarFrameId ? undefined : 'ring-1 ring-white/20'"
              />
              <span class="truncate">{{ authorLogin }}</span>
            </span>

            <MediaGradePill v-if="authorGrade" :grade="authorGrade" />
            <span v-else class="text-xs text-zinc-400">Без оценки</span>
          </div>

          <MediaCardFriendsRating :item="item" />
        </div>
      </div>
    </div>
  </Card>
</template>
