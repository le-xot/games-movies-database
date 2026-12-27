import { createHash, randomUUID } from 'node:crypto'
import {
  extractFileExt,
  getBuildFileMimeType,
  isAllowedPrintFileExt,
  PRINT_ALLOWED_COVER_FORMATS,
  PRINT_ALLOWED_FILE_EXTS,
  PRINT_COVER_HEIGHT,
  PRINT_COVER_QUALITY,
  PRINT_COVER_WIDTH,
  PRINT_MAX_COVER_BYTES,
  PRINT_MAX_FILE_BYTES,
  sanitizeFileName,
  slugifyFolderName,
} from '@backend/modules/print/print-constants'
import { BadRequestError, ConflictError, NotFoundError } from '@backend/utils/errors'
import { assertPixelLimit, getImageErrorCode, MAX_IMAGE_PIXELS } from '@backend/utils/image-limits'
import { Logger } from '@backend/utils/logger'
import type {
  PrintCover,
  PrintCoverLookupResult,
  PrintCreateInput,
  PrintFile,
  PrintFileAsset,
  PrintFolder,
  PrintFolderCreateInput,
  PrintFolderUpdateInput,
  PrintItem,
  PrintListQuery,
  PrintUpdateInput,
} from '@backend/modules/print/print.types'
import type { DrizzlePrintRepository } from '@backend/modules/print/repositories/drizzle-print.repository'
import type { S3Service } from '@backend/modules/s3/s3.service'

const PRINT_COVERS_PREFIX = 'prints/covers'
const PRINT_FILES_PREFIX = 'prints/files'

export interface PrintConfig {
  bucket: string
}

function coverStorageKey(printId: string, coverId: string): string {
  return `${PRINT_COVERS_PREFIX}/${printId}/${coverId}.webp`
}

function fileStorageKey(printId: string, fileId: string, ext: string): string {
  return `${PRINT_FILES_PREFIX}/${printId}/${fileId}.${ext}`
}

function mapImageError(error: unknown): BadRequestError {
  const code = getImageErrorCode(error)
  if (code === 'ERR_IMAGE_TOO_MANY_PIXELS') {
    return new BadRequestError('Изображение слишком большое по разрешению')
  }
  if (code === 'ERR_IMAGE_FORMAT_UNSUPPORTED') {
    return new BadRequestError('Неподдерживаемый формат изображения')
  }
  return new BadRequestError('Некорректный файл изображения')
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function normalizeSourceUrl(value: string | null | undefined): string | null {
  const trimmed = normalizeOptionalText(value)
  if (trimmed === null) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new BadRequestError('Некорректная ссылка на источник')
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    !parsed.hostname.includes('.')
  ) {
    throw new BadRequestError('Ссылка на источник должна быть корректным http(s)-адресом')
  }

  return trimmed
}

function collectDescendantFolderIds(folders: PrintFolder[], rootId: string): string[] {
  const childrenByParent = new Map<string, string[]>()
  for (const folder of folders) {
    if (folder.parentId === null) continue
    const list = childrenByParent.get(folder.parentId) ?? []
    list.push(folder.id)
    childrenByParent.set(folder.parentId, list)
  }

  const visited = new Set<string>([rootId])
  const queue = [rootId]
  while (queue.length > 0) {
    const current = queue.shift()
    if (!current) continue
    for (const childId of childrenByParent.get(current) ?? []) {
      if (visited.has(childId)) continue
      visited.add(childId)
      queue.push(childId)
    }
  }

  return [...visited]
}

export class PrintService {
  private readonly logger = new Logger(PrintService.name)

  constructor(
    private readonly repository: DrizzlePrintRepository,
    private readonly s3Service: S3Service,
    private readonly config: PrintConfig,
  ) {}

  async listFolders(): Promise<PrintFolder[]> {
    return await this.repository.findAllFolders()
  }

