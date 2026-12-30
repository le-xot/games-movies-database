<script setup lang="ts">
import { ExternalLink, Image, Loader2, Play, Trash2, X } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import MediaPoster from '@/components/media/MediaPoster.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { useRecordMutations } from '@/composables/use-record-mutations'
import { RecordGrade, RecordStatus, type RecordGenre } from '@/lib/api'
import { GENRE_REGISTRY } from '@/lib/genre-registry'
import { GRADE_BUTTON_ORDER, GRADE_VOCABULARY, STATUS_VOCABULARY } from '@/lib/record-vocabulary'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { useRecordEditor } from '@/stores/use-record-editor'
import { useUser } from '@/stores/use-user'
import { generateWatchLink, toSafeHttpUrl } from '@/utils/generate-watch-link'

const EDIT_STATUS_ORDER: readonly RecordStatus[] = [
  RecordStatus.PROGRESS,
  RecordStatus.QUEUE,
  RecordStatus.DONE,
  RecordStatus.UNFINISHED,
  RecordStatus.DROP,
  RecordStatus.NOTINTERESTED,
]

const user = useUser()
const editor = useRecordEditor()
const { isOpen, record } = storeToRefs(editor)
const mutations = useRecordMutations()
const dialog = useConfirmDialog()

const episodeInput = ref('')
const posterInput = ref('')
const isSavingStatus = ref(false)
const isSavingGrade = ref(false)
const isSavingEpisode = ref(false)
const isSavingPoster = ref(false)

watch(
  record,
  (item) => {
    episodeInput.value = item?.episode ?? ''
    posterInput.value = ''
  },
  { immediate: true },
)

const hasEpisode = computed(() =>
  record.value?.genre ? GENRE_REGISTRY[record.value.genre].hasEpisodeColumn : false,
)

const watchLink = computed(() => (record.value ? generateWatchLink(record.value.link) : null))

const episodeChanged = computed(() => {
  if (!record.value) return false
  return episodeInput.value.trim() !== (record.value.episode ?? '').trim()
})

function genreLabel(genre: RecordGenre | null): string {
  return genre ? GENRE_REGISTRY[genre].label : 'Без жанра'
}

function statusBadgeClass(status: RecordStatus): string {
  const entry = STATUS_VOCABULARY[status]
  return 'badgeClass' in entry ? entry.badgeClass : 'bg-muted/60'
}

function handleOpenChange(open: boolean) {
  if (!open) editor.close()
}

async function setStatus(status: RecordStatus) {
  if (!record.value || isSavingStatus.value || record.value.status === status) return
  isSavingStatus.value = true
  try {
    await mutations.updateRecord(record.value.id, { status }, record.value)
  } finally {
    isSavingStatus.value = false
  }
}

async function setGrade(grade: RecordGrade | null) {
  if (!record.value || isSavingGrade.value || (record.value.grade ?? null) === grade) return
  isSavingGrade.value = true
  try {
    await mutations.updateRecord(record.value.id, { grade }, record.value)
  } finally {
    isSavingGrade.value = false
  }
}

async function saveEpisode() {
  if (!record.value || isSavingEpisode.value || !episodeChanged.value) return
  isSavingEpisode.value = true
  try {
    await mutations.updateRecord(
      record.value.id,
      { episode: episodeInput.value.trim() },
      record.value,
    )
  } finally {
    isSavingEpisode.value = false
  }
}

async function savePoster() {
  if (!record.value || isSavingPoster.value || !posterInput.value.trim()) return
  isSavingPoster.value = true
  try {
    const updated = await mutations.updatePoster(record.value.id, posterInput.value.trim())
    if (updated) {
      posterInput.value = ''
    }
  } finally {
    isSavingPoster.value = false
  }
}

function confirmDelete() {
  const item = record.value
  if (!item) return
  const genreEntry = item.genre ? GENRE_REGISTRY[item.genre] : null
  dialog.openConfirm({
    title: genreEntry?.deleteConfirmTitle ?? 'Удалить запись?',
    description: `Точно удалить «${item.title}»?`,
    destructive: true,
    onConfirm: async () => {
      const deleted = await mutations.deleteRecord(item.id)
      if (!deleted) throw new Error('Delete failed')
    },
  })
}
</script>

