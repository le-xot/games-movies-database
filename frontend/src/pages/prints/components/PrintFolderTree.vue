<script setup lang="ts">
import { FolderRoot, FolderPlus, Layers } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import PrintFolderTreeNode from '@/pages/prints/components/PrintFolderTreeNode.vue'
import type { PrintFolderDto } from '@/lib/api'
import type { PrintFolderNode } from '@/pages/prints/composables/print-tree'

defineProps<{
  tree: PrintFolderNode[]
  selectedFolderId: string | undefined
  expandedIds: ReadonlySet<string>
  isLoading: boolean
  isAdmin: boolean
}>()

const emit = defineEmits<{
  select: [folderId: string | undefined]
  prefetch: [folderId: string | undefined]
  toggleExpand: [folderId: string]
  createFolder: [parentId: string | null]
  editFolder: [folder: PrintFolderDto]
  deleteFolder: [folder: PrintFolderDto]
}>()
</script>

<template>
  <aside
    aria-label="Папки 3D-мастерской"
    class="border-border hidden w-64 shrink-0 flex-col gap-3 self-start rounded-xl border bg-white/[0.02] p-3 lg:flex"
  >
    <div class="flex items-center justify-between gap-2 px-1">
      <span class="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
        Папки
      </span>
      <Button
        v-if="isAdmin"
        variant="ghost"
        size="icon"
        class="size-7 text-sky-400 hover:bg-sky-500/10 hover:text-sky-300"
        title="Создать папку в корне"
        aria-label="Создать папку в корне"
        @click="emit('createFolder', null)"
      >
        <FolderPlus class="size-4" aria-hidden="true" />
      </Button>
    </div>

    <nav class="flex flex-col gap-0.5">
      <button
        type="button"
        class="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors"
        :class="
          selectedFolderId === undefined
            ? 'text-foreground bg-sky-500/15 font-medium ring-1 ring-sky-500/30 ring-inset'
            : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
        "
        @mouseenter="emit('prefetch', undefined)"
        @focusin="emit('prefetch', undefined)"
        @click="emit('select', undefined)"
      >
        <Layers class="size-4 shrink-0 text-sky-400" aria-hidden="true" />
        <span class="flex-1 truncate">Все принты</span>
      </button>

      <button
        type="button"
        class="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors"
        :class="
          selectedFolderId === 'root'
            ? 'text-foreground bg-sky-500/15 font-medium ring-1 ring-sky-500/30 ring-inset'
            : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
        "
        @mouseenter="emit('prefetch', 'root')"
        @focusin="emit('prefetch', 'root')"
        @click="emit('select', 'root')"
      >
        <FolderRoot class="size-4 shrink-0 text-sky-400/80" aria-hidden="true" />
        <span class="flex-1 truncate">Корень</span>
      </button>
    </nav>

    <Separator v-if="!isLoading || tree.length > 0" class="bg-white/[0.06]" />

    <div v-if="!isLoading && tree.length === 0" class="text-muted-foreground px-2 py-2 text-xs">
      Папок пока нет
    </div>

    <div v-else-if="tree.length > 0" class="flex flex-col gap-0.5">
      <PrintFolderTreeNode
        v-for="node in tree"
        :key="node.folder.id"
        :node="node"
        :selected-folder-id="selectedFolderId"
        :expanded-ids="expandedIds"
        :depth="0"
        :is-admin="isAdmin"
        @select="emit('select', $event)"
        @prefetch="emit('prefetch', $event)"
        @toggle-expand="emit('toggleExpand', $event)"
        @create-child="emit('createFolder', $event)"
        @edit-folder="emit('editFolder', $event)"
        @delete-folder="emit('deleteFolder', $event)"
      />
    </div>
  </aside>
</template>