  async createFolder(input: PrintFolderCreateInput): Promise<PrintFolder> {
    const name = input.name.trim()
    if (!name) throw new BadRequestError('Название папки не может быть пустым')

    const parentId = input.parentId ?? null
    if (parentId !== null) {
      const parent = await this.repository.findFolderById(parentId)
      if (!parent) throw new NotFoundError('Родительская папка не найдена')
    }

    return await this.repository.createFolder({
      id: randomUUID(),
      parentId,
      name,
      slug: slugifyFolderName(name),
      sortOrder: input.sortOrder ?? 0,
    })
  }

  async updateFolder(id: string, input: PrintFolderUpdateInput): Promise<PrintFolder> {
    const existing = await this.repository.findFolderById(id)
    if (!existing) throw new NotFoundError('Папка не найдена')

    let nextName: string | undefined
    let nextSlug: string | undefined
    if (input.name !== undefined) {
      const trimmed = input.name.trim()
      if (!trimmed) throw new BadRequestError('Название папки не может быть пустым')
      nextName = trimmed
      nextSlug = slugifyFolderName(trimmed)
    }

    if (input.parentId !== undefined) {
      if (input.parentId === id) {
        throw new BadRequestError('Нельзя переместить папку саму в себя')
      }
      if (input.parentId !== null) {
        const allFolders = await this.repository.findAllFolders()
        const byId = new Map(allFolders.map((folder) => [folder.id, folder]))
        if (!byId.has(input.parentId)) {
          throw new NotFoundError('Целевая родительская папка не найдена')
        }

        let cursor: string | null = input.parentId
        const seen = new Set<string>()
        while (cursor !== null) {
          if (cursor === id) {
            throw new BadRequestError('Нельзя переместить папку в собственную подпапку')
          }
          if (seen.has(cursor)) break
          seen.add(cursor)
          cursor = byId.get(cursor)?.parentId ?? null
        }
      }
    }

    const updated = await this.repository.updateFolder(id, {
      name: nextName,
      slug: nextSlug,
      parentId: input.parentId,
      sortOrder: input.sortOrder,
    })
    if (!updated) throw new NotFoundError('Папка не найдена')
    return updated
  }

  async deleteFolder(id: string): Promise<void> {
    const existing = await this.repository.findFolderById(id)
    if (!existing) throw new NotFoundError('Папка не найдена')

    const { subfolders, prints } = await this.repository.countFolderChildren(id)
    if (subfolders > 0 || prints > 0) {
      throw new ConflictError(
        'Нельзя удалить непустую папку: сначала удалите или переместите вложенные папки и карточки',
      )
    }

    const deleted = await this.repository.deleteFolder(id)
    if (!deleted) throw new NotFoundError('Папка не найдена')
  }

  async listPrints(query: PrintListQuery): Promise<PrintItem[]> {
    const search = query.search?.trim() || undefined
    const includeSubfolders = query.includeSubfolders ?? false

    if (query.folderId === undefined) {
      return await this.repository.findPrints({ search })
    }

    if (query.folderId === 'root') {
      return await this.repository.findPrints({
        rootOnly: !includeSubfolders,
        search,
      })
    }

    const allFolders = await this.repository.findAllFolders()
    const exists = allFolders.some((folder) => folder.id === query.folderId)
    if (!exists) throw new NotFoundError('Папка не найдена')

    const folderIds = includeSubfolders
      ? collectDescendantFolderIds(allFolders, query.folderId)
      : [query.folderId]

    return await this.repository.findPrints({ folderIds, search })
  }

  async getPrintById(id: string): Promise<PrintItem> {
    const item = await this.repository.findPrintById(id)
    if (!item) throw new NotFoundError('Карточка не найдена')
    return item
  }

