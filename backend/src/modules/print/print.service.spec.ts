import { describe, expect, it, mock } from 'bun:test'
import {
  buildContentDisposition,
  extractFileExt,
  getBuildFileMimeType,
  PRINT_MAX_FILE_BYTES,
  sanitizeFileName,
  slugifyFolderName,
} from '@backend/modules/print/print-constants'
import { PrintService } from '@backend/modules/print/print.service'
import { BadRequestError, ConflictError, NotFoundError } from '@backend/utils/errors'
import type {
  PrintCover,
  PrintCoverRow,
  PrintFile,
  PrintFileRow,
  PrintFolder,
  PrintItem,
} from '@backend/modules/print/print.types'
import type { DrizzlePrintRepository } from '@backend/modules/print/repositories/drizzle-print.repository'
import type { S3Service } from '@backend/modules/s3/s3.service'

const NOW = '2026-12-28T00:00:00.000Z'

// Минимальный валидный 1x1 PNG для реального прогона через Bun.Image -> WebP.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
)

function makeFolder(overrides: Partial<PrintFolder> = {}): PrintFolder {
  return {
    id: 'folder-1',
    parentId: null,
    name: 'Органайзеры',
    slug: 'organayzery',
    sortOrder: 0,
    printCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makePrint(overrides: Partial<PrintItem> = {}): PrintItem {
  return {
    id: 'print-1',
    folderId: null,
    title: 'Держатель наушников',
    description: 'PLA, 15% заполнение',
    sourceUrl: 'https://makerworld.com/en/models/123',
    covers: [],
    files: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makeDeps(repoOverrides: Partial<DrizzlePrintRepository> = {}) {
  const uploads: Array<{ key: string; buffer: Buffer; bucket: string; contentType: string }> = []
  const deletedKeys: string[] = []
  const storedObjects = new Map<string, Buffer>()

  const s3 = {
    uploadFile: mock(async (key: string, buffer: Buffer, bucket: string, contentType: string) => {
      uploads.push({ key, buffer, bucket, contentType })
      storedObjects.set(key, buffer)
    }),
    deleteFile: mock(async (key: string) => {
      deletedKeys.push(key)
      storedObjects.delete(key)
    }),
    getFileBytes: mock(async (key: string) => storedObjects.get(key) ?? null),
    getFileStream: mock(async (key: string) => {
      const buf = storedObjects.get(key)
      if (!buf) return null
      return new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
          controller.close()
        },
      })
    }),
    fileExists: mock(async (key: string) => storedObjects.has(key)),
  } as unknown as S3Service

  const repo = {
    findAllFolders: mock(async () => []),
    findFolderById: mock(async () => null),
    createFolder: mock(async (data) =>
      makeFolder({
        id: data.id,
        parentId: data.parentId,
        name: data.name,
        slug: data.slug,
        sortOrder: data.sortOrder,
      }),
    ),
    updateFolder: mock(async () => null),
    countFolderChildren: mock(async () => ({ subfolders: 0, prints: 0 })),
    deleteFolder: mock(async () => true),
    findPrints: mock(async () => []),
    findPrintById: mock(async () => null),
    createPrint: mock(async (data) =>
      makePrint({
        id: data.id,
        folderId: data.folderId,
        title: data.title,
        description: data.description,
        sourceUrl: data.sourceUrl,
      }),
    ),
    updatePrint: mock(async () => null),
    deletePrint: mock(async () => ({ deleted: true, storageKeys: [] })),
    findCoversByPrintId: mock(async () => []),
    findCoverById: mock(async () => null),
    addCover: mock(async (data): Promise<PrintCover> => ({
      id: data.id,
      printId: data.printId,
      url: `/api/prints/covers/${data.id}`,
      sortOrder: 0,
      createdAt: NOW,
    })),
    reorderCovers: mock(async () => []),
    deleteCover: mock(async () => null),
    findFileById: mock(async () => null),
    addFile: mock(async (data): Promise<PrintFile> => ({
      id: data.id,
      printId: data.printId,
      fileName: data.fileName,
      ext: data.ext,
      sizeBytes: data.sizeBytes,
      downloadUrl: `/api/prints/files/${data.id}/download`,
      createdAt: NOW,
    })),
    deleteFile: mock(async () => null),
    ...repoOverrides,
  } as unknown as DrizzlePrintRepository

  const service = new PrintService(repo, s3, { bucket: 'gmd' })

  return { service, repo, s3, uploads, deletedKeys, storedObjects }
}

describe('print constants & helpers', () => {
  it('slugifies Cyrillic and Latin names with deterministic fallback for symbols', () => {
    expect(slugifyFolderName('Органайзеры для стола')).toBe('organayzery-dlya-stola')
    expect(slugifyFolderName('  Bambu Lab A1!  ')).toBe('bambu-lab-a1')
    expect(slugifyFolderName('!!!')).toMatch(/^folder-[0-9a-f]{8}$/)
  })

  it('sanitizes filenames, extracts extensions, and builds safe Content-Disposition', () => {
    expect(sanitizeFileName('../../evil/box "v2".3mf')).toBe('box _v2_.3mf')
    expect(extractFileExt('stand.3MF')).toBe('3mf')
    expect(extractFileExt('README')).toBeNull()
    expect(getBuildFileMimeType('3mf')).toBe('model/3mf')
    expect(getBuildFileMimeType('unknown')).toBe('application/octet-stream')

    const header = buildContentDisposition('Держатель "v1".3mf')
    expect(header).toStartWith('attachment; filename="')
    expect(header).toContain("filename*=UTF-8''")
    expect(header).not.toContain('\n')
  })
})

describe('PrintService', () => {
  it('creates folder with transliterated slug and checks parent existence', async () => {
    const parent = makeFolder({ id: 'parent-1', name: 'Дом' })
    const { service } = makeDeps({
      findFolderById: mock(async (id: string) => (id === 'parent-1' ? parent : null)),
    })

    const created = await service.createFolder({ name: '  Кухня  ', parentId: 'parent-1' })
    expect(created.name).toBe('Кухня')
    expect(created.slug).toBe('kukhnya')
    expect(created.parentId).toBe('parent-1')

    await expect(
      service.createFolder({ name: 'Тест', parentId: 'missing' }),
    ).rejects.toBeInstanceOf(NotFoundError)
  })

  it('rejects moving a folder into itself or into its own descendant', async () => {
    const f1 = makeFolder({ id: 'f1', parentId: null })
    const f2 = makeFolder({ id: 'f2', parentId: 'f1' })
    const f3 = makeFolder({ id: 'f3', parentId: 'f2' })
    const { service } = makeDeps({
      findFolderById: mock(async (id: string) => [f1, f2, f3].find((f) => f.id === id) ?? null),
      findAllFolders: mock(async () => [f1, f2, f3]),
    })

    await expect(service.updateFolder('f1', { parentId: 'f1' })).rejects.toBeInstanceOf(
      BadRequestError,
    )
    await expect(service.updateFolder('f1', { parentId: 'f3' })).rejects.toBeInstanceOf(
      BadRequestError,
    )
  })

  it('rejects deleting non-empty folders with 409 Conflict', async () => {
    const folder = makeFolder({ id: 'f1' })
    const { service } = makeDeps({
      findFolderById: mock(async () => folder),
      countFolderChildren: mock(async () => ({ subfolders: 0, prints: 2 })),
    })

    await expect(service.deleteFolder('f1')).rejects.toBeInstanceOf(ConflictError)
  })

  it('collects descendant folder IDs when listing prints recursively', async () => {
    const f1 = makeFolder({ id: 'f1', parentId: null })
    const f2 = makeFolder({ id: 'f2', parentId: 'f1' })
    const f3 = makeFolder({ id: 'f3', parentId: 'f2' })
    const fOther = makeFolder({ id: 'f4', parentId: null })
    const findPrints = mock(async () => [makePrint({ id: 'p1', folderId: 'f3' })])

    const { service } = makeDeps({
      findAllFolders: mock(async () => [f1, f2, f3, fOther]),
      findPrints,
    })

    const result = await service.listPrints({
      folderId: 'f1',
      includeSubfolders: true,
      search: '  держатель ',
    })
    expect(result).toHaveLength(1)
    expect(findPrints).toHaveBeenCalledWith({
      folderIds: ['f1', 'f2', 'f3'],
      search: 'держатель',
    })
  })

  it('validates sourceUrl on print create/update and rejects non-http protocols', async () => {
    const { service } = makeDeps()

    await expect(
      service.createPrint({ title: 'Bad URL', sourceUrl: 'javascript:alert(1)' }),
    ).rejects.toBeInstanceOf(BadRequestError)

    const created = await service.createPrint({
      title: '  Крючок  ',
      description: '   ',
      sourceUrl: '',
    })
    expect(created.title).toBe('Крючок')
    expect(created.description).toBeNull()
    expect(created.sourceUrl).toBeNull()
  })

  it('deletes all cover and file objects from S3 when deleting a print', async () => {
    const { service, deletedKeys } = makeDeps({
      deletePrint: mock(async () => ({
        deleted: true,
        storageKeys: ['prints/covers/p1/c1.webp', 'prints/files/p1/f1.3mf'],
      })),
    })

    await service.deletePrint('p1')
    expect(deletedKeys.sort()).toEqual(['prints/covers/p1/c1.webp', 'prints/files/p1/f1.3mf'])
  })

  it('encodes uploaded cover to WebP under prints/covers/<printId>/<coverId>.webp and supports ETag 304', async () => {
    let savedCoverRow: PrintCoverRow | null = null
    const { service, uploads, storedObjects } = makeDeps({
      findPrintById: mock(async () => makePrint({ id: 'p1' })),
      addCover: mock(async (data) => {
        savedCoverRow = {
          id: data.id,
          printId: data.printId,
          storageKey: data.storageKey,
          sortOrder: 0,
          createdAt: NOW,
        }
        return {
          id: data.id,
          printId: data.printId,
          url: `/api/prints/covers/${data.id}`,
          sortOrder: 0,
          createdAt: NOW,
        }
      }),
      findCoverById: mock(async (id: string) => (savedCoverRow?.id === id ? savedCoverRow : null)),
    })

    const cover = await service.uploadCover('p1', TINY_PNG)
    expect(uploads).toHaveLength(1)
    expect(uploads[0]?.bucket).toBe('gmd')
    expect(uploads[0]?.contentType).toBe('image/webp')
    expect(uploads[0]?.key).toBe(`prints/covers/p1/${cover.id}.webp`)
    expect(storedObjects.get(uploads[0]!.key)?.subarray(0, 4).toString('ascii')).toBe('RIFF')

    const asset = await service.getCoverAsset(cover.id)
    expect(asset.notModified).toBe(false)
    if (!asset.notModified) {
      expect(asset.contentType).toBe('image/webp')
      const cached = await service.getCoverAsset(cover.id, asset.etag)
      expect(cached).toEqual({ notModified: true, etag: asset.etag })
    }
  })

  it('cleans up uploaded cover in S3 if DB insert fails', async () => {
    const { service, uploads, deletedKeys } = makeDeps({
      findPrintById: mock(async () => makePrint({ id: 'p1' })),
      addCover: mock(async () => {
        throw new Error('DB_WRITE_FAILED')
      }),
    })

    await expect(service.uploadCover('p1', TINY_PNG)).rejects.toThrow('DB_WRITE_FAILED')
    expect(uploads).toHaveLength(1)
    expect(deletedKeys).toEqual([uploads[0]!.key])
  })

  it('validates cover IDs when reordering covers', async () => {
    const { service } = makeDeps({
      findPrintById: mock(async () => makePrint({ id: 'p1' })),
      findCoversByPrintId: mock(async () => [
        { id: 'c1', printId: 'p1', storageKey: 'k1', sortOrder: 0, createdAt: NOW },
        { id: 'c2', printId: 'p1', storageKey: 'k2', sortOrder: 1, createdAt: NOW },
      ]),
      reorderCovers: mock(async (_printId: string, coverIds: string[]) =>
        coverIds.map((id: string, idx: number) => ({
          id,
          printId: 'p1',
          url: `/api/prints/covers/${id}`,
          sortOrder: idx,
          createdAt: NOW,
        })),
      ),
    })

    await expect(service.reorderCovers('p1', ['c1'])).rejects.toBeInstanceOf(BadRequestError)
    await expect(service.reorderCovers('p1', ['c1', 'c1'])).rejects.toBeInstanceOf(BadRequestError)

    const reordered = await service.reorderCovers('p1', ['c2', 'c1'])
    expect(reordered.map((c) => c.id)).toEqual(['c2', 'c1'])
  })

  it('validates build file extension & size, uploads to S3, downloads, and deletes from S3', async () => {
    let savedFileRow: PrintFileRow | null = null
    const { service, uploads, deletedKeys } = makeDeps({
      findPrintById: mock(async () => makePrint({ id: 'p1' })),
      addFile: mock(async (data) => {
        savedFileRow = {
          id: data.id,
          printId: data.printId,
          storageKey: data.storageKey,
          fileName: data.fileName,
          ext: data.ext,
          sizeBytes: data.sizeBytes,
          createdAt: NOW,
        }
        return {
          id: data.id,
          printId: data.printId,
          fileName: data.fileName,
          ext: data.ext,
          sizeBytes: data.sizeBytes,
          downloadUrl: `/api/prints/files/${data.id}/download`,
          createdAt: NOW,
        }
      }),
      findFileById: mock(async (id: string) => (savedFileRow?.id === id ? savedFileRow : null)),
      deleteFile: mock(async (_printId: string, id: string) =>
        savedFileRow?.id === id ? savedFileRow : null,
      ),
    })

    await expect(service.uploadFile('p1', 'bad.exe', Buffer.from('123'))).rejects.toBeInstanceOf(
      BadRequestError,
    )
    await expect(service.uploadFile('p1', 'empty.3mf', Buffer.alloc(0))).rejects.toBeInstanceOf(
      BadRequestError,
    )
    await expect(
      service.uploadFile('p1', 'huge.3mf', Buffer.alloc(PRINT_MAX_FILE_BYTES + 1)),
    ).rejects.toBeInstanceOf(BadRequestError)

    const payload = Buffer.from('PK\x03\x04fake-3mf-content')
    const uploaded = await service.uploadFile('p1', 'tray_v2.3MF', payload)
    expect(uploaded.ext).toBe('3mf')
    expect(uploaded.sizeBytes).toBe(payload.byteLength)
    expect(uploads[0]?.key).toBe(`prints/files/p1/${uploaded.id}.3mf`)

    const downloaded = await service.getFileAsset(uploaded.id)
    expect(downloaded.fileName).toBe('tray_v2.3MF')
    expect(downloaded.contentType).toBe('model/3mf')
    expect(downloaded.sizeBytes).toBe(payload.byteLength)
    const streamedBytes = Buffer.from(await new Response(downloaded.stream).arrayBuffer())
    expect(streamedBytes.equals(payload)).toBe(true)

    await service.deleteFile('p1', uploaded.id)
    expect(deletedKeys).toEqual([`prints/files/p1/${uploaded.id}.3mf`])
  })
})
