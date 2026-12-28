<script setup lang="ts">
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Trash2,
} from '@lucide/vue'
import { computed, ref } from 'vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { PrintFolderNode } from '@/composables/print-tree'
import type { PrintFolderDto } from '@/lib/api'

const props = defineProps<{
  node: PrintFolderNode
  siblingIndex: number
  siblingCount: number
  selectedFolderId: string | undefined
  expandedIds: ReadonlySet<string>
  depth: number
  collapsed?: boolean
  isAdmin: boolean
}>()

const emit = defineEmits<{
  select: [folderId: string]
  prefetch: [folderId: string]
  toggleExpand: [folderId: string]
  createChild: [parentId: string]
  editFolder: [folder: PrintFolderDto]
  moveFolder: [folder: PrintFolderDto, direction: -1 | 1]
  deleteFolder: [folder: PrintFolderDto]
}>()

const isMenuOpen = ref(false)

const hasChildren = computed(() => props.node.children.length > 0)
const isExpanded = computed(() => props.expandedIds.has(props.node.folder.id))
const isSelected = computed(() => props.selectedFolderId === props.node.folder.id)

function runMenuAction(fn: () => void) {
  isMenuOpen.value = false
  fn()
}
</script>

<template>
  <div v-if="collapsed">
    <Tooltip :delay-duration="100">
      <TooltipTrigger as-child>
        <button
          type="button"
          :aria-label="`${node.folder.name} (${node.totalPrintCount})`"
          :aria-current="isSelected ? 'page' : undefined"
          class="flex h-9 w-full cursor-pointer items-center justify-center rounded-md transition-colors"
          :class="
            isSelected
              ? 'text-foreground bg-white/12 hover:bg-white/15'
              : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
          "
          @mouseenter="emit('prefetch', node.folder.id)"
          @focusin="emit('prefetch', node.folder.id)"
          @click="emit('select', node.folder.id)"
        >
          <FolderOpen v-if="isSelected" class="size-4 shrink-0 text-sky-400" aria-hidden="true" />
          <Folder v-else class="size-4 shrink-0" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">
        {{ node.folder.name }} · {{ node.totalPrintCount }}
      </TooltipContent>
    </Tooltip>
  </div>

  <div v-else>
    <div
      class="group flex items-center gap-1 rounded-md pr-1.5 transition-colors"
      :class="
        isSelected
          ? 'text-foreground bg-white/12 font-medium hover:bg-white/15'
          : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]'
      "
      :style="{ paddingLeft: `${depth * 12 + 10}px` }"
    >
      <button
        type="button"
        :aria-current="isSelected ? 'page' : undefined"
        class="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-1.5 text-left text-sm"
        @mouseenter="emit('prefetch', node.folder.id)"
        @focusin="emit('prefetch', node.folder.id)"
        @click="emit('select', node.folder.id)"
      >
        <FolderOpen
          v-if="isSelected || (hasChildren && isExpanded)"
          class="size-4 shrink-0 transition-colors"
          :class="isSelected ? 'text-sky-400' : ''"
          aria-hidden="true"
        />
        <Folder v-else class="size-4 shrink-0" aria-hidden="true" />
        <span class="truncate">{{ node.folder.name }}</span>
      </button>

      <div class="flex shrink-0 items-center gap-0.5">
        <button
          v-if="hasChildren"
          type="button"
          :aria-expanded="isExpanded"
          :aria-label="`${isExpanded ? 'Свернуть' : 'Развернуть'} папку «${node.folder.name}»`"
          class="text-muted-foreground hover:text-foreground inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/[0.08]"
          @click.stop="emit('toggleExpand', node.folder.id)"
        >
          <ChevronDown v-if="isExpanded" class="size-3.5" aria-hidden="true" />
          <ChevronRight v-else class="size-3.5" aria-hidden="true" />
        </button>

        <span
          class="shrink-0 px-1 text-xs tabular-nums"
          :class="isSelected ? 'text-foreground/85' : 'text-muted-foreground/75'"
        >
          {{ node.totalPrintCount }}
        </span>

        <Popover v-if="isAdmin" v-model:open="isMenuOpen">
          <PopoverTrigger as-child>
            <button
              type="button"
              :title="`Действия с папкой «${node.folder.name}»`"
              :aria-label="`Действия с папкой «${node.folder.name}»`"
              class="text-muted-foreground hover:text-foreground inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-white/[0.08] focus-visible:opacity-100"
              :class="isMenuOpen ? 'text-foreground bg-white/[0.08] opacity-100' : ''"
              @click.stop
            >
              <MoreHorizontal class="size-3.5" aria-hidden="true" />
            </button>
          </PopoverTrigger>

          <PopoverContent align="end" :side-offset="4" class="w-48 p-1">
            <div class="flex flex-col gap-0.5 text-xs">
              <button
                type="button"
                class="text-foreground flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.08]"
                @click="runMenuAction(() => emit('createChild', node.folder.id))"
              >
                <FolderPlus class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
                <span>Создать подпапку</span>
              </button>

              <button
                type="button"
                class="text-foreground flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.08]"
                @click="runMenuAction(() => emit('editFolder', node.folder))"
              >
                <Pencil class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
                <span>Переименовать</span>
              </button>

              <button
                v-if="siblingIndex > 0"
                type="button"
                class="text-foreground flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.08]"
                @click="runMenuAction(() => emit('moveFolder', node.folder, -1))"
              >
                <ArrowUp class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
                <span>Сдвинуть выше</span>
              </button>

              <button
                v-if="siblingIndex < siblingCount - 1"
                type="button"
                class="text-foreground flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.08]"
                @click="runMenuAction(() => emit('moveFolder', node.folder, 1))"
              >
                <ArrowDown class="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
                <span>Сдвинуть ниже</span>
              </button>

              <Separator class="my-1" />

              <button
                type="button"
                class="text-destructive hover:bg-destructive/10 flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left transition-colors"
                @click="runMenuAction(() => emit('deleteFolder', node.folder))"
              >
                <Trash2 class="size-3.5 shrink-0" aria-hidden="true" />
                <span>Удалить папку</span>
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </div>

    <div v-if="hasChildren && isExpanded" class="mt-0.5 flex flex-col gap-0.5">
      <PrintsSidebarTreeNode
        v-for="(child, idx) in node.children"
        :key="child.folder.id"
        :node="child"
        :sibling-index="idx"
        :sibling-count="node.children.length"
        :selected-folder-id="selectedFolderId"
        :expanded-ids="expandedIds"
        :depth="depth + 1"
        :is-admin="isAdmin"
        @select="emit('select', $event)"
        @prefetch="emit('prefetch', $event)"
        @toggle-expand="emit('toggleExpand', $event)"
        @create-child="emit('createChild', $event)"
        @edit-folder="emit('editFolder', $event)"
        @move-folder="(target, dir) => emit('moveFolder', target, dir)"
        @delete-folder="emit('deleteFolder', $event)"
      />
    </div>
  </div>
</template>
