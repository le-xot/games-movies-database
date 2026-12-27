import { Elysia, t } from 'elysia'
import { ADMIN_ROLES, type Authenticator, requireAuthenticated } from '@backend/gateway/auth'
import { publicErrors, standardErrors } from '@backend/gateway/errors'
import { SuccessResponseDTO } from '@backend/gateway/models'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import {
  buildContentDisposition,
  PRINT_ID_PATTERN,
  PRINT_MAX_COVER_BYTES,
  PRINT_MAX_FILE_BYTES,
} from '@backend/modules/print/print-constants'
import { BadRequestError } from '@backend/utils/errors'
import { RATE_LIMITS } from '@backend/utils/rate-limits'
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

const IMMUTABLE_COVER_CACHE = 'public, max-age=31536000, immutable'

const IdParam = t.String({ minLength: 1, maxLength: 64, pattern: PRINT_ID_PATTERN })

const PrintFolderDTO = t.Object({
  id: t.String(),
  parentId: t.Nullable(t.String()),
  name: t.String(),
  slug: t.String(),
  sortOrder: t.Integer(),
  printCount: t.Integer(),
  createdAt: t.String(),
  updatedAt: t.String(),
})

const PrintCoverDTO = t.Object({
  id: t.String(),
  printId: t.String(),
  url: t.String(),
  sortOrder: t.Integer(),
  createdAt: t.String(),
})

const PrintFileDTO = t.Object({
  id: t.String(),
  printId: t.String(),
  fileName: t.String(),
  ext: t.String(),
  sizeBytes: t.Integer(),
  downloadUrl: t.String(),
  createdAt: t.String(),
})

const PrintDTO = t.Object({
  id: t.String(),
  folderId: t.Nullable(t.String()),
  title: t.String(),
  description: t.Nullable(t.String()),
  sourceUrl: t.Nullable(t.String()),
  covers: t.Array(PrintCoverDTO),
  files: t.Array(PrintFileDTO),
  createdAt: t.String(),
  updatedAt: t.String(),
})

const CreateFolderBodyDTO = t.Object({
  name: t.String({ minLength: 1, maxLength: 120 }),
  parentId: t.Optional(t.Union([IdParam, t.Null()])),
  sortOrder: t.Optional(t.Integer({ minimum: -100_000, maximum: 100_000 })),
})

const UpdateFolderBodyDTO = t.Object({
  name: t.Optional(t.String({ minLength: 1, maxLength: 120 })),
  parentId: t.Optional(t.Union([IdParam, t.Null()])),
  sortOrder: t.Optional(t.Integer({ minimum: -100_000, maximum: 100_000 })),
})

const CreatePrintBodyDTO = t.Object({
  title: t.String({ minLength: 1, maxLength: 200 }),
  description: t.Optional(t.Union([t.String({ maxLength: 5000 }), t.Null()])),
  sourceUrl: t.Optional(t.Union([t.String({ maxLength: 2048 }), t.Null()])),
  folderId: t.Optional(t.Union([IdParam, t.Null()])),
})

const UpdatePrintBodyDTO = t.Object({
  title: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
  description: t.Optional(t.Union([t.String({ maxLength: 5000 }), t.Null()])),
  sourceUrl: t.Optional(t.Union([t.String({ maxLength: 2048 }), t.Null()])),
  folderId: t.Optional(t.Union([IdParam, t.Null()])),
})

const ReorderCoversBodyDTO = t.Object({
  coverIds: t.Array(IdParam, { minItems: 1, maxItems: 100 }),
})

const ListPrintsQueryDTO = t.Object({
  folderId: t.Optional(IdParam),
  includeSubfolders: t.Optional(t.Boolean()),
  search: t.Optional(t.String({ maxLength: 200 })),
})

export type GatewayPrintFolder = typeof PrintFolderDTO.static
export type GatewayPrintCover = typeof PrintCoverDTO.static
export type GatewayPrintFile = typeof PrintFileDTO.static
export type GatewayPrint = typeof PrintDTO.static

