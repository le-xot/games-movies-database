<script setup lang="ts">
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
} from '@lucide/vue'
import { useClipboard } from '@vueuse/core'
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import ArtifactPreviewDialog from '@/pages/studio/components/ArtifactPreviewDialog.vue'
import {
  filterStudioArtifacts,
  formatArtifactSize,
  isSafeArtifactUrl,
} from '@/pages/studio/composables/studio-artifacts-helpers'
import {
  formatStudioFullDate,
  formatStudioShortDate,
} from '@/pages/studio/composables/studio-date-format'
import { useStudioArtifacts } from '@/pages/studio/composables/use-studio-artifacts'
import { pluralRu } from '@/utils/plural-ru'
import type { ArtifactItemDto } from '@/lib/api'

const ARTIFACT_FORMS = ['артефакт', 'артефакта', 'артефактов'] as const

const {
  artifacts,
  isLoading,
  isRefreshing,
  isLoadingMore,
  error,
  hasMore,
  isDeleting,
  fetchArtifacts,
  loadMore,
  deleteArtifact,
} = useStudioArtifacts()

const query = ref('')
const previewArtifact = ref<ArtifactItemDto | null>(null)
const {
  copy,
  copied,
  text: copiedText,
  isSupported: isClipboardSupported,
} = useClipboard({ copiedDuring: 2000 })

const filteredArtifacts = computed(() => filterStudioArtifacts(artifacts.value, query.value))

const hasQuery = computed(() => query.value.trim().length > 0)

const countLabel = computed(() => {
  if (isLoading.value || error.value) return ''
  const total = artifacts.value.length
  const totalSuffix = hasMore.value ? '+' : ''
  if (hasQuery.value) {
    return `${filteredArtifacts.value.length} из ${total}${totalSuffix}`
  }
  if (hasMore.value) {
    return `${total}+ ${pluralRu(total, ARTIFACT_FORMS)}`
  }
  return `${total} ${pluralRu(total, ARTIFACT_FORMS)}`
})

function openPreview(artifact: ArtifactItemDto) {
  previewArtifact.value = artifact
}

function handleDelete(artifact: ArtifactItemDto) {
  deleteArtifact(artifact, (deletedId) => {
    if (previewArtifact.value?.id === deletedId) {
      previewArtifact.value = null
    }
  })
}

function isUrlCopied(url: string): boolean {
  return copied.value && copiedText.value === url
}

