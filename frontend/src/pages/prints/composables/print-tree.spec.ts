import { describe, expect, it } from 'bun:test'
import {
  buildFolderTree,
  formatFileSize,
  formatFolderOptions,
  formatSourceHost,
  getChildFolders,
  getDescendantFolderIds,
  getFolderBreadcrumbs,
  getPrintsSectionState,
  summarizePrintFiles,
} from '@/pages/prints/composables/print-tree'
import type { PrintFileDto, PrintFolderDto } from '@/lib/api'

const NOW = '2026-12-28T00:00:00.000Z'

function folder(id: string, parentId: string | null, name: string, printCount = 0): PrintFolderDto {
  return {
    id,
    parentId,
    name,
    slug: id,
    sortOrder: 0,
    printCount,
    createdAt: NOW,
    updatedAt: NOW,
  }
}

const FOLDERS: PrintFolderDto[] = [
  folder('root-1', null, 'Органайзеры', 2),
  folder('child-1', 'root-1', 'Стол', 3),
  folder('leaf-1', 'child-1', 'Кабели', 4),
  folder('root-2', null, 'Декор', 1),
]

describe('print-tree helpers', () => {
  it('builds hierarchical tree with recursive totalPrintCount', () => {
    const tree = buildFolderTree(FOLDERS)
    expect(tree).toHaveLength(2)
    expect(tree[0]?.folder.id).toBe('root-1')
    expect(tree[0]?.totalPrintCount).toBe(9)
    expect(tree[0]?.children[0]?.totalPrintCount).toBe(7)
    expect(tree[0]?.children[0]?.children[0]?.totalPrintCount).toBe(4)
    expect(tree[1]?.totalPrintCount).toBe(1)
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
    expect(state.emptyTitle).toBe('Здесь пока нет карточек')
    expect(state.emptyDescription).toBe('В этой папке и её подпапках пока нет 3D-принтов.')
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
      expect(state.emptyTitle).toBe('Здесь пока нет карточек')
      expect(state.emptyDescription).toBe('В этой папке пока нет 3D-принтов.')
    }
  })

  it('shows collection empty state on all prints even when empty folders exist', () => {
    for (const childFolderCount of [0, 2]) {
      const state = getPrintsSectionState({
        childFolderCount,
        printCount: 0,
        isPrintsLoading: false,
        isFoldersLoading: false,
        hasPrintsError: false,
        hasFoldersError: false,
        hasSearch: false,
        selectedFolderId: undefined,
        includeSubfolders: false,
      })

      expect(state.showPrintsSection).toBe(true)
      expect(state.summary).toBe(childFolderCount > 0 ? '2 папки · 0 принтов' : '0 принтов')
      expect(state.emptyTitle).toBe('Здесь пока нет карточек')
      expect(state.emptyDescription).toBe(
        'Добавьте первую карточку 3D-принта, чтобы начать коллекцию.',
      )
    }
  })

  it('shows search empty state even while folders are loading or errored', () => {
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
    expect(state.emptyTitle).toBe('По вашему запросу ничего не нашлось')
    expect(state.emptyDescription).toBe('Попробуйте другой запрос или очистите фильтр поиска.')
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