  async createPrint(input: PrintCreateInput): Promise<PrintItem> {
    const title = input.title.trim()
    if (!title) throw new BadRequestError('Название карточки не может быть пустым')

    const folderId = input.folderId ?? null
    if (folderId !== null) {
      const folder = await this.repository.findFolderById(folderId)
      if (!folder) throw new NotFoundError('Папка не найдена')
    }

    const description = normalizeOptionalText(input.description)
    const sourceUrl = normalizeSourceUrl(input.sourceUrl)

    return await this.repository.createPrint({
      id: randomUUID(),
      folderId,
      title,
      description,
      sourceUrl,
    })
  }

  async updatePrint(id: string, input: PrintUpdateInput): Promise<PrintItem> {
    const existing = await this.repository.findPrintById(id)
    if (!existing) throw new NotFoundError('Карточка не найдена')

    let title: string | undefined
    if (input.title !== undefined) {
      const trimmed = input.title.trim()
      if (!trimmed) throw new BadRequestError('Название карточки не может быть пустым')
      title = trimmed
    }

    if (input.folderId !== undefined && input.folderId !== null) {
      const folder = await this.repository.findFolderById(input.folderId)
      if (!folder) throw new NotFoundError('Папка не найдена')
    }

    const description =
      input.description !== undefined ? normalizeOptionalText(input.description) : undefined
    const sourceUrl =
      input.sourceUrl !== undefined ? normalizeSourceUrl(input.sourceUrl) : undefined

    const updated = await this.repository.updatePrint(id, {
      title,
      description,
      sourceUrl,
      folderId: input.folderId,
    })
    if (!updated) throw new NotFoundError('Карточка не найдена')
    return updated
  }

  async deletePrint(id: string): Promise<void> {
    const { deleted, storageKeys } = await this.repository.deletePrint(id)
    if (!deleted) throw new NotFoundError('Карточка не найдена')

    await this.deleteS3Keys(storageKeys)
  }

  async uploadCover(printId: string, imageBuffer: Buffer): Promise<PrintCover> {
    const existing = await this.repository.findPrintById(printId)
    if (!existing) throw new NotFoundError('Карточка не найдена')

    if (imageBuffer.byteLength === 0) {
      throw new BadRequestError('Файл изображения пустой')
    }
    if (imageBuffer.byteLength > PRINT_MAX_COVER_BYTES) {
      throw new BadRequestError('Обложка слишком большая (максимум 15 МБ)')
    }

    const metadata = await this.readImageMetadata(imageBuffer)
    if (!metadata.format || !PRINT_ALLOWED_COVER_FORMATS.has(metadata.format)) {
      throw new BadRequestError('Неподдерживаемый формат изображения')
    }
    assertPixelLimit(metadata.width, metadata.height)

    const processed = await this.encodeCover(imageBuffer)

    const coverId = randomUUID()
    const storageKey = coverStorageKey(printId, coverId)

    await this.s3Service.uploadFile(storageKey, processed, this.config.bucket, 'image/webp')
    try {
      return await this.repository.addCover({ id: coverId, printId, storageKey })
    } catch (error) {
      await this.deleteS3Keys([storageKey])
      throw error
    }
  }

  async reorderCovers(printId: string, coverIds: string[]): Promise<PrintCover[]> {
    const existing = await this.repository.findPrintById(printId)
    if (!existing) throw new NotFoundError('Карточка не найдена')

    const currentCovers = await this.repository.findCoversByPrintId(printId)
    const currentSet = new Set(currentCovers.map((cover) => cover.id))
    const uniqueInput = new Set(coverIds)

    if (
      coverIds.length !== currentCovers.length ||
      uniqueInput.size !== coverIds.length ||
      coverIds.some((coverId) => !currentSet.has(coverId))
    ) {
      throw new BadRequestError('Список обложек не соответствует обложкам карточки')
    }

    return await this.repository.reorderCovers(printId, coverIds)
  }

  async deleteCover(printId: string, coverId: string): Promise<void> {
    const deleted = await this.repository.deleteCover(printId, coverId)
    if (!deleted) throw new NotFoundError('Обложка не найдена')

    await this.deleteS3Keys([deleted.storageKey])
  }

