import { pluralRu } from '@/utils/plural-ru'
import type { PrintFileDto, PrintFolderDto } from '@/lib/api'

export const PRINT_FORMS = ['принт', 'принта', 'принтов'] as const
const FOLDER_FORMS = ['папка', 'папки', 'папок'] as const

const FORMAT_HINTS: Record<string, string> = {
  '3mf': 'Готовый проект для слайсера с раскладкой на столе и настройками печати',
  stl: 'Чистая 3D-геометрия модели без настроек печати',
  step: 'Инженерная CAD-модель для точного редактирования',
  stp: 'Инженерная CAD-модель для точного редактирования',
  obj: 'Полигональная 3D-модель',
  gcode: 'Готовый управляющий код для конкретного принтера',
  zip: 'Архив с исходниками или набором деталей',
}

export interface PrintsSectionStateInput {
  childFolderCount: number
  printCount: number
  isPrintsLoading: boolean
  isFoldersLoading: boolean
  hasPrintsError: boolean
  hasFoldersError: boolean
  hasSearch: boolean
  selectedFolderId: string | undefined
  includeSubfolders: boolean
  isAdmin?: boolean
}

export interface PrintsSectionState {
  summary: string
  showPrintsSection: boolean
  emptyTitle: string
  emptyDescription: string
}

export interface PrintFolderNode {
  folder: PrintFolderDto
  children: PrintFolderNode[]
  /** Суммарное количество карточек в этой папке и во всех её подпапках. */
  totalPrintCount: number
}

export interface FolderSelectOption {
  id: string
  label: string
  depth: number
}

export interface PrintFilesSummary {
  count: number
  totalBytes: number
  primaryExt: string | null
  exts: string[]
}

export function buildFolderTree(folders: readonly PrintFolderDto[]): PrintFolderNode[] {
  const byParent = new Map<string | null, PrintFolderDto[]>()
  const knownIds = new Set(folders.map((folder) => folder.id))

  for (const folder of folders) {
    const key = folder.parentId !== null && knownIds.has(folder.parentId) ? folder.parentId : null
    const list = byParent.get(key) ?? []
    list.push(folder)
    byParent.set(key, list)
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ru'))
  }

  const visited = new Set<string>()

  function buildLevel(parentId: string | null): PrintFolderNode[] {
    const items = byParent.get(parentId) ?? []
    const nodes: PrintFolderNode[] = []

    for (const folder of items) {
      if (visited.has(folder.id)) continue
      visited.add(folder.id)

      const children = buildLevel(folder.id)
      const nestedCount = children.reduce((sum, child) => sum + child.totalPrintCount, 0)
      nodes.push({
        folder,
        children,
        totalPrintCount: folder.printCount + nestedCount,
      })
    }

    return nodes
  }

  return buildLevel(null)
}

export function getFolderBreadcrumbs(
  folders: readonly PrintFolderDto[],
  folderId: string | null,
): PrintFolderDto[] {
  if (!folderId) return []

  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const chain: PrintFolderDto[] = []
  const visited = new Set<string>()
  let cursor: string | null = folderId

  while (cursor !== null && !visited.has(cursor)) {
    visited.add(cursor)
    const folder = byId.get(cursor)
    if (!folder) break
    chain.push(folder)
    cursor = folder.parentId
  }

  return chain.reverse()
}

