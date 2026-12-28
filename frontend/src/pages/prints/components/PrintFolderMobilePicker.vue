<script setup lang="ts">
import { Check, ChevronsUpDown, Folder, FolderRoot, Layers } from '@lucide/vue'
import { computed, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatFolderOptions } from '@/pages/prints/composables/print-tree'
import type { PrintFolderDto } from '@/lib/api'

const props = defineProps<{
  folders: PrintFolderDto[]
  selectedFolderId: string | undefined
}>()

const emit = defineEmits<{
  select: [folderId: string | undefined]
  prefetch: [folderId: string | undefined]
}>()

const isOpen = ref(false)

const options = computed(() => formatFolderOptions(props.folders))

const currentLabel = computed(() => {
  if (props.selectedFolderId === undefined) return 'Все принты'
  if (props.selectedFolderId === 'root') return 'Корень'
  return props.folders.find((f) => f.id === props.selectedFolderId)?.name ?? 'Все принты'
})

function pick(folderId: string | undefined) {
  emit('select', folderId)
  isOpen.value = false
}
</script>

<template>
  <div class="lg:hidden">
    <Popover v-model:open="isOpen">
      <PopoverTrigger as-child>
        <Button
          variant="outline"
          class="border-border h-9 w-full justify-between bg-white/[0.03] px-3 text-sm font-normal hover:bg-white/[0.07]"
        >
          <span class="flex min-w-0 items-center gap-2">
            <Layers
              v-if="selectedFolderId === undefined"
              class="size-4 shrink-0 text-sky-400"
              aria-hidden="true"
            />
            <FolderRoot
              v-else-if="selectedFolderId === 'root'"
              class="size-4 shrink-0 text-sky-400"
              aria-hidden="true"
            />
            <Folder v-else class="size-4 shrink-0 text-sky-400" aria-hidden="true" />
            <span class="truncate">{{ currentLabel }}</span>
          </span>
          <ChevronsUpDown class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
        </Button>
      </PopoverTrigger>

      <PopoverContent align="start" class="max-h-80 w-72 overflow-y-auto p-1.5">
        <div class="flex flex-col gap-0.5">
          <button
            type="button"
            class="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors"
            :class="
              selectedFolderId === undefined
                ? 'text-foreground bg-sky-500/15 font-medium'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
            "
            @mouseenter="emit('prefetch', undefined)"
            @focusin="emit('prefetch', undefined)"
            @click="pick(undefined)"
          >
            <Layers class="size-4 shrink-0 text-sky-400" aria-hidden="true" />
            <span class="flex-1 truncate">Все принты</span>
            <Check v-if="selectedFolderId === undefined" class="size-4 shrink-0 text-sky-400" />
          </button>

          <button
            type="button"
            class="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors"
            :class="
              selectedFolderId === 'root'
                ? 'text-foreground bg-sky-500/15 font-medium'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
            "
            @mouseenter="emit('prefetch', 'root')"
            @focusin="emit('prefetch', 'root')"
            @click="pick('root')"
          >
            <FolderRoot class="size-4 shrink-0 text-sky-400/80" aria-hidden="true" />
            <span class="flex-1 truncate">Корень</span>
            <Check v-if="selectedFolderId === 'root'" class="size-4 shrink-0 text-sky-400" />
          </button>

          <button
            v-for="opt in options"
            :key="opt.id"
            type="button"
            class="flex cursor-pointer items-center gap-2 rounded-md py-2 pr-2.5 text-left text-sm transition-colors"
            :class="
              selectedFolderId === opt.id
                ? 'text-foreground bg-sky-500/15 font-medium'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
            "
            :style="{ paddingLeft: `${opt.depth * 14 + 10}px` }"
            @mouseenter="emit('prefetch', opt.id)"
            @focusin="emit('prefetch', opt.id)"
            @click="pick(opt.id)"
          >
            <Folder class="size-4 shrink-0 text-sky-400/75" aria-hidden="true" />
            <span class="flex-1 truncate">{{ opt.label }}</span>
            <Check v-if="selectedFolderId === opt.id" class="size-4 shrink-0 text-sky-400" />
          </button>
        </div>
      </PopoverContent>
    </Popover>
  </div>
</template>
