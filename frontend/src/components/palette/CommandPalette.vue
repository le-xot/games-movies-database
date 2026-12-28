<script setup lang="ts">
import { Box, History, Pencil, Search, X } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAppNavigation } from '@/components/layout/app/use-app-navigation'
import { useBadgeSelect } from '@/components/media/badge/composables/use-badge-select'
import { useCommandPaletteRecentSearches } from '@/components/palette/composables/use-command-palette-recent-searches'
import { useCommandPaletteSearch } from '@/components/palette/composables/use-command-palette-search'
import { PALETTE_SHORTCUT_HINT } from '@/components/palette/constants/palette-constants'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatFileSize, summarizePrintFiles } from '@/composables/print-tree'
import { genreLabel } from '@/lib/genre-registry'
import { ROUTER_PATHS } from '@/router/router-paths'
import { useCommandPalette } from '@/stores/use-command-palette'
import { usePrintEditor } from '@/stores/use-print-editor'
import { useRecordEditor } from '@/stores/use-record-editor'
import { useUser } from '@/stores/use-user'
import { generateWatchLink, toSafeHttpUrl } from '@/utils/generate-watch-link'
import { getImageUrl } from '@/utils/image'
import { pluralRu } from '@/utils/plural-ru'
import type { PrintItemDto, RecordEntity, RecordGrade } from '@/lib/api'
import type { NavItemEntry } from '@/lib/workspaces'

const FILE_FORMS = ['файл', 'файла', 'файлов'] as const

interface PaletteRecentItem {
  kind: 'recent'
  query: string
}

interface PaletteCommandItem {
  kind: 'command'
  command: NavItemEntry
}

interface PalettePrintItem {
  kind: 'print'
  print: PrintItemDto
}

interface PaletteRecordItem {
  kind: 'record'
  record: RecordEntity
}

type PaletteItem = PaletteRecentItem | PaletteCommandItem | PalettePrintItem | PaletteRecordItem

const router = useRouter()
const palette = useCommandPalette()
const user = useUser()
const recordEditor = useRecordEditor()
const printEditor = usePrintEditor()
const { isOpen } = storeToRefs(palette)
const { paletteCommands: commands } = useAppNavigation()
const { gradeTags } = useBadgeSelect()

const {
  query,
  commandResults,
  records,
  prints,
  isLoading,
  error,
  isSearching,
  applySearch,
  hasExecutedSearch,
} = useCommandPaletteSearch({
  isOpen,
  commands,
})

const {
  recentSearches,
  add: addRecentSearch,
  remove: removeRecentSearch,
  clear: clearRecentSearches,
} = useCommandPaletteRecentSearches()

const visibleRecentSearches = computed(() => (isSearching.value ? [] : recentSearches.value))
const commandOffset = computed(() => visibleRecentSearches.value.length)
const printOffset = computed(() => commandOffset.value + commandResults.value.length)
const recordOffset = computed(() => printOffset.value + prints.value.length)

const items = computed<PaletteItem[]>(() => [
  ...visibleRecentSearches.value.map((recent): PaletteItem => ({ kind: 'recent', query: recent })),
  ...commandResults.value.map((command): PaletteItem => ({ kind: 'command', command })),
  ...prints.value.map((print): PaletteItem => ({ kind: 'print', print })),
  ...records.value.map((record): PaletteItem => ({ kind: 'record', record })),
])

function itemKey(item: PaletteItem): string {
  if (item.kind === 'recent') return `recent:${item.query}`
  if (item.kind === 'command') return `command:${item.command.path}`
  if (item.kind === 'print') return `print:${item.print.id}`
  return `record:${item.record.id}`
}

const activeIndex = ref(0)
let lastItemsQuery = query.value