export function getChildFolders(
  folders: readonly PrintFolderDto[],
  parentId: string | null,
): PrintFolderDto[] {
  return folders
    .filter((folder) => folder.parentId === parentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ru'))
}

export function getNextSiblingSortOrder(
  folders: readonly PrintFolderDto[],
  parentId: string | null,
): number {
  const siblings = folders.filter((folder) => folder.parentId === parentId)
  if (siblings.length === 0) return 0
  const maxOrder = Math.max(...siblings.map((folder) => folder.sortOrder))
  return Math.min(100_000, maxOrder + 10)
}

export function getDescendantFolderIds(
  folders: readonly PrintFolderDto[],
  folderId: string,
): Set<string> {
  const childrenByParent = new Map<string, string[]>()
  for (const folder of folders) {
    if (folder.parentId === null) continue
    const list = childrenByParent.get(folder.parentId) ?? []
    list.push(folder.id)
    childrenByParent.set(folder.parentId, list)
  }

  const result = new Set<string>([folderId])
  const queue = [folderId]
  while (queue.length > 0) {
    const current = queue.shift()
    if (!current) continue
    for (const childId of childrenByParent.get(current) ?? []) {
      if (result.has(childId)) continue
      result.add(childId)
      queue.push(childId)
    }
  }

  return result
}

export function formatFolderOptions(
  folders: readonly PrintFolderDto[],
  excludeIds?: ReadonlySet<string>,
): FolderSelectOption[] {
  const tree = buildFolderTree(folders)
  const options: FolderSelectOption[] = []

  function walk(nodes: readonly PrintFolderNode[], depth: number) {
    for (const node of nodes) {
      if (excludeIds?.has(node.folder.id)) continue
      options.push({
        id: node.folder.id,
        label: node.folder.name,
        depth,
      })
      walk(node.children, depth + 1)
    }
  }

  walk(tree, 0)
  return options
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б'
  if (bytes < 1024) return `${Math.round(bytes)} Б`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} КБ`
  const mb = kb / 1024
  if (mb < 1024) return `${mb < 10 ? mb.toFixed(2) : mb.toFixed(1)} МБ`
  const gb = mb / 1024
  return `${gb.toFixed(2)} ГБ`
}

/**
 * Убирает дублирующийся суффикс `.ext` из отображаемого имени файла (расширение
 * уже вынесено на бейдж `.3MF`/`.STL`), сохраняя важные хвосты вроде `— Стол 1`.
 */
export function formatBuildFileLabel(fileName: string, ext: string): string {
  const trimmedName = fileName.trim()
  const cleanExt = ext.trim().replace(/^\./, '').toLowerCase()
  if (!trimmedName || !cleanExt) return trimmedName

  const suffix = `.${cleanExt}`
  if (trimmedName.length > suffix.length && trimmedName.toLowerCase().endsWith(suffix)) {
    return trimmedName.slice(0, -suffix.length)
  }

  return trimmedName
}

export function getBuildFileFormatHint(ext: string): string {
  const cleanExt = ext.trim().replace(/^\./, '').toLowerCase()
  return FORMAT_HINTS[cleanExt] ?? `Файл формата .${cleanExt.toUpperCase()}`
}

export function summarizePrintFiles(files: readonly PrintFileDto[]): PrintFilesSummary {
  const exts: string[] = []
  let totalBytes = 0

  for (const file of files) {
    totalBytes += file.sizeBytes
    const upper = file.ext.toUpperCase()
    if (!exts.includes(upper)) exts.push(upper)
  }

  return {
    count: files.length,
    totalBytes,
    primaryExt: exts[0] ?? null,
    exts,
  }
}

export function formatSourceHost(sourceUrl: string): string {
  try {
    return new URL(sourceUrl).hostname.replace(/^www\./, '')
  } catch {
    return sourceUrl
  }
}

export function getPrintsSectionState(input: PrintsSectionStateInput): PrintsSectionState {
  const isFilesystemMode = input.selectedFolderId !== undefined && !input.includeSubfolders
  const canShowEmptyPrints =
    !input.hasPrintsError &&
    (input.hasSearch ||
      !isFilesystemMode ||
      (input.childFolderCount === 0 && !input.isFoldersLoading && !input.hasFoldersError))

  const parts: string[] = []
  if (input.childFolderCount > 0) {
    parts.push(`${input.childFolderCount} ${pluralRu(input.childFolderCount, FOLDER_FORMS)}`)
  }
  if (!input.isPrintsLoading && (input.printCount > 0 || canShowEmptyPrints)) {
    parts.push(`${input.printCount} ${pluralRu(input.printCount, PRINT_FORMS)}`)
  }

  const showPrintsSection = !input.isPrintsLoading && (input.printCount > 0 || canShowEmptyPrints)

  const emptyTitle = input.hasSearch ? 'Ничего не нашлось' : 'Здесь пока пусто'

  const emptyDescription = input.hasSearch
    ? 'Попробуй изменить запрос или сбросить поиск'
    : input.selectedFolderId === undefined
      ? input.isAdmin
        ? 'Добавь первую карточку 3D-принта, чтобы начать коллекцию'
        : 'В этом разделе пока нет 3D-принтов'
      : input.includeSubfolders && input.childFolderCount > 0
        ? 'В этой папке и её подпапках пока нет 3D-принтов'
        : 'В этой папке пока нет 3D-принтов'

  return {
    summary: parts.join(' · '),
    showPrintsSection,
    emptyTitle,
    emptyDescription,
  }
}