async function copyUrl(artifact: ArtifactItemDto) {
  if (!isSafeArtifactUrl(artifact.url)) {
    toast.error('Некорректная ссылка артефакта')
    return
  }
  if (!isClipboardSupported.value) {
    toast.error('Не удалось скопировать ссылку')
    return
  }

  try {
    await copy(artifact.url)
    if (copied.value) {
      toast.success('Ссылка скопирована')
    } else {
      toast.error('Не удалось скопировать ссылку')
    }
  } catch {
    toast.error('Не удалось скопировать ссылку')
  }
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <header class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div class="flex flex-col gap-1">
        <div class="flex items-baseline gap-2.5">
          <h1 class="text-2xl font-semibold tracking-tight">Артефакты</h1>
          <span v-if="countLabel" class="text-muted-foreground text-sm tabular-nums">
            {{ countLabel }}
          </span>
        </div>
        <p class="text-muted-foreground text-sm">
          HTML-артефакты, опубликованные на Cloudflare Workers.
        </p>
      </div>

      <Button
        variant="outline"
        size="sm"
        class="h-9 gap-2 self-start"
        :disabled="isLoading || isRefreshing || isLoadingMore"
        @click="fetchArtifacts({ silent: true })"
      >
        <RefreshCw
          class="size-3.5"
          :class="isRefreshing ? 'animate-spin' : ''"
          aria-hidden="true"
        />
        <span>Обновить</span>
      </Button>
    </header>

    <div
      v-if="!isLoading && !error && artifacts.length > 0"
      class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="relative w-full sm:w-80">
        <Search
          class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          v-model="query"
          type="search"
          placeholder="Найти по названию или ID"
          aria-label="Найти артефакт"
          class="h-9 pl-9"
        />
      </div>
    </div>

    <Card v-if="isLoading" class="divide-border/60 divide-y overflow-hidden">
      <div v-for="n in 6" :key="n" class="flex items-center gap-4 px-4 py-3.5">
        <Skeleton class="size-9 shrink-0 rounded-lg" />
        <div class="flex flex-1 flex-col gap-1.5">
          <Skeleton class="h-4 w-56" />
          <Skeleton class="h-3 w-40" />
        </div>
        <Skeleton class="hidden h-3.5 w-16 md:block" />
        <Skeleton class="hidden h-3.5 w-24 md:block" />
        <Skeleton class="h-8 w-24 rounded-md" />
      </div>
    </Card>

    <ErrorRetry v-else-if="error" variant="block" :message="error" @retry="fetchArtifacts()" />

    <Card
      v-else-if="artifacts.length === 0"
      class="text-muted-foreground flex flex-col items-center justify-center gap-2 px-6 py-14 text-center text-sm"
    >
      <FileCode2 class="text-muted-foreground/50 size-8" aria-hidden="true" />
      <span>Артефактов пока нет</span>
    </Card>

    <Card
      v-else-if="filteredArtifacts.length === 0"
      class="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
    >
      <p class="text-muted-foreground text-sm">
        <template v-if="hasMore">
          Среди загруженных ничего не нашли по запросу «{{ query.trim() }}»
        </template>
        <template v-else>Ничего не нашли по запросу «{{ query.trim() }}»</template>
      </p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        <Button
          v-if="hasMore"
          variant="secondary"
          size="sm"
          :disabled="isLoadingMore || isRefreshing"
          @click="loadMore"
        >
          <Loader2 v-if="isLoadingMore" class="mr-2 size-4 animate-spin" aria-hidden="true" />
          <span>Загрузить ещё</span>
        </Button>
        <Button variant="outline" size="sm" @click="query = ''">Сбросить поиск</Button>
      </div>
    </Card>

    <Card v-else class="overflow-hidden">
      <div
        class="border-border/80 text-muted-foreground hidden grid-cols-[minmax(0,1fr)_96px_124px_140px] items-center gap-4 border-b bg-white/[0.02] px-4 py-2.5 text-[0.6875rem] font-medium tracking-wider uppercase md:grid"
      >
        <span>Артефакт</span>
        <span>Размер</span>
        <span>Обновлён</span>
        <span class="text-right">Действия</span>
      </div>

      <div class="divide-border/60 divide-y">
        <div
          v-for="artifact in filteredArtifacts"
          :key="artifact.id"
          data-testid="artifact-row"
          class="flex flex-col gap-3 px-4 py-3 transition-colors hover:bg-white/[0.025] md:grid md:grid-cols-[minmax(0,1fr)_96px_124px_140px] md:items-center md:gap-4"
        >
          <button
            type="button"
            class="focus-visible:ring-ring flex min-w-0 cursor-pointer items-center gap-3 rounded-md text-left focus-visible:ring-2 focus-visible:outline-none"
            @click="openPreview(artifact)"
          >
            <span
              class="border-border/70 text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-lg border bg-white/[0.03]"
            >
              <FileCode2 class="size-4" aria-hidden="true" />
            </span>

            <div class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span
                class="text-foreground truncate text-sm font-medium"
                :title="artifact.title || artifact.id"
              >
                {{ artifact.title || artifact.id }}
              </span>

              <div
                class="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.6875rem]"
              >
                <span class="truncate font-mono">{{ artifact.id }}</span>
                <span
                  v-if="artifact.expiresAt"
                  class="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300"
                  :title="`Истекает: ${formatStudioFullDate(artifact.expiresAt)}`"
                >
                  <Clock class="size-3" aria-hidden="true" />
                  <span>до {{ formatStudioShortDate(artifact.expiresAt) }}</span>
                </span>
              </div>
            </div>
          </button>

          <div
            class="text-muted-foreground flex items-center gap-3 pl-12 text-xs tabular-nums md:contents"
          >
            <span>{{ formatArtifactSize(artifact.sizeBytes) }}</span>
            <span aria-hidden="true" class="md:hidden">·</span>
            <span :title="formatStudioFullDate(artifact.updatedAt ?? artifact.createdAt)">
              {{ formatStudioShortDate(artifact.updatedAt ?? artifact.createdAt) }}
            </span>
          </div>

          <div class="flex items-center justify-end gap-1 pl-12 md:pl-0">
            <Button
              variant="ghost"
              size="icon"
              class="text-muted-foreground hover:text-foreground size-8 shrink-0"
              :aria-label="`Предпросмотр ${artifact.title || artifact.id}`"
              title="Просмотреть"
              @click="openPreview(artifact)"
            >
              <Eye class="size-4" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              class="text-muted-foreground hover:text-foreground size-8 shrink-0"
              :aria-label="`Скопировать ссылку на ${artifact.title || artifact.id}`"
              :title="isUrlCopied(artifact.url) ? 'Скопировано' : 'Скопировать ссылку'"
              @click="copyUrl(artifact)"
            >
              <Check v-if="isUrlCopied(artifact.url)" class="size-4 text-emerald-400" />
              <Copy v-else class="size-4" />
            </Button>

            <Button
              v-if="isSafeArtifactUrl(artifact.url)"
              as-child
              variant="ghost"
              size="icon"
              class="text-muted-foreground hover:text-foreground size-8 shrink-0"
              :aria-label="`Открыть ${artifact.title || artifact.id} в новой вкладке`"
              title="Открыть в новой вкладке"
            >
              <a :href="artifact.url" target="_blank" rel="noopener noreferrer">
                <ExternalLink class="size-4" />
              </a>
            </Button>

            <Button
              variant="ghost"
              size="icon"
              data-testid="artifact-delete"
              class="text-muted-foreground hover:bg-destructive/10 hover:text-destructive size-8 shrink-0"
              :disabled="isDeleting(artifact.id)"
              :aria-label="`Удалить артефакт ${artifact.title || artifact.id}`"
              title="Удалить артефакт"
              @click="handleDelete(artifact)"
            >
              <Loader2 v-if="isDeleting(artifact.id)" class="size-4 animate-spin" />
              <Trash2 v-else class="size-4" />
            </Button>
          </div>
        </div>
      </div>
    </Card>

    <div
      v-if="hasMore && !isLoading && !error && filteredArtifacts.length > 0"
      class="flex justify-center"
    >
      <Button
        variant="outline"
        size="sm"
        :disabled="isLoadingMore || isRefreshing"
        @click="loadMore"
      >
        <Loader2 v-if="isLoadingMore" class="mr-2 size-4 animate-spin" aria-hidden="true" />
        <span>Загрузить ещё</span>
      </Button>
    </div>

    <ArtifactPreviewDialog :artifact="previewArtifact" @close="previewArtifact = null" />
  </div>
</template>
