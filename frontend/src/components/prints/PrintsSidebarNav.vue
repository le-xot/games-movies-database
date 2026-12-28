<script setup lang="ts">
import { FolderPlus, FolderRoot, Layers } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import PrintsSidebarTreeNode from '@/components/prints/PrintsSidebarTreeNode.vue'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { buildFolderTree, getChildFolders, getFolderBreadcrumbs } from '@/composables/print-tree'
import { prefetchPrintsFolder } from '@/composables/prints-prefetch'
import {
  usePrintsCatalogTotals,
  usePrintsFolders,
  usePrintsMutations,
} from '@/composables/use-prints-data'
import { ROUTER_PATHS } from '@/router/router-paths'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'
import { usePrintEditor } from '@/stores/use-print-editor'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import type { PrintFolderDto } from '@/lib/api'

withDefaults(
  defineProps<{
    collapsed?: boolean
  }>(),
  { collapsed: false },
)

const emit = defineEmits<{
  select: []
}>()

const route = useRoute()
const router = useRouter()
const user = useUser()
const confirmDialog = useConfirmDialog()
const printEditor = usePrintEditor()

const { folders } = usePrintsFolders()
const { totalCount, unfiledCount, isInitialLoading: isTotalsLoading } = usePrintsCatalogTotals()
const mutations = usePrintsMutations()

const isAdmin = computed(() => user.isRealAdmin)
const folderTree = computed(() => buildFolderTree(folders.value))

const selectedFolderId = computed<string | undefined>(() => {
  const raw = route.query.folder
  if (typeof raw === 'string' && raw.trim().length > 0) return raw.trim()
  if (Array.isArray(raw) && typeof raw[0] === 'string' && raw[0].trim().length > 0) {
    return raw[0].trim()
  }
  return undefined
})

const currentSearch = computed<string>(() => {
  const raw = route.query.q
  if (typeof raw === 'string') return raw.trim()
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim()
  return ''
})

const showUnfiledEntry = computed(
  () => selectedFolderId.value === 'root' || (isAdmin.value && unfiledCount.value > 0),
)

const activeRealFolderId = computed<string | null>(() => {
  const id = selectedFolderId.value
  if (!id || id === 'root') return null
  return folders.value.some((f) => f.id === id) ? id : null
})

const breadcrumbs = computed(() => getFolderBreadcrumbs(folders.value, activeRealFolderId.value))
const expandedIds = ref<Set<string>>(new Set())

watch(
  breadcrumbs,
  (crumbs) => {
    if (crumbs.length === 0) return
    const next = new Set(expandedIds.value)
    for (const crumb of crumbs) {
      next.add(crumb.id)
    }
    expandedIds.value = next
  },
  { immediate: true },
)

function toggleExpand(folderId: string) {
  const next = new Set(expandedIds.value)
  if (next.has(folderId)) next.delete(folderId)
  else next.add(folderId)
  expandedIds.value = next
}

function prefetchFolder(folderId: string | undefined) {
  void prefetchPrintsFolder({
    folderId,
    includeSubfolders: Boolean(folderId && folderId !== 'root'),
    search: currentSearch.value,
  })
}

async function selectFolder(folderId: string | undefined) {
  if (folderId && folderId !== 'root') {
    const next = new Set(expandedIds.value)
    next.add(folderId)
    expandedIds.value = next
  }

  const query: Record<string, string> = {}
  if (folderId) query.folder = folderId
  if (currentSearch.value) query.q = currentSearch.value

  const samePath = route.path === ROUTER_PATHS.prints
  const sameFolder = selectedFolderId.value === folderId
  const hasOpenPrint = Boolean(route.query.print)

  if (!samePath || !sameFolder || hasOpenPrint || route.query.flat) {
    await router.push({ path: ROUTER_PATHS.prints, query })
  }
  emit('select')
}

async function handleMoveFolder(target: PrintFolderDto, direction: -1 | 1) {
  const siblings = getChildFolders(folders.value, target.parentId)
  const currentIdx = siblings.findIndex((f) => f.id === target.id)
  const swapIdx = currentIdx + direction
  if (currentIdx === -1 || swapIdx < 0 || swapIdx >= siblings.length) return

  const reordered = [...siblings]
  const currentItem = reordered[currentIdx]
  const swappedItem = reordered[swapIdx]
  if (!currentItem || !swappedItem) return
  reordered[currentIdx] = swappedItem
  reordered[swapIdx] = currentItem

  try {
    await Promise.all(
      reordered.map((item, idx) => {
        const nextOrder = idx * 10
        if (item.sortOrder === nextOrder) return Promise.resolve(item)
        return mutations.updateFolder.mutateAsync({
          id: item.id,
          name: item.name,
          parentId: item.parentId,
          sortOrder: nextOrder,
        })
      }),
    )
    toast.success('Порядок папок обновлён')
  } catch (error) {
    toast.error(await parseApiError(error, 'Не удалось изменить порядок папок'))
  }
}

