import type { PrintFileDto, PrintFolderDto } from '@/lib/api'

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
  return folders.filter((folder) => folder.parentId === parentId)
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