watch(items, (nextItems, prevItems) => {
  const queryChanged = query.value !== lastItemsQuery
  lastItemsQuery = query.value

  if (queryChanged || nextItems.length === 0 || activeIndex.value === 0) {
    activeIndex.value = 0
    return
  }

  const prevItem = prevItems?.[activeIndex.value]
  if (prevItem) {
    const nextIndex = nextItems.findIndex((item) => itemKey(item) === itemKey(prevItem))
    if (nextIndex !== -1) {
      activeIndex.value = nextIndex
      return
    }
  }

  activeIndex.value = Math.min(activeIndex.value, nextItems.length - 1)
})

const isActive = (index: number) => index === activeIndex.value

const inputRef = ref<InstanceType<typeof Input> | null>(null)
const listRef = ref<HTMLElement | null>(null)

async function focusInput() {
  await nextTick()
  inputRef.value?.$el?.focus()
}

watch(
  isOpen,
  (open, wasOpen) => {
    if (open) {
      activeIndex.value = 0
      void focusInput()
      return
    }
    if (wasOpen && hasExecutedSearch(query.value)) {
      addRecentSearch(query.value)
    }
  },
  { immediate: true },
)

watch(activeIndex, async () => {
  await nextTick()
  listRef.value?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
})

function handleOpenChange(open: boolean) {
  if (!open) palette.close()
}

function moveActive(delta: number) {
  const total = items.value.length
  if (total === 0) return
  activeIndex.value = (activeIndex.value + delta + total) % total
}

function handleRemoveRecent(target: string) {
  removeRecentSearch(target)
  void focusInput()
}

function handleClearRecent() {
  clearRecentSearches()
  void focusInput()
}

function editRecord(record: RecordEntity) {
  addRecentSearch(query.value)
  palette.close()
  recordEditor.open(record)
}

function editPrint(print: PrintItemDto) {
  addRecentSearch(query.value)
  palette.close()
  printEditor.openEdit(print)
}

function formatPrintSubtitle(print: PrintItemDto): string {
  const summary = summarizePrintFiles(print.files)
  if (summary.count === 0) return '3D-мастерская · без файлов'
  const formatPart = summary.exts.slice(0, 2).join('/')
  const countPart =
    summary.count > 1 ? ` · ${summary.count} ${pluralRu(summary.count, FILE_FORMS)}` : ''
  return `${formatPart}${countPart} · ${formatFileSize(summary.totalBytes)}`
}

function selectAt(index: number, options?: { edit?: boolean }) {
  const item = items.value[index]
  if (!item) return

  if (item.kind === 'recent') {
    addRecentSearch(item.query)
    applySearch(item.query)
    void focusInput()
    return
  }

  addRecentSearch(query.value)
  palette.close()

  if (item.kind === 'command') {
    void router.push(item.command.path)
    return
  }

  if (item.kind === 'print') {
    if (options?.edit && user.isRealAdmin) {
      printEditor.openEdit(item.print)
      return
    }
    void router.push({
      path: ROUTER_PATHS.prints,
      query: { print: item.print.id },
    })
    return
  }

  if (options?.edit && user.isRealAdmin) {
    recordEditor.open(item.record)
    return
  }

  const targetUrl = generateWatchLink(item.record.link) || toSafeHttpUrl(item.record.link)
  if (targetUrl) {
    window.open(targetUrl, '_blank', 'noopener,noreferrer')
  }
}

function handleInputKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    moveActive(1)
    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    moveActive(-1)
    return
  }

  if (event.key === 'Enter') {
    event.preventDefault()
    selectAt(activeIndex.value, { edit: event.altKey })
  }
}

const initials = (title: string) => title.slice(0, 2).toUpperCase()
const recordGenreLabel = (genre: RecordEntity['genre']) => genreLabel(genre)
const gradeChipClass = (grade: RecordGrade) => gradeTags[grade].class?.replace(' border', '')
const gradeTitle = (grade: RecordGrade) => gradeTags[grade].label ?? ''

const emptyText = computed(() => {
  if (isLoading.value) return 'Ищем…'
  if (error.value) return error.value
  return isSearching.value ? 'Ничего не нашлось' : 'Пока пусто'
})
</script>