function requestDeleteFolder(folder: PrintFolderDto) {
  confirmDialog.openConfirm({
    title: `Удалить папку «${folder.name}»?`,
    description:
      'Удалить можно только пустую папку. Если внутри есть подпапки или карточки, сначала перемести или удали их.',
    confirmLabel: 'Удалить',
    destructive: true,
    onConfirm: async () => {
      try {
        await mutations.deleteFolder.mutateAsync(folder.id)
        if (selectedFolderId.value === folder.id) {
          await selectFolder(folder.parentId ?? undefined)
        }
        toast.success('Папка удалена')
      } catch (error) {
        toast.error(await parseApiError(error, 'Не удалось удалить папку'))
      }
    },
  })
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-col gap-0.5 px-3">
      <Tooltip :disabled="!collapsed" :delay-duration="100">
        <TooltipTrigger as-child>
          <button
            type="button"
            :aria-current="selectedFolderId === undefined ? 'page' : undefined"
            class="flex h-9 w-full cursor-pointer items-center rounded-md text-sm transition-colors"
            :class="[
              collapsed ? 'justify-center px-0' : 'justify-between gap-2.5 px-2.5',
              selectedFolderId === undefined
                ? 'text-foreground bg-white/12 font-medium hover:bg-white/15'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]',
            ]"
            @mouseenter="prefetchFolder(undefined)"
            @focusin="prefetchFolder(undefined)"
            @click="selectFolder(undefined)"
          >
            <span class="flex min-w-0 items-center gap-2.5">
              <Layers
                class="size-4 shrink-0 transition-colors"
                :class="selectedFolderId === undefined ? 'text-sky-400' : ''"
                aria-hidden="true"
              />
              <span v-if="!collapsed" class="truncate">Все принты</span>
            </span>
            <span
              v-if="!collapsed && !isTotalsLoading"
              class="shrink-0 text-xs tabular-nums"
              :class="
                selectedFolderId === undefined ? 'text-foreground/85' : 'text-muted-foreground/75'
              "
            >
              {{ totalCount }}
            </span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">
          Все принты<template v-if="!isTotalsLoading"> · {{ totalCount }}</template>
        </TooltipContent>
      </Tooltip>

      <Tooltip v-if="showUnfiledEntry" :disabled="!collapsed" :delay-duration="100">
        <TooltipTrigger as-child>
          <button
            type="button"
            :aria-current="selectedFolderId === 'root' ? 'page' : undefined"
            class="flex h-9 w-full cursor-pointer items-center rounded-md text-sm transition-colors"
            :class="[
              collapsed ? 'justify-center px-0' : 'justify-between gap-2.5 px-2.5',
              selectedFolderId === 'root'
                ? 'text-foreground bg-white/12 font-medium hover:bg-white/15'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.06]',
            ]"
            @mouseenter="prefetchFolder('root')"
            @focusin="prefetchFolder('root')"
            @click="selectFolder('root')"
          >
            <span class="flex min-w-0 items-center gap-2.5">
              <FolderRoot
                class="size-4 shrink-0 transition-colors"
                :class="selectedFolderId === 'root' ? 'text-sky-400' : ''"
                aria-hidden="true"
              />
              <span v-if="!collapsed" class="truncate">Без папки</span>
            </span>
            <span
              v-if="!collapsed && !isTotalsLoading"
              class="shrink-0 text-xs tabular-nums"
              :class="
                selectedFolderId === 'root' ? 'text-foreground/85' : 'text-muted-foreground/75'
              "
            >
              {{ unfiledCount }}
            </span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Без папки · {{ unfiledCount }}</TooltipContent>
      </Tooltip>
    </div>

    <Separator v-if="collapsed && folderTree.length > 0" class="mx-3 w-auto" />

    <div v-if="folderTree.length > 0 || isAdmin" class="flex flex-col gap-0.5 px-3">
      <div v-if="!collapsed" class="flex items-center justify-between gap-2 px-2.5 pb-1">
        <p
          class="text-muted-foreground/85 truncate text-[0.6875rem] font-medium tracking-wider uppercase"
        >
          Папки
        </p>
        <Button
          v-if="isAdmin"
          variant="ghost"
          size="icon"
          class="text-muted-foreground hover:text-foreground -mr-1 size-6 hover:bg-white/[0.08]"
          title="Новая папка"
          aria-label="Новая папка"
          @click="printEditor.openCreateFolder(null)"
        >
          <FolderPlus class="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <div
        v-if="!collapsed && folderTree.length === 0 && isAdmin"
        class="text-muted-foreground px-2.5 py-1.5 text-xs"
      >
        Папок пока нет
      </div>

      <PrintsSidebarTreeNode
        v-for="(node, idx) in folderTree"
        :key="node.folder.id"
        :node="node"
        :sibling-index="idx"
        :sibling-count="folderTree.length"
        :selected-folder-id="selectedFolderId"
        :expanded-ids="expandedIds"
        :depth="0"
        :collapsed="collapsed"
        :is-admin="isAdmin"
        @select="selectFolder"
        @prefetch="prefetchFolder"
        @toggle-expand="toggleExpand"
        @create-child="printEditor.openCreateFolder"
        @edit-folder="printEditor.openEditFolder"
        @move-folder="handleMoveFolder"
        @delete-folder="requestDeleteFolder"
      />
    </div>
  </div>
</template>
