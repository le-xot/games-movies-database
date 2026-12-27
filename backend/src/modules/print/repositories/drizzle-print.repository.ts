import { printCovers, printFiles, printFolders, prints } from '@gmdb/database/schema'
import { and, asc, count, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import { ciContains, ciOrder } from '@backend/database/collation'
import { isForeignKeyViolation, isUniqueViolation } from '@backend/database/pg-errors'
import {
  buildPrintCoverUrl,
  buildPrintFileDownloadUrl,
} from '@backend/modules/print/print-constants'
import { ConflictError } from '@backend/utils/errors'
import type { DrizzleService } from '@backend/database/drizzle.service'
import type {
  PrintCover,
  PrintCoverRow,
  PrintFile,
  PrintFileRow,
  PrintFolder,
  PrintItem,
} from '@backend/modules/print/print.types'

type PrintRow = typeof prints.$inferSelect
type PrintFolderRow = typeof printFolders.$inferSelect

function toCover(row: PrintCoverRow): PrintCover {
  return {
    id: row.id,
    printId: row.printId,
    url: buildPrintCoverUrl(row.id),
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
  }
}

function toFile(row: PrintFileRow): PrintFile {
  return {
    id: row.id,
    printId: row.printId,
    fileName: row.fileName,
    ext: row.ext,
    sizeBytes: row.sizeBytes,
    downloadUrl: buildPrintFileDownloadUrl(row.id),
    createdAt: row.createdAt,
  }
}

function toFolder(row: PrintFolderRow, printCount: number): PrintFolder {
  return {
    id: row.id,
    parentId: row.parentId,
    name: row.name,
    slug: row.slug,
    sortOrder: row.sortOrder,
    printCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export interface FindPrintsFilter {
  folderIds?: string[] | undefined
  rootOnly?: boolean | undefined
  search?: string | undefined
}

export class DrizzlePrintRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findAllFolders(): Promise<PrintFolder[]> {
    const [folderRows, countRows] = await Promise.all([
      this.drizzle.db
        .select()
        .from(printFolders)
        .orderBy(
          asc(printFolders.sortOrder),
          ciOrder(printFolders.name, 'asc'),
          asc(printFolders.createdAt),
        ),
      this.drizzle.db
        .select({
          folderId: prints.folderId,
          total: count(),
        })
        .from(prints)
        .groupBy(prints.folderId),
    ])

    const countsByFolderId = new Map<string, number>()
    for (const row of countRows) {
      if (row.folderId !== null) {
        countsByFolderId.set(row.folderId, row.total)
      }
    }

    return folderRows.map((row) => toFolder(row, countsByFolderId.get(row.id) ?? 0))
  }

  async findFolderById(id: string): Promise<PrintFolder | null> {
    const [row] = await this.drizzle.db
      .select()
      .from(printFolders)
      .where(eq(printFolders.id, id))
      .limit(1)
    if (!row) return null

    const [countRow] = await this.drizzle.db
      .select({ total: count() })
      .from(prints)
      .where(eq(prints.folderId, id))

    return toFolder(row, countRow?.total ?? 0)
  }

  async createFolder(data: {
    id: string
    parentId: string | null
    name: string
    slug: string
    sortOrder: number
  }): Promise<PrintFolder> {
    try {
      const [row] = await this.drizzle.db
        .insert(printFolders)
        .values({
          id: data.id,
          parentId: data.parentId,
          name: data.name,
          slug: data.slug,
          sortOrder: data.sortOrder,
        })
        .returning()

      if (!row) throw new Error('Failed to insert print folder')
      return toFolder(row, 0)
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('Папка с таким именем уже существует в этом разделе')
      }
      throw error
    }
  }

  async updateFolder(
    id: string,
    data: {
      name?: string | undefined
      slug?: string | undefined
      parentId?: string | null | undefined
      sortOrder?: number | undefined
    },
  ): Promise<PrintFolder | null> {
    const updates: Partial<typeof printFolders.$inferInsert> = {}
    if (data.name !== undefined) updates.name = data.name
    if (data.slug !== undefined) updates.slug = data.slug
    if (data.parentId !== undefined) updates.parentId = data.parentId
    if (data.sortOrder !== undefined) updates.sortOrder = data.sortOrder

    if (Object.keys(updates).length === 0) {
      return await this.findFolderById(id)
    }

    try {
      const [row] = await this.drizzle.db
        .update(printFolders)
        .set(updates)
        .where(eq(printFolders.id, id))
        .returning()
      if (!row) return null

      const [countRow] = await this.drizzle.db
        .select({ total: count() })
        .from(prints)
        .where(eq(prints.folderId, id))

      return toFolder(row, countRow?.total ?? 0)
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('Папка с таким именем уже существует в этом разделе')
      }
      throw error
    }
  }

  async countFolderChildren(id: string): Promise<{ subfolders: number; prints: number }> {
    const [[subfolderRow], [printRow]] = await Promise.all([
      this.drizzle.db
        .select({ total: count() })
        .from(printFolders)
        .where(eq(printFolders.parentId, id)),
      this.drizzle.db.select({ total: count() }).from(prints).where(eq(prints.folderId, id)),
    ])

    return {
      subfolders: subfolderRow?.total ?? 0,
      prints: printRow?.total ?? 0,
    }
  }

  async deleteFolder(id: string): Promise<boolean> {
    try {
      const deleted = await this.drizzle.db
        .delete(printFolders)
        .where(eq(printFolders.id, id))
        .returning({ id: printFolders.id })
      return deleted.length > 0
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new ConflictError(
          'Нельзя удалить непустую папку: сначала удалите или переместите вложенные папки и карточки',
        )
      }
      throw error
    }
  }

  async findPrints(filter: FindPrintsFilter): Promise<PrintItem[]> {
    const conditions: SQL[] = []

    if (filter.rootOnly) {
      conditions.push(isNull(prints.folderId))
    } else if (filter.folderIds !== undefined) {
      if (filter.folderIds.length === 0) return []
      conditions.push(inArray(prints.folderId, filter.folderIds))
    }

    if (filter.search) {
      const titleMatch = ciContains(prints.title, filter.search)
      const descMatch = ciContains(prints.description, filter.search)
      const combined = or(titleMatch, descMatch)
      if (combined) conditions.push(combined)
    }

    const query = this.drizzle.db
      .select()
      .from(prints)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(prints.createdAt), ciOrder(prints.title, 'asc'))

    const rows = await query
    return await this.hydratePrints(rows)
  }

  async findPrintById(id: string): Promise<PrintItem | null> {
    const [row] = await this.drizzle.db.select().from(prints).where(eq(prints.id, id)).limit(1)
    if (!row) return null
    const [hydrated] = await this.hydratePrints([row])
    return hydrated ?? null
  }

  async createPrint(data: {
    id: string
    folderId: string | null
    title: string
    description: string | null
    sourceUrl: string | null
  }): Promise<PrintItem> {
    const [row] = await this.drizzle.db
      .insert(prints)
      .values({
        id: data.id,
        folderId: data.folderId,
        title: data.title,
        description: data.description,
        sourceUrl: data.sourceUrl,
      })
      .returning()

    if (!row) throw new Error('Failed to insert print')
    return {
      ...row,
      covers: [],
      files: [],
    }
  }

  async updatePrint(
    id: string,
    data: {
      title?: string | undefined
      description?: string | null | undefined
      sourceUrl?: string | null | undefined
      folderId?: string | null | undefined
    },
  ): Promise<PrintItem | null> {
    const updates: Partial<typeof prints.$inferInsert> = {}
    if (data.title !== undefined) updates.title = data.title
    if (data.description !== undefined) updates.description = data.description
    if (data.sourceUrl !== undefined) updates.sourceUrl = data.sourceUrl
    if (data.folderId !== undefined) updates.folderId = data.folderId

    if (Object.keys(updates).length === 0) {
      return await this.findPrintById(id)
    }

    const [row] = await this.drizzle.db
      .update(prints)
      .set(updates)
      .where(eq(prints.id, id))
      .returning()
    if (!row) return null

    const [hydrated] = await this.hydratePrints([row])
    return hydrated ?? null
  }

  async deletePrint(id: string): Promise<{ deleted: boolean; storageKeys: string[] }> {
    return await this.drizzle.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: prints.id })
        .from(prints)
        .where(eq(prints.id, id))
        .limit(1)
      if (!existing) return { deleted: false, storageKeys: [] }

      const [coverRows, fileRows] = await Promise.all([
        tx
          .select({ storageKey: printCovers.storageKey })
          .from(printCovers)
          .where(eq(printCovers.printId, id)),
        tx
          .select({ storageKey: printFiles.storageKey })
          .from(printFiles)
          .where(eq(printFiles.printId, id)),
      ])

      await tx.delete(prints).where(eq(prints.id, id))

      return {
        deleted: true,
        storageKeys: [
          ...coverRows.map((row) => row.storageKey),
          ...fileRows.map((row) => row.storageKey),
        ],
      }
    })
  }

  async findCoversByPrintId(printId: string): Promise<PrintCoverRow[]> {
    return await this.drizzle.db
      .select()
      .from(printCovers)
      .where(eq(printCovers.printId, printId))
      .orderBy(asc(printCovers.sortOrder), asc(printCovers.createdAt))
  }

  async findCoverById(coverId: string): Promise<PrintCoverRow | null> {
    const [row] = await this.drizzle.db
      .select()
      .from(printCovers)
      .where(eq(printCovers.id, coverId))
      .limit(1)
    return row ?? null
  }

  async addCover(data: { id: string; printId: string; storageKey: string }): Promise<PrintCover> {
    return await this.drizzle.db.transaction(async (tx) => {
      const [maxRow] = await tx
        .select({ maxSort: sql<number | null>`max(${printCovers.sortOrder})` })
        .from(printCovers)
        .where(eq(printCovers.printId, data.printId))

      const nextSortOrder =
        maxRow?.maxSort !== null && maxRow?.maxSort !== undefined ? maxRow.maxSort + 1 : 0

      const [row] = await tx
        .insert(printCovers)
        .values({
          id: data.id,
          printId: data.printId,
          storageKey: data.storageKey,
          sortOrder: nextSortOrder,
        })
        .returning()

      if (!row) throw new Error('Failed to insert print cover')
      return toCover(row)
    })
  }

  async reorderCovers(printId: string, coverIds: string[]): Promise<PrintCover[]> {
    return await this.drizzle.db.transaction(async (tx) => {
      for (const [index, coverId] of coverIds.entries()) {
        await tx
          .update(printCovers)
          .set({ sortOrder: index })
          .where(and(eq(printCovers.id, coverId), eq(printCovers.printId, printId)))
      }

      const rows = await tx
        .select()
        .from(printCovers)
        .where(eq(printCovers.printId, printId))
        .orderBy(asc(printCovers.sortOrder), asc(printCovers.createdAt))

      return rows.map(toCover)
    })
  }

  async deleteCover(printId: string, coverId: string): Promise<PrintCoverRow | null> {
    const [deleted] = await this.drizzle.db
      .delete(printCovers)
      .where(and(eq(printCovers.id, coverId), eq(printCovers.printId, printId)))
      .returning()
    return deleted ?? null
  }

  async findFileById(fileId: string): Promise<PrintFileRow | null> {
    const [row] = await this.drizzle.db
      .select()
      .from(printFiles)
      .where(eq(printFiles.id, fileId))
      .limit(1)
    return row ?? null
  }

  async addFile(data: {
    id: string
    printId: string
    storageKey: string
    fileName: string
    ext: string
    sizeBytes: number
  }): Promise<PrintFile> {
    const [row] = await this.drizzle.db
      .insert(printFiles)
      .values({
        id: data.id,
        printId: data.printId,
        storageKey: data.storageKey,
        fileName: data.fileName,
        ext: data.ext,
        sizeBytes: data.sizeBytes,
      })
      .returning()

    if (!row) throw new Error('Failed to insert print file')
    return toFile(row)
  }

  async deleteFile(printId: string, fileId: string): Promise<PrintFileRow | null> {
    const [deleted] = await this.drizzle.db
      .delete(printFiles)
      .where(and(eq(printFiles.id, fileId), eq(printFiles.printId, printId)))
      .returning()
    return deleted ?? null
  }

  private async hydratePrints(rows: PrintRow[]): Promise<PrintItem[]> {
    if (rows.length === 0) return []

    const ids = rows.map((row) => row.id)
    const [coverRows, fileRows] = await Promise.all([
      this.drizzle.db
        .select()
        .from(printCovers)
        .where(inArray(printCovers.printId, ids))
        .orderBy(asc(printCovers.sortOrder), asc(printCovers.createdAt)),
      this.drizzle.db
        .select()
        .from(printFiles)
        .where(inArray(printFiles.printId, ids))
        .orderBy(asc(printFiles.createdAt), ciOrder(printFiles.fileName, 'asc')),
    ])

    const coversByPrintId = new Map<string, PrintCover[]>()
    for (const row of coverRows) {
      const list = coversByPrintId.get(row.printId) ?? []
      list.push(toCover(row))
      coversByPrintId.set(row.printId, list)
    }

    const filesByPrintId = new Map<string, PrintFile[]>()
    for (const row of fileRows) {
      const list = filesByPrintId.get(row.printId) ?? []
      list.push(toFile(row))
      filesByPrintId.set(row.printId, list)
    }

    return rows.map((row) => ({
      id: row.id,
      folderId: row.folderId,
      title: row.title,
      description: row.description,
      sourceUrl: row.sourceUrl,
      covers: coversByPrintId.get(row.id) ?? [],
      files: filesByPrintId.get(row.id) ?? [],
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }))
  }
}
