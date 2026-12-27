import { describe, expect, it } from 'bun:test'
import { UserRole } from '@gmdb/contract'
import { createTestGateway } from '@backend/__tests__/helpers/gateway-stub'
import { ConflictError } from '@backend/utils/errors'
import type { GatewayUser } from '@backend/gateway/auth'
import type { PrintFolder, PrintItem } from '@backend/modules/print/print.types'

const NOW = '2026-12-28T00:00:00.000Z'

const ADMIN_USER: GatewayUser = {
  id: 'admin-1',
  login: 'lexot',
  role: UserRole.ADMIN,
  profileImageUrl: '/api/avatar/admin-1',
  color: '#38bdf8',
  hasCustomAvatar: false,
  avatarFrameId: null,
  createdAt: NOW,
}

const REGULAR_USER: GatewayUser = {
  ...ADMIN_USER,
  id: 'user-1',
  login: 'viewer',
  role: UserRole.USER,
}

const SAMPLE_FOLDER: PrintFolder = {
  id: 'folder-1',
  parentId: null,
  name: 'Органайзеры',
  slug: 'organayzery',
  sortOrder: 0,
  printCount: 1,
  createdAt: NOW,
  updatedAt: NOW,
}

const SAMPLE_PRINT: PrintItem = {
  id: 'print-1',
  folderId: 'folder-1',
  title: 'Лоток для болтиков',
  description: 'PETG',
  sourceUrl: 'https://makerworld.com/en/models/42',
  covers: [
    {
      id: 'cover-1',
      printId: 'print-1',
      url: '/api/prints/covers/cover-1',
      sortOrder: 0,
      createdAt: NOW,
    },
  ],
  files: [
    {
      id: 'file-1',
      printId: 'print-1',
      fileName: 'tray.3mf',
      ext: '3mf',
      sizeBytes: 128,
      downloadUrl: '/api/prints/files/file-1/download',
      createdAt: NOW,
    },
  ],
  createdAt: NOW,
  updatedAt: NOW,
}

function buildApp(user: GatewayUser | null) {
  return createTestGateway({
    auth: { resolve: async (token) => (token === 'valid' ? user : null) },
    prints: {
      listFolders: async () => [SAMPLE_FOLDER],
      createFolder: async (input) => ({
        ...SAMPLE_FOLDER,
        id: 'folder-new',
        name: input.name,
      }),
      updateFolder: async (id, input) => ({
        ...SAMPLE_FOLDER,
        id,
        name: input.name ?? SAMPLE_FOLDER.name,
      }),
      deleteFolder: async (id) => {
        if (id === 'non-empty') throw new ConflictError('Нельзя удалить непустую папку')
      },
      listPrints: async () => [SAMPLE_PRINT],
      getPrintById: async () => SAMPLE_PRINT,
      createPrint: async (input) => ({ ...SAMPLE_PRINT, id: 'print-new', title: input.title }),
      updatePrint: async (id, input) => ({
        ...SAMPLE_PRINT,
        id,
        title: input.title ?? SAMPLE_PRINT.title,
      }),
      deletePrint: async () => {},
      uploadCover: async (printId) => ({
        id: 'cover-new',
        printId,
        url: '/api/prints/covers/cover-new',
        sortOrder: 1,
        createdAt: NOW,
      }),
      reorderCovers: async () => SAMPLE_PRINT.covers,
      deleteCover: async () => {},
      getCoverAsset: async (_coverId, ifNoneMatch) => {
        const etag = '"cover-etag-1"'
        if (ifNoneMatch === etag) return { notModified: true, etag }
        return {
          notModified: false,
          buffer: Buffer.from('RIFFxxxxWEBP'),
          contentType: 'image/webp',
          etag,
        }
      },
      uploadFile: async (printId, fileName, buffer) => ({
        id: 'file-new',
        printId,
        fileName,
        ext: '3mf',
        sizeBytes: buffer.byteLength,
        downloadUrl: '/api/prints/files/file-new/download',
        createdAt: NOW,
      }),
      deleteFile: async () => {},
      getFileAsset: async () => ({
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('3mf-binary'))
            controller.close()
          },
        }),
        fileName: 'лоток v1.3mf',
        ext: '3mf',
        contentType: 'model/3mf',
        sizeBytes: 10,
      }),
    },
  })
}

