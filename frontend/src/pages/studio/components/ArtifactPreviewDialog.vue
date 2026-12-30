<script setup lang="ts">
import { Check, Copy, ExternalLink, Loader2, RotateCw } from '@lucide/vue'
import { useClipboard } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  formatArtifactSize,
  isSafeArtifactUrl,
} from '@/pages/studio/composables/studio-artifacts-helpers'
import { formatStudioFullDate } from '@/pages/studio/composables/studio-date-format'
import type { ArtifactItemDto } from '@/lib/api'

const FRAME_LOAD_TIMEOUT_MS = 12_000

const props = defineProps<{
  artifact: ArtifactItemDto | null
}>()

const emit = defineEmits<{
  close: []
}>()

const isOpen = computed({
  get: () => props.artifact !== null,
  set: (value: boolean) => {
    if (!value) emit('close')
  },
})

// Держим последний артефакт для заголовка на время 200ms анимации закрытия,
// чтобы DialogTitle не исчезал до размонтирования DialogContent.
const displayedArtifact = ref<ArtifactItemDto | null>(props.artifact)

const safeUrl = computed(() => {
  if (!props.artifact) return null
  return isSafeArtifactUrl(props.artifact.url) ? props.artifact.url : null
})

const displayedSafeUrl = computed(() => {
  if (!displayedArtifact.value) return null
  return isSafeArtifactUrl(displayedArtifact.value.url) ? displayedArtifact.value.url : null
})

const {
  copy,
  copied,
  text: copiedText,
  isSupported: isClipboardSupported,
} = useClipboard({ copiedDuring: 2000 })

const isUrlCopied = computed(
  () =>
    copied.value && Boolean(displayedSafeUrl.value) && copiedText.value === displayedSafeUrl.value,
)

const isFrameLoading = ref(false)
const reloadNonce = ref(0)
let frameLoadTimer: ReturnType<typeof setTimeout> | null = null

function clearFrameLoadTimer() {
  if (frameLoadTimer) {
    clearTimeout(frameLoadTimer)
    frameLoadTimer = null
  }
}

function startFrameLoading() {
  clearFrameLoadTimer()
  isFrameLoading.value = true
  frameLoadTimer = setTimeout(() => {
    isFrameLoading.value = false
    frameLoadTimer = null
  }, FRAME_LOAD_TIMEOUT_MS)
}

function finishFrameLoading() {
  clearFrameLoadTimer()
  isFrameLoading.value = false
}

watch(
  [() => props.artifact, safeUrl],
  ([artifact, url]) => {
    if (artifact) {
      displayedArtifact.value = artifact
    }
    reloadNonce.value = 0
    if (artifact && url) {
      startFrameLoading()
    } else {
      finishFrameLoading()
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  clearFrameLoadTimer()
})

function reloadFrame() {
  if (!safeUrl.value) return
  startFrameLoading()
  reloadNonce.value += 1
}

async function copyUrl() {
  if (!displayedSafeUrl.value) return
  if (!isClipboardSupported.value) {
    toast.error('Не удалось скопировать ссылку')
    return
  }
  try {
    await copy(displayedSafeUrl.value)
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
  <Dialog v-model:open="isOpen">
    <DialogContent class="flex h-[90vh] w-[96vw] max-w-[1400px] flex-col gap-0 overflow-hidden p-0">
      <DialogHeader
        v-if="displayedArtifact"
        class="flex flex-col gap-3 border-b border-white/[0.08] px-5 py-3.5 pr-12 sm:flex-row sm:items-center sm:justify-between"
      >
        <div class="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
          <DialogTitle class="truncate text-base font-semibold">
            {{ displayedArtifact.title || displayedArtifact.id }}
          </DialogTitle>
          <DialogDescription class="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
            <span class="text-muted-foreground font-mono">{{ displayedArtifact.id }}</span>
            <span aria-hidden="true">·</span>
            <span class="tabular-nums">{{ formatArtifactSize(displayedArtifact.sizeBytes) }}</span>
            <template v-if="displayedArtifact.updatedAt || displayedArtifact.createdAt">
              <span aria-hidden="true">·</span>
              <span class="tabular-nums">
                {{
                  formatStudioFullDate(displayedArtifact.updatedAt ?? displayedArtifact.createdAt)
                }}
              </span>
            </template>
          </DialogDescription>
        </div>

        <div class="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            v-if="displayedSafeUrl"
            variant="outline"
            size="sm"
            class="h-8 gap-1.5"
            @click="reloadFrame"
          >
            <RotateCw class="size-3.5" aria-hidden="true" />
            <span>Обновить</span>
          </Button>

          <Button
            v-if="displayedSafeUrl"
            variant="outline"
            size="sm"
            class="h-8 gap-1.5"
            @click="copyUrl"
          >
            <Check v-if="isUrlCopied" class="text-foreground size-3.5" aria-hidden="true" />
            <Copy v-else class="size-3.5" aria-hidden="true" />
            <span>{{ isUrlCopied ? 'Скопировано' : 'Ссылка' }}</span>
          </Button>

          <Button v-if="displayedSafeUrl" as-child size="sm" class="h-8 gap-1.5">
            <a :href="displayedSafeUrl" target="_blank" rel="noopener noreferrer">
              <ExternalLink class="size-3.5" aria-hidden="true" />
              <span>Открыть</span>
            </a>
          </Button>
        </div>
      </DialogHeader>

      <div class="bg-background relative flex-1">
        <div
          v-if="isFrameLoading"
          class="bg-background/80 text-muted-foreground pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-sm"
        >
          <Loader2 class="mr-2 size-4 animate-spin" aria-hidden="true" />
          Загружаем артефакт…
        </div>

        <iframe
          v-if="artifact && safeUrl"
          :key="`${artifact.id}:${reloadNonce}`"
          :src="safeUrl"
          :title="artifact.title || artifact.id"
          sandbox="allow-scripts allow-popups"
          referrerpolicy="no-referrer"
          class="bg-background h-full w-full border-0"
          @load="finishFrameLoading"
          @error="finishFrameLoading"
        />

        <div
          v-else-if="artifact"
          class="text-muted-foreground flex h-full items-center justify-center p-6 text-sm"
        >
          Некорректная ссылка артефакта — предпросмотр недоступен.
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
