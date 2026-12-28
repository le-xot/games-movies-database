import { describe, expect, it } from 'bun:test'
import {
  buildFolderTree,
  formatBuildFileLabel,
  formatFileSize,
  formatFolderOptions,
  formatSourceHost,
  getBuildFileFormatHint,
  getChildFolders,
  getDescendantFolderIds,
  getFolderBreadcrumbs,
  getNextSiblingSortOrder,
  getPrintsSectionState,
  summarizePrintFiles,
} from '@/composables/print-tree'
import type { PrintFileDto, PrintFolderDto } from '@/lib/api'

const NOW = '2026-12-28T00:00:00.000Z'

function folder(
  id: string,
  parentId: string | null,
  name: string,
  printCount = 0,
  sortOrder = 0,
): PrintFolderDto {
  return {
    id,
    parentId,
    name,
    slug: id,
    sortOrder,
    printCount,
    createdAt: NOW,
    updatedAt: NOW,
  }
}

const FOLDERS: PrintFolderDto[] = [
  folder('root-1', null, 'Органайзеры', 2, 0),
  folder('child-1', 'root-1', 'Стол', 3, 0),
  folder('leaf-1', 'child-1', 'Кабели', 4, 0),
  folder('root-2', null, 'Декор', 1, 10),
]

describe('print-tree helpers', () => {
  it('builds hierarchical tree with recursive totalPrintCount and sortOrder ordering', () => {
    const unordered = [folder('b', null, 'Б', 1, 20), folder('a', null, 'А', 2, 10)]
    const sortedTree = buildFolderTree(unordered)
    expect(sortedTree.map((n) => n.folder.id)).toEqual(['a', 'b'])

    const tree = buildFolderTree(FOLDERS)
    expect(tree).toHaveLength(2)
    expect(tree[0]?.folder.id).toBe('root-1')
    expect(tree[0]?.totalPrintCount).toBe(9)
    expect(tree[0]?.children[0]?.totalPrintCount).toBe(7)
    expect(tree[0]?.children[0]?.children[0]?.totalPrintCount).toBe(4)
    expect(tree[1]?.totalPrintCount).toBe(1)
  })

  it('computes next sibling sortOrder automatically', () => {
    expect(getNextSiblingSortOrder([], null)).toBe(0)
    expect(getNextSiblingSortOrder(FOLDERS, null)).toBe(20)
    expect(getNextSiblingSortOrder(FOLDERS, 'root-1')).toBe(10)
  })

  it('builds breadcrumbs from root to target folder', () => {
    expect(getFolderBreadcrumbs(FOLDERS, null)).toEqual([])
    expect(getFolderBreadcrumbs(FOLDERS, 'leaf-1').map((f) => f.id)).toEqual([
      'root-1',
      'child-1',
      'leaf-1',
    ])
  })

  it('returns direct children and full descendant set', () => {
    expect(getChildFolders(FOLDERS, null).map((f) => f.id)).toEqual(['root-1', 'root-2'])
    expect(getChildFolders(FOLDERS, 'root-1').map((f) => f.id)).toEqual(['child-1'])
    expect([...getDescendantFolderIds(FOLDERS, 'root-1')].sort()).toEqual([
      'child-1',
      'leaf-1',
      'root-1',
    ])
  })

  it('formats flat folder select options and excludes target subtree', () => {
    const all = formatFolderOptions(FOLDERS)
    expect(all.map((o) => `${o.depth}:${o.id}`)).toEqual([
      '0:root-1',
      '1:child-1',
      '2:leaf-1',
      '0:root-2',
    ])

    const excluded = getDescendantFolderIds(FOLDERS, 'child-1')
    const filtered = formatFolderOptions(FOLDERS, excluded)
    expect(filtered.map((o) => o.id)).toEqual(['root-1', 'root-2'])
  })

  it('strips redundant file extension while keeping plate suffixes and explains formats', () => {
    expect(formatBuildFileLabel('Моталка для пряжи 150% — Стол 1.3mf', '3mf')).toBe(
      'Моталка для пряжи 150% — Стол 1',
    )
    expect(formatBuildFileLabel('Штангенциркуль - бегунок v2.3MF', '.3mf')).toBe(
      'Штангенциркуль - бегунок v2',
    )
    expect(formatBuildFileLabel('.3mf', '3mf')).toBe('.3mf')
    expect(getBuildFileFormatHint('3mf')).toContain('слайсера')
    expect(getBuildFileFormatHint('stl')).toContain('геометрия')
  })

  it('formats file sizes, file summaries, and source hosts', () => {
    expect(formatFileSize(0)).toBe('0 Б')
    expect(formatFileSize(512)).toBe('512 Б')
    expect(formatFileSize(2048)).toBe('2.0 КБ')
    expect(formatFileSize(3 * 1024 * 1024)).toBe('3.00 МБ')

    const files: PrintFileDto[] = [
      {
        id: 'f1',
        printId: 'p1',
        fileName: 'part1.3mf',
        ext: '3mf',
        sizeBytes: 1000,
        downloadUrl: '/api/prints/files/f1/download',
        createdAt: NOW,
      },
      {
        id: 'f2',
        printId: 'p1',
        fileName: 'part2.stl',
        ext: 'stl',
        sizeBytes: 2500,
        downloadUrl: '/api/prints/files/f2/download',
        createdAt: NOW,
      },
    ]

    expect(summarizePrintFiles(files)).toEqual({
      count: 2,
      totalBytes: 3500,
      primaryExt: '3MF',
      exts: ['3MF', 'STL'],
    })
    expect(formatSourceHost('https://www.makerworld.com/en/models/123')).toBe('makerworld.com')
  })

  it('hides empty prints section and 0 prints summary in filesystem mode when folder or root has subfolders', () => {
    for (const selectedFolderId of ['root-1', 'root'] as const) {
      const state = getPrintsSectionState({
        childFolderCount: 2,
        printCount: 0,
        isPrintsLoading: false,
        isFoldersLoading: false,
        hasPrintsError: false,
        hasFoldersError: false,
        hasSearch: false,
        selectedFolderId,
        includeSubfolders: false,
      })

      expect(state.showPrintsSection).toBe(false)
      expect(state.summary).toBe('2 папки')
    }
  })

  it('shows prints section and combined summary when folder has both subfolders and prints', () => {
    const state = getPrintsSectionState({
      childFolderCount: 2,
      printCount: 3,
      isPrintsLoading: false,
      isFoldersLoading: false,
      hasPrintsError: false,
      hasFoldersError: false,
      hasSearch: false,
      selectedFolderId: 'root-1',
      includeSubfolders: false,
    })

    expect(state.showPrintsSection).toBe(true)
    expect(state.summary).toBe('2 папки · 3 принта')
  })

  it('shows recursive empty state and 0 prints when includeSubfolders is on and all subfolders are empty', () => {
    const state = getPrintsSectionState({
      childFolderCount: 2,
      printCount: 0,
      isPrintsLoading: false,
      isFoldersLoading: false,
      hasPrintsError: false,
      hasFoldersError: false,
      hasSearch: false,
      selectedFolderId: 'root-1',
      includeSubfolders: true,
    })

    expect(state.showPrintsSection).toBe(true)
    expect(state.summary).toBe('2 папки · 0 принтов')
    expect(state.emptyTitle).toBe('Здесь пока пусто')
    expect(state.emptyDescription).toBe('В этой папке и её подпапках пока нет 3D-принтов')
  })

  it('shows leaf-folder empty state without subfolder hint when folder has no subfolders or prints', () => {
    for (const includeSubfolders of [false, true]) {
      const state = getPrintsSectionState({
        childFolderCount: 0,
        printCount: 0,
        isPrintsLoading: false,
        isFoldersLoading: false,
        hasPrintsError: false,
        hasFoldersError: false,
        hasSearch: false,
        selectedFolderId: 'leaf-1',
        includeSubfolders,
      })

      expect(state.showPrintsSection).toBe(true)
      expect(state.summary).toBe('0 принтов')
      expect(state.emptyTitle).toBe('Здесь пока пусто')
      expect(state.emptyDescription).toBe('В этой папке пока нет 3D-принтов')
    }
  })

  it('separates guest and admin empty-collection copy on all prints', () => {
    const guestState = getPrintsSectionState({
      childFolderCount: 0,
      printCount: 0,
      isPrintsLoading: false,
      isFoldersLoading: false,
      hasPrintsError: false,
      hasFoldersError: false,
      hasSearch: false,
      selectedFolderId: undefined,
      includeSubfolders: false,
      isAdmin: false,
    })
    expect(guestState.emptyDescription).toBe('В этом разделе пока нет 3D-принтов')

    const adminState = getPrintsSectionState({
      childFolderCount: 2,
      printCount: 0,
      isPrintsLoading: false,
      isFoldersLoading: false,
      hasPrintsError: false,
      hasFoldersError: false,
      hasSearch: false,
      selectedFolderId: undefined,
      includeSubfolders: false,
      isAdmin: true,
    })
    expect(adminState.showPrintsSection).toBe(true)
    expect(adminState.summary).toBe('2 папки · 0 принтов')
    expect(adminState.emptyDescription).toBe(
      'Добавь первую карточку 3D-принта, чтобы начать коллекцию',
    )
  })

  it('shows search empty state in informal site voice even while folders are loading or errored', () => {
    const state = getPrintsSectionState({
      childFolderCount: 0,
      printCount: 0,
      isPrintsLoading: false,
      isFoldersLoading: true,
      hasPrintsError: false,
      hasFoldersError: true,
      hasSearch: true,
      selectedFolderId: 'root-1',
      includeSubfolders: false,
    })

    expect(state.showPrintsSection).toBe(true)
    expect(state.summary).toBe('0 принтов')
    expect(state.emptyTitle).toBe('Ничего не нашлось')
    expect(state.emptyDescription).toBe('Попробуй изменить запрос или сбросить поиск')
  })

  it('handles loading and error states without flashing false empty state or 0 prints', () => {
    const printsLoading = getPrintsSectionState({
      childFolderCount: 2,
      printCount: 0,
      isPrintsLoading: true,
      isFoldersLoading: false,
      hasPrintsError: false,
      hasFoldersError: false,
      hasSearch: false,
      selectedFolderId: 'root-1',
      includeSubfolders: false,
    })
    expect(printsLoading.showPrintsSection).toBe(false)
    expect(printsLoading.summary).toBe('2 папки')

    const foldersStillLoading = getPrintsSectionState({
      childFolderCount: 0,
      printCount: 0,
      isPrintsLoading: false,
      isFoldersLoading: true,
      hasPrintsError: false,
      hasFoldersError: false,
      hasSearch: false,
      selectedFolderId: 'root-1',
      includeSubfolders: false,
    })
    expect(foldersStillLoading.showPrintsSection).toBe(false)
    expect(foldersStillLoading.summary).toBe('')

    const printsErrored = getPrintsSectionState({
      childFolderCount: 0,
      printCount: 0,
      isPrintsLoading: false,
      isFoldersLoading: false,
      hasPrintsError: true,
      hasFoldersError: false,
      hasSearch: false,
      selectedFolderId: 'leaf-1',
      includeSubfolders: false,
    })
    expect(printsErrored.showPrintsSection).toBe(false)
    expect(printsErrored.summary).toBe('')

    const foldersErroredWithPrints = getPrintsSectionState({
      childFolderCount: 0,
      printCount: 3,
      isPrintsLoading: false,
      isFoldersLoading: false,
      hasPrintsError: false,
      hasFoldersError: true,
      hasSearch: false,
      selectedFolderId: undefined,
      includeSubfolders: false,
    })
    expect(foldersErroredWithPrints.showPrintsSection).toBe(true)
    expect(foldersErroredWithPrints.summary).toBe('3 принта')
  })
})
