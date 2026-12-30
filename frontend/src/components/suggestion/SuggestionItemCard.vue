<script setup lang="ts">
import { Crown, ExternalLink, Heart, ListOrdered, PencilOff, Trash2 } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import MediaPoster from '@/components/media/MediaPoster.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { isQueuedRecord } from '@/composables/suggestion-groups'
import { useSuggestion } from '@/composables/use-suggestion'
import { RecordEntity, UserRole } from '@/lib/api'
import { useLike } from '@/stores/use-like'
import { useNewRecords } from '@/stores/use-new-records'
import { useUser } from '@/stores/use-user'
import { generateWatchLink, toSafeHttpUrl } from '@/utils/generate-watch-link'

const props = defineProps<{ item: RecordEntity; isAdmin: boolean }>()

const suggestion = useSuggestion()
const like = useLike()
const newRecords = useNewRecords()
const { currentUserId } = storeToRefs(useUser())

const isQueued = computed(() => isQueuedRecord(props.item))
const isNew = computed(() => newRecords.isRecordNew(props.item.id))
const isOwnSuggestion = computed(
  () =>
    !isQueued.value &&
    props.item.suggestionOwnership?.user?.role === UserRole.USER &&
    props.item.suggestionOwnership.user.id === currentUserId.value,
)

const effectiveLikes = computed(() => like.getEffectiveLikes(props.item))
const isLiked = computed(() => like.isLiked(props.item))

const sourceDomain = computed(() => {
  try {
    return new URL(props.item.link).hostname.replace(/^www\./, '')
  } catch {
    return props.item.link
  }
})

function triggerAnimation(itemId: number, direction: 'like' | 'unlike') {
  const btn = document.querySelector(`[data-like-btn="${itemId}"]`) as HTMLElement | null
  if (!btn) return
  btn.animate(
    direction === 'like'
      ? [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }]
      : [{ transform: 'scale(1)' }, { transform: 'scale(0.88)' }, { transform: 'scale(1)' }],
    { duration: 240, easing: 'ease-out' },
  )
}

function handleLikeClick(item: RecordEntity) {
  const nextLiked = like.toggleLike(item)
  if (nextLiked === null) return
  triggerAnimation(item.id, nextLiked ? 'like' : 'unlike')
}

function adminActions(item: RecordEntity) {
  return [
    ...(!isQueuedRecord(item)
      ? [
          {
            key: 'approve',
            label: 'В каталог',
            variant: 'secondary' as const,
            icon: ListOrdered,
            action: () => suggestion.handleApproveSuggestion(item.id),
          },
        ]
      : []),
    {
      key: 'patch',
      label: 'Не интересно',
      variant: 'outline' as const,
      icon: PencilOff,
      action: () => suggestion.handlePatchSuggestion(item.id),
    },
    {
      key: 'delete',
      label: 'Удалить',
      variant: 'ghost' as const,
      icon: Trash2,
      destructive: true,
      action: () => suggestion.handleDeleteSuggestion(item.id),
    },
  ]
}
</script>