<template>
  <Dialog :open="isOpen" @update:open="handleOpenChange">
    <DialogContent class="top-[12%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl">
      <DialogTitle class="sr-only">Поиск по сайту</DialogTitle>
      <DialogDescription class="sr-only">
        Начните вводить название или выберите страницу
      </DialogDescription>

      <div class="border-border flex items-center gap-2 border-b px-4">
        <Search class="text-muted-foreground size-4 shrink-0" />
        <Input
          ref="inputRef"
          v-model="query"
          data-testid="palette-input"
          placeholder="Поиск по записям, 3D-принтам и страницам…"
          class="h-12 border-0 bg-transparent px-0 text-base shadow-none focus-visible:ring-0"
          @keydown="handleInputKeydown"
        />
      </div>

      <div ref="listRef" class="max-h-[min(60vh,28rem)] overflow-y-auto p-2">
        <template v-if="visibleRecentSearches.length">
          <div class="flex items-center justify-between px-2 pt-2 pb-1">
            <p class="text-muted-foreground text-xs font-medium">Недавние запросы</p>
            <button
              type="button"
              data-testid="palette-recent-clear"
              class="text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer rounded px-1.5 py-0.5 text-xs transition-colors"
              @click="handleClearRecent"
            >
              Очистить
            </button>
          </div>
          <div
            v-for="(recentQuery, index) in visibleRecentSearches"
            :key="recentQuery"
            data-testid="palette-recent-search"
            :data-active="isActive(index)"
            class="group flex w-full items-center gap-2 rounded-md pr-1 text-left text-sm"
            :class="isActive(index) ? 'bg-accent text-accent-foreground' : ''"
            @mousemove="activeIndex = index"
          >
            <button
              type="button"
              class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-2 py-2 text-left"
              @click="selectAt(index)"
            >
              <History class="text-muted-foreground size-4 shrink-0" />
              <span class="truncate">{{ recentQuery }}</span>
            </button>

            <button
              type="button"
              data-testid="palette-recent-remove"
              :aria-label="`Удалить запрос ${recentQuery}`"
              title="Удалить из истории"
              class="text-muted-foreground hover:text-foreground flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-60 transition-colors group-hover:opacity-100 hover:bg-white/[0.08]"
              @click.stop="handleRemoveRecent(recentQuery)"
            >
              <X class="size-3.5" />
            </button>
          </div>
        </template>

        <template v-if="commandResults.length">
          <p
            class="text-muted-foreground px-2 pb-1 text-xs font-medium"
            :class="visibleRecentSearches.length ? 'pt-3' : 'pt-2'"
          >
            Страницы
          </p>
          <button
            v-for="(command, index) in commandResults"
            :key="command.path"
            data-testid="palette-command"
            :data-active="isActive(commandOffset + index)"
            class="flex w-full cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-left text-sm"
            :class="isActive(commandOffset + index) ? 'bg-accent text-accent-foreground' : ''"
            @click="selectAt(commandOffset + index)"
            @mousemove="activeIndex = commandOffset + index"
          >
            <component :is="command.icon" class="text-muted-foreground size-4 shrink-0" />
            <span class="truncate">{{ command.name }}</span>
            <span
              v-if="command.workspaceLabel"
              class="text-muted-foreground ml-auto shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[0.6875rem]"
            >
              {{ command.workspaceLabel }}
            </span>
          </button>
        </template>

        <template v-if="prints.length">
          <p class="text-muted-foreground px-2 pt-3 pb-1 text-xs font-medium">3D-мастерская</p>
          <div
            v-for="(print, index) in prints"
            :key="print.id"
            data-testid="palette-print"
            :data-active="isActive(printOffset + index)"
            class="flex w-full items-center gap-2 rounded-md pr-1 text-left text-sm"
            :class="isActive(printOffset + index) ? 'bg-accent text-accent-foreground' : ''"
            @mousemove="activeIndex = printOffset + index"
          >
            <button
              type="button"
              class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-2 py-2 text-left"
              @click="selectAt(printOffset + index)"
            >
              <img
                v-if="print.covers[0]"
                :src="print.covers[0].url"
                alt=""
                class="h-8 w-10 shrink-0 rounded object-cover"
              />
              <span
                v-else
                class="bg-muted text-muted-foreground flex h-8 w-10 shrink-0 items-center justify-center rounded"
              >
                <Box class="size-4" aria-hidden="true" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate">{{ print.title }}</span>
                <span class="text-muted-foreground block truncate text-xs">
                  {{ formatPrintSubtitle(print) }}
                </span>
              </span>
            </button>

            <button
              v-if="user.isRealAdmin"
              type="button"
              data-testid="palette-print-edit"
              title="Редактировать принт (Alt+Enter)"
              class="text-muted-foreground hover:text-foreground flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-white/[0.08]"
              @click.stop="editPrint(print)"
            >
              <Pencil class="size-3.5" />
            </button>
          </div>
        </template>

        <template v-if="records.length">
          <p class="text-muted-foreground px-2 pt-3 pb-1 text-xs font-medium">
            {{ isSearching ? 'Записи' : 'Недавно добавленное' }}
          </p>
          <div
            v-for="(record, index) in records"
            :key="record.id"
            data-testid="palette-record"
            :data-active="isActive(recordOffset + index)"
            class="flex w-full items-center gap-2 rounded-md pr-1 text-left text-sm"
            :class="isActive(recordOffset + index) ? 'bg-accent text-accent-foreground' : ''"
            @mousemove="activeIndex = recordOffset + index"
          >
            <button
              type="button"
              class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-2 py-2 text-left"
              @click="selectAt(recordOffset + index)"
            >
              <img
                v-if="record.posterUrl"
                :src="getImageUrl(record.posterUrl)"
                alt=""
                class="h-10 w-7 shrink-0 rounded object-cover"
              />
              <span
                v-else
                class="bg-muted flex h-10 w-7 shrink-0 items-center justify-center rounded text-[0.625rem] font-semibold"
              >
                {{ initials(record.title) }}
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate">{{ record.title }}</span>
                <span class="text-muted-foreground block truncate text-xs">
                  {{ recordGenreLabel(record.genre) }}
                  <template v-if="record.episode"> · {{ record.episode }}</template>
                </span>
              </span>
              <span
                v-if="record.grade"
                class="shrink-0 rounded-md px-1.5 py-1 text-sm leading-none"
                :class="gradeChipClass(record.grade)"
                :title="gradeTitle(record.grade)"
              >
                {{ gradeTags[record.grade].name }}
              </span>
            </button>

            <button
              v-if="user.isRealAdmin"
              type="button"
              data-testid="palette-record-edit"
              title="Редактировать запись (Alt+Enter)"
              class="text-muted-foreground hover:text-foreground flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-white/[0.08]"
              @click.stop="editRecord(record)"
            >
              <Pencil class="size-3.5" />
            </button>
          </div>
        </template>

        <p
          v-if="error && items.length"
          role="alert"
          class="text-destructive px-2 py-3 text-center text-xs"
        >
          {{ error }}
        </p>

        <p v-if="!items.length" class="text-muted-foreground px-2 py-6 text-center text-sm">
          {{ emptyText }}
        </p>
      </div>

      <div
        class="border-border text-muted-foreground flex items-center justify-between border-t px-4 py-2 text-[0.6875rem]"
      >
        <span>
          ↑↓ — навигация · Enter — открыть
          <template v-if="user.isRealAdmin"> · Alt+Enter — править</template>
          · Esc — закрыть
        </span>
        <kbd class="border-border rounded border px-1.5 py-0.5">{{ PALETTE_SHORTCUT_HINT }}</kbd>
      </div>
    </DialogContent>
  </Dialog>
</template>