export interface PrintsPort {
  listFolders(): Promise<PrintFolder[]>
  createFolder(input: PrintFolderCreateInput): Promise<PrintFolder>
  updateFolder(id: string, input: PrintFolderUpdateInput): Promise<PrintFolder>
  deleteFolder(id: string): Promise<void>
  listPrints(query: PrintListQuery): Promise<PrintItem[]>
  getPrintById(id: string): Promise<PrintItem>
  createPrint(input: PrintCreateInput): Promise<PrintItem>
  updatePrint(id: string, input: PrintUpdateInput): Promise<PrintItem>
  deletePrint(id: string): Promise<void>
  uploadCover(printId: string, buffer: Buffer): Promise<PrintCover>
  reorderCovers(printId: string, coverIds: string[]): Promise<PrintCover[]>
  deleteCover(printId: string, coverId: string): Promise<void>
  getCoverAsset(coverId: string, ifNoneMatch?: string | null): Promise<PrintCoverLookupResult>
  uploadFile(printId: string, fileName: string, buffer: Buffer): Promise<PrintFile>
  deleteFile(printId: string, fileId: string): Promise<void>
  getFileAsset(fileId: string): Promise<PrintFileAsset>
}

export interface PrintRouteDeps {
  prints: PrintsPort
  auth: Authenticator
  rateLimit: RateLimiter
}

async function readUploadedFile(request: Request, emptyMessage: string): Promise<File> {
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    throw new BadRequestError('Некорректный multipart-запрос')
  }

  const file = form.get('file')
  if (!(file instanceof File)) throw new BadRequestError(emptyMessage)
  return file
}

