import { expect, it } from 'bun:test'
import { DrizzlePrintRepository } from '@backend/modules/print/repositories/drizzle-print.repository'
import { ConflictError } from '@backend/utils/errors'
import { setupIntegrationSuite } from './helpers/suite'
import type { DrizzleService } from '@backend/database/drizzle.service'

setupIntegrationSuite('Print repository (integration)', ({ db }) => {
  const repository = new DrizzlePrintRepository({ db } as unknown as DrizzleService)

  it('enforces unique slugs within root and within the same parent, while allowing duplicates across different parents', async () => {
    const rootA = await repository.createFolder({
      id: 'f-root-a',
      parentId: null,
      name: 'Органайзеры',
      slug: 'organayzery',
      sortOrder: 0,
    })

    await expect(
      repository.createFolder({
        id: 'f-root-dup',
        parentId: null,
        name: 'Органайзеры 2',
        slug: 'organayzery',
        sortOrder: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictError)

    const rootB = await repository.createFolder({
      id: 'f-root-b',
      parentId: null,
      name: 'Декор',
      slug: 'dekor',
      sortOrder: 1,
    })

    // Одинаковый slug внутри разных родителей разрешён.
    await repository.createFolder({
      id: 'f-child-a',
      parentId: rootA.id,
      name: 'Мелкое',
      slug: 'melkoe',
      sortOrder: 0,
    })
    await repository.createFolder({
      id: 'f-child-b',
      parentId: rootB.id,
      name: 'Мелкое',
      slug: 'melkoe',
      sortOrder: 0,
    })

    // А внутри одного родителя — конфликт.
    await expect(
      repository.createFolder({
        id: 'f-child-a-dup',
        parentId: rootA.id,
        name: 'Мелкое дубль',
        slug: 'melkoe',
        sortOrder: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('blocks deleting non-empty folders via ON DELETE RESTRICT', async () => {
    const folder = await repository.createFolder({
      id: 'f-parent',
      parentId: null,
      name: 'Инструменты',
      slug: 'instrumenty',
      sortOrder: 0,
    })

    await repository.createPrint({
      id: 'p-1',
      folderId: folder.id,
      title: 'Держатель отвёрток',
      description: null,
      sourceUrl: null,
    })

    expect(await repository.countFolderChildren(folder.id)).toEqual({ subfolders: 0, prints: 1 })
    await expect(repository.deleteFolder(folder.id)).rejects.toBeInstanceOf(ConflictError)
  })

  it('hydrates covers in sortOrder, files, supports Cyrillic search, and cascades on deletePrint', async () => {
    const folder = await repository.createFolder({
      id: 'f-1',
      parentId: null,
      name: 'Стол',
      slug: 'stol',
      sortOrder: 0,
    })

    const p1 = await repository.createPrint({
      id: 'p-1',
      folderId: folder.id,
      title: 'Подставка для наушников',
      description: 'Печать из PETG без поддержек',
      sourceUrl: 'https://makerworld.com/en/models/1',
    })
    await repository.createPrint({
      id: 'p-root',
      folderId: null,
      title: 'Коробка в корне',
      description: null,
      sourceUrl: null,
    })

    const c1 = await repository.addCover({
      id: 'c-1',
      printId: p1.id,
      storageKey: 'prints/covers/p-1/c-1.webp',
    })
    const c2 = await repository.addCover({
      id: 'c-2',
      printId: p1.id,
      storageKey: 'prints/covers/p-1/c-2.webp',
    })
    expect([c1.sortOrder, c2.sortOrder]).toEqual([0, 1])

    const reordered = await repository.reorderCovers(p1.id, [c2.id, c1.id])
    expect(reordered.map((c) => c.id)).toEqual([c2.id, c1.id])

    await repository.addFile({
      id: 'file-1',
      printId: p1.id,
      storageKey: 'prints/files/p-1/file-1.3mf',
      fileName: 'stand.3mf',
      ext: '3mf',
      sizeBytes: 2048,
    })

    // Регистронезависимый поиск по кириллице и описанию.
    const foundByDesc = await repository.findPrints({ search: 'petg' })
    expect(foundByDesc.map((item) => item.id)).toEqual([p1.id])
    expect(foundByDesc[0]?.covers.map((c) => c.id)).toEqual([c2.id, c1.id])
    expect(foundByDesc[0]?.files).toHaveLength(1)

    const rootOnly = await repository.findPrints({ rootOnly: true })
    expect(rootOnly.map((item) => item.id)).toEqual(['p-root'])

    const folders = await repository.findAllFolders()
    expect(folders[0]?.printCount).toBe(1)

    const deleted = await repository.deletePrint(p1.id)
    expect(deleted.deleted).toBe(true)
    expect(deleted.storageKeys.sort()).toEqual([
      'prints/covers/p-1/c-1.webp',
      'prints/covers/p-1/c-2.webp',
      'prints/files/p-1/file-1.3mf',
    ])
    expect(await repository.findCoverById(c1.id)).toBeNull()
    expect(await repository.findFileById('file-1')).toBeNull()
  })
})
