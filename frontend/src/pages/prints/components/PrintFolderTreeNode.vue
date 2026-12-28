<script setup lang="ts">
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Trash2,
} from '@lucide/vue'
import { computed } from 'vue'
import type { PrintFolderDto } from '@/lib/api'
import type { PrintFolderNode } from '@/pages/prints/composables/print-tree'

const props = defineProps<{
  node: PrintFolderNode
  selectedFolderId: string | undefined
  expandedIds: ReadonlySet<string>
  depth: number
  isAdmin: boolean
}>()

const emit = defineEmits<{
  select: [folderId: string]
  prefetch: [folderId: string]
  toggleExpand: [folderId: string]
  createChild: [parentId: string]
  editFolder: [folder: PrintFolderDto]
  deleteFolder: [folder: PrintFolderDto]
}>()

const hasChildren = computed(() => props.node.children.length > 0)
const isExpanded = computed(() => props.expandedIds.has(props.node.folder.id))
const isSelected = computed(() => props.selectedFolderId === props.node.folder.id)
</script>

<template>
  <div>
    <div
      class="group flex items-center gap-1 rounded-md pr-1 transition-colors"
      :class="
        isSelected
          ? 'text-foreground bg-sky-500/15 ring-1 ring-sky-500/30 ring-inset'
          : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
      "
      :style="{ paddingLeft: `${depth * 14 + 4}px` }"
    >
      <button
        v-if="hasChildren"
        type="button"
        class="text-muted-foreground hover:text-foreground inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors"
        :aria-label="isExpanded ? 'Свернуть папку' : 'Развернуть папку'"
        @click.stop="emit('toggleExpand', node.folder.id)"
      >
        <ChevronDown v-if="isExpanded" class="size-3.5" aria-hidden="true" />
        <ChevronRight v-else class="size-3.5" aria-hidden="true" />
      </button>
      <span v-else class="size-6 shrink-0" aria-hidden="true" />

      <button
        type="button"
        class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 text-left text-sm"
        @mouseenter="emit('prefetch', node.folder.id)"
        @focusin="emit('prefetch', node.folder.id)"
        @click="emit('select', node.folder.id)"
      >
        <FolderOpen
          v-if="isSelected || (hasChildren && isExpanded)"
          class="size-4 shrink-0"
          :class="isSelected ? 'text-sky-400' : 'text-sky-400/75'"
          aria-hidden="true"
        />
        <Folder v-else class="size-4 shrink-0 text-sky-400/70" aria-hidden="true" />
        <span class="truncate" :class="isSelected ? 'font-medium' : ''">
          {{ node.folder.name }}
        </span>
      </button>

      <span
        class="text-muted-foreground/80 shrink-0 px-1 text-xs tabular-nums"
        :class="isAdmin ? 'group-hover:hidden' : ''"
      >
        {{ node.totalPrintCount }}
      </span>

      <div v-if="isAdmin" class="hidden shrink-0 items-center gap-0.5 group-hover:flex">
        <button
          type="button"
          title="Создать подпапку"
          aria-label="Создать подпапку"
          class="text-muted-foreground hover:text-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded hover:bg-white/[0.1]"
          @click.stop="emit('createChild', node.folder.id)"
        >
          <FolderPlus class="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          title="Изменить папку"
          aria-label="Изменить папку"
          class="text-muted-foreground hover:text-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded hover:bg-white/[0.1]"
          @click.stop="emit('editFolder', node.folder)"
        >
          <Pencil class="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          title="Удалить папку"
          aria-label="Удалить папку"
          class="text-muted-foreground inline-flex size-6 cursor-pointer items-center justify-center rounded hover:bg-red-500/15 hover:text-red-400"
          @click.stop="emit('deleteFolder', node.folder)"
        >
          <Trash2 class="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div v-if="hasChildren && isExpanded" class="mt-0.5 flex flex-col gap-0.5">
      <PrintFolderTreeNode
        v-for="child in node.children"
        :key="child.folder.id"
        :node="child"
        :selected-folder-id="selectedFolderId"
        :expanded-ids="expandedIds"
        :depth="depth + 1"
        :is-admin="isAdmin"
        @select="emit('select', $event)"
        @prefetch="emit('prefetch', $event)"
        @toggle-expand="emit('toggleExpand', $event)"
        @create-child="emit('createChild', $event)"
        @edit-folder="emit('editFolder', $event)"
        @delete-folder="emit('deleteFolder', $event)"
      />
    </div>
  </div>
</template>