<template>
  <Card
    class="group overflow-hidden border-white/[0.08] bg-white/[0.025] shadow-none transition-colors hover:border-white/[0.16] hover:bg-white/[0.04]"
    :class="{
      'border-amber-500/45 bg-amber-500/[0.03] hover:border-amber-500/60 hover:bg-amber-500/[0.05]':
        isQueued,
      'border-primary/60 hover:border-primary/75': isNew && !isQueued,
    }"
    @mouseenter="newRecords.markRecordAsViewed(item.id)"
  >
    <div class="flex h-full">
      <MediaPoster
        :url="item.posterUrl"
        :label="item.title.slice(0, 2).toUpperCase()"
        class="aspect-[2/3] w-24 shrink-0 sm:w-28"
      />

      <div class="flex min-w-0 flex-1 flex-col justify-between gap-2 p-3 sm:p-3.5">
        <div class="flex flex-col gap-1">
          <div class="flex items-start justify-between gap-2">
            <a
              :href="generateWatchLink(item.link) || toSafeHttpUrl(item.link) || undefined"
              target="_blank"
              rel="noopener noreferrer"
              class="text-foreground line-clamp-2 text-base leading-snug font-semibold hover:underline sm:text-lg"
            >
              {{ item.title }}
            </a>

            <transition name="fade">
              <Badge
                v-if="isNew"
                class="shrink-0 px-1.5 py-0.5 text-[0.6875rem] font-semibold tracking-wide uppercase"
              >
                Новое
              </Badge>
            </transition>
          </div>

          <a
            :href="toSafeHttpUrl(item.link) || undefined"
            target="_blank"
            rel="noopener noreferrer"
            class="text-muted-foreground hover:text-foreground inline-flex w-fit max-w-full items-center gap-1 text-xs transition-colors"
          >
            <ExternalLink class="size-3 shrink-0" />
            <span class="truncate">{{ sourceDomain }}</span>
          </a>
        </div>

        <div class="flex flex-col gap-2 pt-1">
          <div class="flex items-center justify-between gap-2">
            <div v-if="item.suggestionOwnership?.user" class="flex min-w-0 items-center gap-2">
              <UserAvatar
                :profile-image-url="item.suggestionOwnership.user.profileImageUrl"
                :login="item.suggestionOwnership.user.login"
                :frame-id="item.suggestionOwnership.user.avatarFrameId"
                size="size-6"
              />
              <span class="text-muted-foreground truncate text-xs font-medium sm:text-sm">
                {{ item.suggestionOwnership.user.login }}
              </span>
            </div>
            <div v-else />

            <div class="flex shrink-0 items-center gap-1.5">
              <Button
                v-if="isOwnSuggestion"
                variant="ghost"
                size="icon"
                class="text-muted-foreground size-8 hover:bg-red-500/10 hover:text-red-400"
                title="Удалить свой совет"
                aria-label="Удалить свой совет"
                @click="suggestion.handleDeleteOwnSuggestion(item.id)"
              >
                <Trash2 class="size-4" aria-hidden="true" />
              </Button>

              <span
                v-if="isQueued"
                class="inline-flex h-7 items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 text-xs font-medium text-amber-400"
              >
                <Crown class="size-3.5 shrink-0" />
                <span class="hidden sm:inline">В очереди</span>
              </span>

              <Tooltip v-else>
                <TooltipTrigger as-child>
                  <button
                    type="button"
                    :data-like-btn="item.id"
                    :aria-pressed="isLiked"
                    :aria-label="
                      isLiked
                        ? `Убрать лайк с «${item.title}» (${effectiveLikes.length})`
                        : `Поставить лайк «${item.title}» (${effectiveLikes.length})`
                    "
                    class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors"
                    :class="
                      isLiked
                        ? 'border-red-500/50 bg-red-500/15 text-red-300 hover:bg-red-500/20'
                        : 'border-border bg-secondary/50 text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                    "
                    @click="handleLikeClick(item)"
                  >
                    <Heart
                      class="size-3.5 shrink-0"
                      :class="isLiked ? 'fill-red-500 text-red-500' : ''"
                      aria-hidden="true"
                    />
                    <span class="tabular-nums">{{ effectiveLikes.length }}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent
                  v-if="effectiveLikes.length"
                  side="top"
                  class="flex flex-col gap-1.5 p-2"
                >
                  <div
                    v-for="likeItem in effectiveLikes"
                    :key="likeItem.id"
                    class="flex items-center gap-2"
                  >
                    <UserAvatar
                      v-if="likeItem.user"
                      :profile-image-url="likeItem.user.profileImageUrl"
                      :login="likeItem.user.login"
                      :frame-id="likeItem.user.avatarFrameId"
                      size="size-5"
                    />
                    <span class="text-sm">{{ likeItem.user?.login }}</span>
                  </div>
                </TooltipContent>
              </Tooltip>
            </div>
          </div>

          <div
            v-if="isAdmin"
            class="flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] pt-2"
          >
            <Button
              v-for="action in adminActions(item)"
              :key="action.key"
              :variant="action.variant"
              size="sm"
              class="h-7 flex-1 gap-1.5 px-2 text-xs"
              :class="
                action.destructive
                  ? 'text-muted-foreground hover:bg-red-500/10 hover:text-red-400'
                  : ''
              "
              :title="action.label"
              @click="action.action()"
            >
              <component :is="action.icon" class="size-3.5 shrink-0" />
              <span class="truncate">{{ action.label }}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  </Card>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