  async getCoverAsset(
    coverId: string,
    ifNoneMatch?: string | null,
  ): Promise<PrintCoverLookupResult> {
    const cover = await this.repository.findCoverById(coverId)
    if (!cover) throw new NotFoundError('Обложка не найдена')

    const etag = `"${createHash('sha256').update(cover.storageKey).digest('hex')}"`
    if (ifNoneMatch === etag) {
      return { notModified: true, etag }
    }

    const buffer = await this.s3Service.getFileBytes(cover.storageKey, this.config.bucket)
    if (!buffer) throw new NotFoundError('Обложка не найдена')

    return {
      notModified: false,
      buffer,
      contentType: 'image/webp',
      etag,
    }
  }

  async uploadFile(printId: string, rawFileName: string, buffer: Buffer): Promise<PrintFile> {
    const existing = await this.repository.findPrintById(printId)
    if (!existing) throw new NotFoundError('Карточка не найдена')

    if (buffer.byteLength === 0) {
      throw new BadRequestError('Файл пустой')
    }
    if (buffer.byteLength > PRINT_MAX_FILE_BYTES) {
      throw new BadRequestError('Файл слишком большой (максимум 50 МБ)')
    }

    const fileName = sanitizeFileName(rawFileName)
    const ext = extractFileExt(fileName)
    if (!fileName || !ext || !isAllowedPrintFileExt(ext)) {
      throw new BadRequestError(
        `Неподдерживаемый формат файла. Разрешены: ${PRINT_ALLOWED_FILE_EXTS.map((item) => `.${item}`).join(', ')}`,
      )
    }

    const fileId = randomUUID()
    const storageKey = fileStorageKey(printId, fileId, ext)
    const contentType = getBuildFileMimeType(ext)

    await this.s3Service.uploadFile(storageKey, buffer, this.config.bucket, contentType)
    try {
      return await this.repository.addFile({
        id: fileId,
        printId,
        storageKey,
        fileName,
        ext,
        sizeBytes: buffer.byteLength,
      })
    } catch (error) {
      await this.deleteS3Keys([storageKey])
      throw error
    }
  }

  async deleteFile(printId: string, fileId: string): Promise<void> {
    const deleted = await this.repository.deleteFile(printId, fileId)
    if (!deleted) throw new NotFoundError('Файл не найден')

    await this.deleteS3Keys([deleted.storageKey])
  }

  async getFileAsset(fileId: string): Promise<PrintFileAsset> {
    const file = await this.repository.findFileById(fileId)
    if (!file) throw new NotFoundError('Файл не найден')

    const buffer = await this.s3Service.getFileBytes(file.storageKey, this.config.bucket)
    if (!buffer) throw new NotFoundError('Файл не найден в хранилище')

    return {
      buffer,
      fileName: file.fileName,
      ext: file.ext,
      contentType: getBuildFileMimeType(file.ext),
      sizeBytes: buffer.byteLength,
    }
  }

  private async readImageMetadata(imageBuffer: Buffer) {
    try {
      return await new Bun.Image(imageBuffer, { maxPixels: MAX_IMAGE_PIXELS }).metadata()
    } catch (error) {
      throw mapImageError(error)
    }
  }

  private async encodeCover(imageBuffer: Buffer): Promise<Buffer> {
    try {
      return await new Bun.Image(imageBuffer, { maxPixels: MAX_IMAGE_PIXELS })
        .resize(PRINT_COVER_WIDTH, PRINT_COVER_HEIGHT, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: PRINT_COVER_QUALITY })
        .buffer()
    } catch (error) {
      throw mapImageError(error)
    }
  }

  private async deleteS3Keys(keys: string[]): Promise<void> {
    if (keys.length === 0) return

    await Promise.all(
      keys.map(async (key) => {
        try {
          await this.s3Service.deleteFile(key, this.config.bucket)
        } catch (error) {
          this.logger.warn(`Failed to delete print object from S3: ${key}`, error)
        }
      }),
    )
  }
}
