<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { toast } from 'vue-sonner'
import { useBadgeSelect } from '@/components/media/badge/composables/use-badge-select'
import { RecordGrade } from '@/lib/api'
import { GRADE_BUTTON_ORDER, GRADE_VOCABULARY } from '@/lib/record-vocabulary'
import { useLoginDialog } from '@/stores/use-login-dialog'
import { useRating } from '@/stores/use-rating'
import { useUser } from '@/stores/use-user'
import type { MediaCardItem } from '@/components/media/media-card.types'

const props = defineProps<{ item: MediaCardItem }>()

const { isLoggedIn, isRealAdmin } = storeToRefs(useUser())
const loginDialog = useLoginDialog()
const { gradeTags } = useBadgeSelect()
const rating = useRating()

const ratingState = computed(() => rating.resolveRatingState(props.item))
const friendsCounts = computed(() => ratingState.value.friendsCounts)
const friendsTotalCount = computed(() => ratingState.value.friendsTotal)
const friendsCaption = computed(() =>
  friendsTotalCount.value > 0 ? `Друзья · ${friendsTotalCount.value}` : 'Оценок пока нет',
)
const friendsTop = computed(() => ratingState.value.friendsTop)
const myGrade = computed(() => ratingState.value.myGrade)
const profileVote = computed(() =>
  props.item.userGrade && props.item.userLogin
    ? { emoji: gradeTags[props.item.userGrade].name, login: props.item.userLogin }
    : null,
)

function handleFriendsRate(grade: RecordGrade) {
  if (isRealAdmin.value) {
    toast('Твоя оценка меняется в Студии', {
      description: 'Кнопки друзей — для пользователей',
    })
    return
  }
  if (!isLoggedIn.value) {
    loginDialog.open()
    return
  }
  rating.toggleRating(props.item, grade)
}

const gradeButtons = GRADE_BUTTON_ORDER.map((grade) => {
  const entry = GRADE_VOCABULARY[grade]

  return {
    grade,
    emoji: entry.name,
    bg: entry.badgeClass.replace(' border', ''),
    border: entry.borderClass ?? '',
  }
})
</script>

<template>
  <div class="flex flex-col gap-1">
    <span v-if="profileVote" class="text-xs text-muted-foreground"
      >{{ profileVote.emoji }} от {{ profileVote.login }}</span
    >
    <span class="text-[11px] uppercase tracking-wide text-muted-foreground">{{
      friendsCaption
    }}</span>
    <div class="flex items-center gap-1 sm:gap-1.5">
      <button
        v-for="btn in gradeButtons"
        :key="btn.grade"
        :title="gradeTags[btn.grade].label"
        class="flex h-8 flex-1 cursor-pointer items-center justify-center gap-0.5 rounded-md border-2 px-1 text-sm transition-all sm:h-9 sm:gap-1 sm:text-base"
        :class="[
          friendsTop === btn.grade
            ? `${btn.bg} ${btn.border}`
            : `bg-transparent ${btn.border} opacity-60 hover:opacity-100`,
          myGrade === btn.grade ? 'ring-2 ring-white/80 opacity-100' : '',
        ]"
        @click="handleFriendsRate(btn.grade)"
      >
        {{ btn.emoji
        }}<span v-if="friendsCounts[btn.grade] > 0" class="text-xs tabular-nums">{{
          friendsCounts[btn.grade]
        }}</span>
      </button>
    </div>
  </div>
</template>