describe('prints gateway', () => {
  it('serves folders, prints, covers (with ETag/304) and file downloads publicly', async () => {
    const app = buildApp(null)

    const foldersRes = await app.handle(new Request('http://localhost/prints/folders'))
    expect(foldersRes.status).toBe(200)
    expect(await foldersRes.json()).toEqual([SAMPLE_FOLDER])

    const listRes = await app.handle(
      new Request('http://localhost/prints?folderId=folder-1&includeSubfolders=true'),
    )
    expect(listRes.status).toBe(200)
    expect(await listRes.json()).toEqual([SAMPLE_PRINT])

    const coverRes = await app.handle(new Request('http://localhost/prints/covers/cover-1'))
    expect(coverRes.status).toBe(200)
    expect(coverRes.headers.get('content-type')).toBe('image/webp')
    expect(coverRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(coverRes.headers.get('x-content-type-options')).toBe('nosniff')
    const etag = coverRes.headers.get('etag')
    expect(etag).toBe('"cover-etag-1"')

    const notModifiedRes = await app.handle(
      new Request('http://localhost/prints/covers/cover-1', {
        headers: { 'if-none-match': etag! },
      }),
    )
    expect(notModifiedRes.status).toBe(304)

    const downloadRes = await app.handle(
      new Request('http://localhost/prints/files/file-1/download'),
    )
    expect(downloadRes.status).toBe(200)
    expect(downloadRes.headers.get('content-disposition')).toContain('attachment;')
    expect(downloadRes.headers.get('content-disposition')).toContain("filename*=UTF-8''")
    expect(downloadRes.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await downloadRes.text()).toBe('3mf-binary')
  })

  it('rejects anonymous (401) and non-admin (403) mutations', async () => {
    const anonApp = buildApp(null)
    const userApp = buildApp(REGULAR_USER)

    const anonRes = await anonApp.handle(
      new Request('http://localhost/prints/folders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Test' }),
      }),
    )
    expect(anonRes.status).toBe(401)

    const userRes = await userApp.handle(
      new Request('http://localhost/prints', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: 'token=valid' },
        body: JSON.stringify({ title: 'Test' }),
      }),
    )
    expect(userRes.status).toBe(403)
  })

  it('rejects unauthenticated multipart uploads before reading request body', async () => {
    const anonApp = buildApp(null)
    for (const path of ['/prints/print-1/covers', '/prints/print-1/files']) {
      let bodyRead = false
      const unconsumedStream = new ReadableStream<Uint8Array>(
        {
          pull() {
            bodyRead = true
            throw new Error('Body must not be read before auth/rate-limit')
          },
        },
        { highWaterMark: 0 },
      )
      const request = new Request(`http://localhost${path}`, {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=test' },
        body: unconsumedStream,
      })
      const res = await anonApp.handle(request)
      expect(res.status).toBe(401)
      expect(request.bodyUsed).toBe(false)
      expect(bodyRead).toBe(false)
    }
  })

  it('allows ADMIN to manage folders, prints, covers, and build files', async () => {
    const app = buildApp(ADMIN_USER)
    const cookie = 'token=valid'

    const createFolderRes = await app.handle(
      new Request('http://localhost/prints/folders', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ name: 'Декор' }),
      }),
    )
    expect(createFolderRes.status).toBe(200)
    expect((await createFolderRes.json()).name).toBe('Декор')

    const conflictDeleteRes = await app.handle(
      new Request('http://localhost/prints/folders/non-empty', {
        method: 'DELETE',
        headers: { cookie },
      }),
    )
    expect(conflictDeleteRes.status).toBe(409)

    const coverForm = new FormData()
    coverForm.set(
      'file',
      new File([new Uint8Array([137, 80, 78, 71])], 'c.png', { type: 'image/png' }),
    )
    const uploadCoverRes = await app.handle(
      new Request('http://localhost/prints/print-1/covers', {
        method: 'POST',
        headers: { cookie },
        body: coverForm,
      }),
    )
    expect(uploadCoverRes.status).toBe(200)
    expect((await uploadCoverRes.json()).id).toBe('cover-new')

    const fileForm = new FormData()
    fileForm.set('file', new File([new Uint8Array([1, 2, 3])], 'stand.3mf'))
    const uploadFileRes = await app.handle(
      new Request('http://localhost/prints/print-1/files', {
        method: 'POST',
        headers: { cookie },
        body: fileForm,
      }),
    )
    expect(uploadFileRes.status).toBe(200)
    expect((await uploadFileRes.json()).fileName).toBe('stand.3mf')
  })
})