export function printRoutes({ prints, auth, rateLimit }: PrintRouteDeps) {
  const limit = rateLimitGuard(rateLimit)
  const requireAdmin = async (request: Request) =>
    await requireAuthenticated(auth, request, ADMIN_ROLES)

  return new Elysia({ name: 'prints' })
    .get(
      '/prints/folders',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        return await prints.listFolders()
      },
      {
        response: { 200: t.Array(PrintFolderDTO), ...publicErrors() },
      },
    )
    .post(
      '/prints/folders',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        return await prints.createFolder(ctx.body)
      },
      {
        body: CreateFolderBodyDTO,
        response: { 200: PrintFolderDTO, ...standardErrors() },
      },
    )
    .patch(
      '/prints/folders/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        return await prints.updateFolder(ctx.params.id, ctx.body)
      },
      {
        params: t.Object({ id: IdParam }),
        body: UpdateFolderBodyDTO,
        response: { 200: PrintFolderDTO, ...standardErrors() },
      },
    )
    .delete(
      '/prints/folders/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        await prints.deleteFolder(ctx.params.id)
        return { success: true }
      },
      {
        params: t.Object({ id: IdParam }),
        response: { 200: SuccessResponseDTO, ...standardErrors() },
      },
    )
    .get(
      '/prints/covers/:coverId',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.img)
        const result = await prints.getCoverAsset(
          ctx.params.coverId,
          ctx.request.headers.get('if-none-match'),
        )
        if (result.notModified) {
          return new Response(null, {
            status: 304,
            headers: {
              'cache-control': IMMUTABLE_COVER_CACHE,
              etag: result.etag,
              'x-content-type-options': 'nosniff',
            },
          })
        }

        return new Response(new Uint8Array(result.buffer), {
          headers: {
            'content-type': result.contentType,
            'cache-control': IMMUTABLE_COVER_CACHE,
            etag: result.etag,
            'x-content-type-options': 'nosniff',
          },
        })
      },
      {
        params: t.Object({ coverId: IdParam }),
        response: { 200: t.Void(), 304: t.Void(), ...publicErrors() },
      },
    )
    .get(
      '/prints/files/:fileId/download',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.printDownload)
        const file = await prints.getFileAsset(ctx.params.fileId)

        return new Response(file.stream, {
          headers: {
            'content-type': file.contentType,
            'content-length': String(file.sizeBytes),
            'content-disposition': buildContentDisposition(file.fileName),
            'x-content-type-options': 'nosniff',
            'cache-control': 'private, max-age=3600',
          },
        })
      },
      {
        params: t.Object({ fileId: IdParam }),
        response: { 200: t.Void(), ...publicErrors() },
      },
    )
    .get(
      '/prints',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        return await prints.listPrints({
          folderId: ctx.query.folderId,
          includeSubfolders: ctx.query.includeSubfolders,
          search: ctx.query.search,
        })
      },
      {
        query: ListPrintsQueryDTO,
        response: { 200: t.Array(PrintDTO), ...publicErrors() },
      },
    )
    .get(
      '/prints/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)
        return await prints.getPrintById(ctx.params.id)
      },
      {
        params: t.Object({ id: IdParam }),
        response: { 200: PrintDTO, ...publicErrors() },
      },
    )
    .post(
      '/prints',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        return await prints.createPrint(ctx.body)
      },
      {
        body: CreatePrintBodyDTO,
        response: { 200: PrintDTO, ...standardErrors() },
      },
    )
    .patch(
      '/prints/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        return await prints.updatePrint(ctx.params.id, ctx.body)
      },
      {
        params: t.Object({ id: IdParam }),
        body: UpdatePrintBodyDTO,
        response: { 200: PrintDTO, ...standardErrors() },
      },
    )
    .delete(
      '/prints/:id',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        await prints.deletePrint(ctx.params.id)
        return { success: true }
      },
      {
        params: t.Object({ id: IdParam }),
        response: { 200: SuccessResponseDTO, ...standardErrors() },
      },
    )
    .post(
      '/prints/:id/covers',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)

        const file = await readUploadedFile(ctx.request, 'Файл обложки не передан')
        if (file.type && !file.type.startsWith('image/')) {
          throw new BadRequestError('Разрешены только изображения')
        }
        if (file.size > PRINT_MAX_COVER_BYTES) {
          throw new BadRequestError('Обложка слишком большая (максимум 15 МБ)')
        }

        return await prints.uploadCover(ctx.params.id, Buffer.from(await file.arrayBuffer()))
      },
      {
        params: t.Object({ id: IdParam }),
        body: t.Object({ file: t.Optional(t.File()) }),
        parse: () => ({}),
        response: { 200: PrintCoverDTO, ...standardErrors() },
      },
    )
    .patch(
      '/prints/:id/covers/order',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        return await prints.reorderCovers(ctx.params.id, ctx.body.coverIds)
      },
      {
        params: t.Object({ id: IdParam }),
        body: ReorderCoversBodyDTO,
        response: { 200: t.Array(PrintCoverDTO), ...standardErrors() },
      },
    )
    .delete(
      '/prints/:id/covers/:coverId',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        await prints.deleteCover(ctx.params.id, ctx.params.coverId)
        return { success: true }
      },
      {
        params: t.Object({ id: IdParam, coverId: IdParam }),
        response: { 200: SuccessResponseDTO, ...standardErrors() },
      },
    )
    .post(
      '/prints/:id/files',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)

        const file = await readUploadedFile(ctx.request, 'Файл не передан')
        if (file.size > PRINT_MAX_FILE_BYTES) {
          throw new BadRequestError('Файл слишком большой (максимум 50 МБ)')
        }

        return await prints.uploadFile(
          ctx.params.id,
          file.name,
          Buffer.from(await file.arrayBuffer()),
        )
      },
      {
        params: t.Object({ id: IdParam }),
        body: t.Object({ file: t.Optional(t.File()) }),
        parse: () => ({}),
        response: { 200: PrintFileDTO, ...standardErrors() },
      },
    )
    .delete(
      '/prints/:id/files/:fileId',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.write)
        await requireAdmin(ctx.request)
        await prints.deleteFile(ctx.params.id, ctx.params.fileId)
        return { success: true }
      },
      {
        params: t.Object({ id: IdParam, fileId: IdParam }),
        response: { 200: SuccessResponseDTO, ...standardErrors() },
      },
    )
}
