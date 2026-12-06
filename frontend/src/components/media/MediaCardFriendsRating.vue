<script setup lang="ts">
import { User, Users } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { toast } from 'vue-sonner'
import MediaGradePill from '@/components/media/MediaGradePill.vue'
import { RecordGrade } from '@/lib/api'
import { GRADE_BUTTON_ORDER, GRADE_VOCABULARY } from '@/lib/record-vocabulary'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useRating } from '@/stores/use-rating'
import { useUser } from '@/stores/use-user'
import { pluralRu } from '@/utils/plural-ru'
import type { MediaCardItem } from '@/components/media/media-card.types'

const VOTE_FORMS = ['голос', 'голоса', 'голосов'] as const

const props = defineProps<{ item: MediaCardItem }>()

const { isLoggedIn, isRealAdmin } = storeToRefs(useUser())
const loginDialog = useLoginDialog()
const rating = useRating()

const ratingState = computed(() => rating.resolveRatingState(props.item))
const friendsCounts = computed(() => ratingState.value.friendsCounts)
const friendsTotalCount = computed(() => ratingState.value.friendsTotal)
const friendsTop = computed(() => ratingState.value.friendsTop)
const myGrade = computed(() => ratingState.value.myGrade)

const profileVote = computed(() =>
  props.item.userGrade && props.item.userLogin
    ? { grade: props.item.userGrade, login: props.item.userLogin }
    : null,
)

const gradeButtons = GRADE_BUTTON_ORDER.map((grade) => {
  const entry = GRADE_VOCABULARY[grade]
  return {
    grade,
    emoji: entry.name,
    label: entry.label,
    tone: entry.tone,
  }
})

const distributionSegments = computed(() => {
  const total = friendsTotalCount.value
  if (total <= 0) return []
  return gradeButtons
    .filter((btn) => friendsCounts.value[btn.grade] > 0)
    .map((btn) => ({
      grade: btn.grade,
      tone: btn.tone,
      share: (friendsCounts.value[btn.grade] / total) * 100,
    }))
})

function handleFriendsRate(grade: RecordGrade) {
  if (isRealAdmin.value) {
    toast('Твоя оценка меняется в Студии', {
      description: 'Кнопки зрителей — для пользователей',
    })
    return
  }
  if (!isLoggedIn.value) {
    loginDialog.open()
    return
  }
  rating.toggleRating(props.item, grade)
}

function buttonStyle(grade: RecordGrade, tone: string) {
  const isMine = myGrade.value === grade
  const count = friendsCounts.value[grade]

  if (isMine) {
    return {
      backgroundColor: `color-mix(in srgb, ${tone} 52%, #141416)`,
      borderColor: 'rgba(255, 255, 255, 0.72)',
    }
  }
  if (count > 0) {
    return {
      backgroundColor: `color-mix(in srgb, ${tone} 24%, transparent)`,
      borderColor: `color-mix(in srgb, ${tone} 48%, transparent)`,
    }
  }
  return undefined
}

function buttonAriaLabel(grade: RecordGrade, label: string): string {
  const count = friendsCounts.value[grade]
  const countPart = count > 0 ? `, ${count} ${pluralRu(count, VOTE_FORMS)}` : ''
  if (myGrade.value === grade) {
    return `Снять свою оценку «${label}»${countPart}`
  }
  return `Оценить «${label}»${countPart}`
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div v-if="profileVote" class="flex min-h-6 items-center justify-between gap-1.5">
      <span class="flex min-w-0 items-center gap-1.5 text-xs text-zinc-300">
        <User class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="truncate font-medium">{{ profileVote.login }}</span>
      </span>
      <MediaGradePill :grade="profileVote.grade" />
    </div>

    <div class="flex min-h-6 items-center justify-between gap-1.5">
      <span class="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        <Users class="size-3.5 shrink-0" aria-hidden="true" />
        <span>Зрители</span>
        <span v-if="friendsTotalCount > 0" class="text-[0.6875rem] tabular-nums text-zinc-400">
          ·{{ friendsTotalCount }}
        </span>
      </span>

      <MediaGradePill v-if="friendsTop" :grade="friendsTop" />
      <span v-else class="text-xs text-zinc-400">Нет оценок</span>
    </div>

    <div
      class="flex h-1 w-full gap-px overflow-hidden rounded-full bg-white/[0.05]"
      aria-hidden="true"
    >
      <span
        v-for="segment in distributionSegments"
        :key="segment.grade"
        class="h-full rounded-full transition-[width] duration-200"
        :style="{ width: `${segment.share}%`, backgroundColor: segment.tone }"
      />
    </div>

    <div
      class="grid grid-cols-4 gap-1 rounded-lg border border-white/[0.07] bg-black/30 p-0.5"
      role="group"
      aria-label="Оценка зрителей"
    >
      <button
        v-for="btn in gradeButtons"
        :key="btn.grade"
        type="button"
        :title="
          myGrade === btn.grade
            ? `Твоя оценка: ${btn.label} (нажми, чтобы снять)`
            : `Поставить «${btn.label}»`
        "
        :aria-label="buttonAriaLabel(btn.grade, btn.label)"
        :aria-pressed="myGrade === btn.grade"
        class="group/vote flex h-7 cursor-pointer items-center justify-center gap-1 rounded-md border border-transparent px-1 text-xs font-medium tabular-nums transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-7"
        :class="
          myGrade === btn.grade
            ? 'text-white'
            : friendsCounts[btn.grade] > 0
              ? 'text-zinc-100 hover:brightness-115'
              : 'text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100'
        "
        :style="buttonStyle(btn.grade, btn.tone)"
        @click="handleFriendsRate(btn.grade)"
      >
        <span
          class="text-sm leading-none transition-opacity"
          :class="
            myGrade === btn.grade || friendsCounts[btn.grade] > 0
              ? 'opacity-100'
              : 'opacity-65 group-hover/vote:opacity-100'
          "
          aria-hidden="true"
        >
          {{ btn.emoji }}
        </span>
        <span v-if="friendsCounts[btn.grade] > 0" class="text-[0.6875rem] leading-none">
          {{ friendsCounts[btn.grade] }}
        </span>
      </button>
    </div>
  </div>
</template>