<template>
  <Sheet v-if="user.isRealAdmin" :open="isOpen" @update:open="handleOpenChange">
    <SheetContent
      side="right"
      data-testid="record-edit-sheet"
      class="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
    >
      <template v-if="record">
        <SheetHeader class="shrink-0 border-b border-white/[0.08] p-5 pr-12 text-left">
          <div class="flex items-start gap-3.5">
            <MediaPoster
              :url="record.posterUrl"
              :label="record.title.slice(0, 2).toUpperCase()"
              class="h-24 w-16 shrink-0 rounded-md"
            />
            <div class="flex min-w-0 flex-1 flex-col gap-1.5">
              <SheetTitle class="line-clamp-2 text-base leading-snug">
                {{ record.title }}
              </SheetTitle>
              <SheetDescription class="flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" class="h-5 px-1.5 text-[0.6875rem] font-normal">
                  {{ genreLabel(record.genre) }}
                </Badge>
                <Badge
                  v-if="hasEpisode && record.episode"
                  variant="secondary"
                  class="h-5 px-1.5 font-mono text-[0.6875rem] font-normal tabular-nums"
                >
                  {{ record.episode }}
                </Badge>
                <span class="text-muted-foreground font-mono text-xs tabular-nums">
                  #{{ record.id }}
                </span>
              </SheetDescription>

              <div class="mt-1 flex flex-wrap items-center gap-1.5">
                <a
                  v-if="toSafeHttpUrl(record.link)"
                  :href="toSafeHttpUrl(record.link) ?? undefined"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-2 text-xs transition-colors hover:border-white/[0.18] hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:outline-none"
                >
                  <ExternalLink class="size-3" aria-hidden="true" />
                  <span>Источник</span>
                </a>
                <a
                  v-if="watchLink"
                  :href="watchLink"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.03] px-2 text-xs transition-colors hover:border-white/[0.18] hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:outline-none"
                >
                  <Play class="size-3" aria-hidden="true" />
                  <span>Смотреть</span>
                </a>
              </div>
            </div>
          </div>
        </SheetHeader>

        <div class="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
          <!-- Статус -->
          <section class="flex flex-col gap-2">
            <div class="flex items-center justify-between">
              <Label class="text-muted-foreground text-xs tracking-wider uppercase">Статус</Label>
              <Loader2 v-if="isSavingStatus" class="text-muted-foreground size-3.5 animate-spin" />
            </div>
            <div class="grid grid-cols-2 gap-2">
              <button
                v-for="status in EDIT_STATUS_ORDER"
                :key="status"
                type="button"
                :disabled="isSavingStatus"
                class="focus-visible:ring-ring flex h-9 cursor-pointer items-center justify-center rounded-md border px-3 text-xs font-semibold text-white/90 transition-all focus-visible:ring-2 focus-visible:outline-none"
                :class="[
                  statusBadgeClass(status),
                  record.status === status
                    ? 'border-white/70 ring-2 ring-white/30'
                    : 'border-white/10 opacity-75 hover:opacity-100',
                ]"
                @click="setStatus(status)"
              >
                {{ STATUS_VOCABULARY[status].name }}
              </button>
            </div>
          </section>

          <!-- Оценка -->
          <section class="flex flex-col gap-2">
            <div class="flex items-center justify-between">
              <Label class="text-muted-foreground text-xs tracking-wider uppercase">Оценка</Label>
              <div class="flex items-center gap-2">
                <Loader2 v-if="isSavingGrade" class="text-muted-foreground size-3.5 animate-spin" />
                <button
                  v-if="record.grade"
                  type="button"
                  :disabled="isSavingGrade"
                  class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs focus-visible:ring-2 focus-visible:outline-none"
                  @click="setGrade(null)"
                >
                  <X class="size-3" aria-hidden="true" />
                  <span>Сбросить</span>
                </button>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <button
                v-for="grade in GRADE_BUTTON_ORDER"
                :key="grade"
                type="button"
                :disabled="isSavingGrade"
                class="focus-visible:ring-ring flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 text-xs font-medium text-white/90 transition-all focus-visible:ring-2 focus-visible:outline-none"
                :class="[
                  GRADE_VOCABULARY[grade].badgeClass,
                  record.grade === grade
                    ? 'border-white/75 ring-2 ring-white/30'
                    : 'border-white/10 opacity-75 hover:opacity-100',
                ]"
                @click="setGrade(grade)"
              >
                <span class="text-base leading-none">{{ GRADE_VOCABULARY[grade].name }}</span>
                <span>{{ GRADE_VOCABULARY[grade].label }}</span>
              </button>
            </div>
          </section>

          <!-- Серии -->
          <section v-if="hasEpisode" class="flex flex-col gap-2">
            <Label
              for="record-edit-episode"
              class="text-muted-foreground text-xs tracking-wider uppercase"
            >
              Серии
            </Label>
            <div class="flex items-center gap-2">
              <Input
                id="record-edit-episode"
                v-model="episodeInput"
                placeholder="S01E12"
                class="h-9 border-white/[0.1] bg-white/[0.03] font-mono tabular-nums focus-visible:border-white/25"
                @keydown.enter="saveEpisode"
              />
              <Button
                variant="secondary"
                size="sm"
                class="h-9 shrink-0 px-3"
                :disabled="!episodeChanged || isSavingEpisode"
                @click="saveEpisode"
              >
                <Loader2 v-if="isSavingEpisode" class="mr-1.5 size-3.5 animate-spin" />
                <span>Сохранить</span>
              </Button>
            </div>
          </section>

          <!-- Постер -->
          <section class="flex flex-col gap-2">
            <Label
              for="record-edit-poster"
              class="text-muted-foreground text-xs tracking-wider uppercase"
            >
              Заменить постер по URL
            </Label>
            <div class="flex items-center gap-2">
              <Input
                id="record-edit-poster"
                v-model="posterInput"
                placeholder="https://example.com/poster.jpg"
                class="h-9 border-white/[0.1] bg-white/[0.03] focus-visible:border-white/25"
                @keydown.enter="savePoster"
              />
              <Button
                variant="secondary"
                size="sm"
                class="h-9 shrink-0 gap-1.5 px-3"
                :disabled="!posterInput.trim() || isSavingPoster"
                @click="savePoster"
              >
                <Loader2 v-if="isSavingPoster" class="size-3.5 animate-spin" />
                <Image v-else class="size-3.5" aria-hidden="true" />
                <span>Обновить</span>
              </Button>
            </div>
          </section>
        </div>

        <div
          class="bg-background flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.08] px-5 py-3.5"
        >
          <Button
            variant="ghost"
            size="sm"
            class="gap-1.5 text-red-400 hover:bg-red-500/10 hover:text-red-300"
            @click="confirmDelete"
          >
            <Trash2 class="size-4" aria-hidden="true" />
            <span>Удалить запись</span>
          </Button>
          <Button variant="outline" size="sm" @click="editor.close()">Закрыть</Button>
        </div>
      </template>
    </SheetContent>
  </Sheet>
</template>
