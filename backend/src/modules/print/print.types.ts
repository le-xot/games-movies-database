export interface PrintFolder {
  id: string
  parentId: string | null
  name: string
  slug: string
  sortOrder: number
  printCount: number
  createdAt: string
  updatedAt: string
}

export interface PrintCover {
  id: string
  printId: string
  url: string
  sortOrder: number
  createdAt: string
}

export interface PrintCoverRow {
  id: string
  printId: string
  storageKey: string
  sortOrder: number
  createdAt: string
}

export interface PrintFile {
  id: string
  printId: string
  fileName: string
  ext: string
  sizeBytes: number
  downloadUrl: string
  createdAt: string
}

export interface PrintFileRow {
  id: string
  printId: string
  storageKey: string
  fileName: string
  ext: string
  sizeBytes: number
  createdAt: string
}

export interface PrintItem {
  id: string
  folderId: string | null
  title: string
  description: string | null
  sourceUrl: string | null
  covers: PrintCover[]
  files: PrintFile[]
  createdAt: string
  updatedAt: string
}

export interface PrintFolderCreateInput {
  name: string
  parentId?: string | null | undefined
  sortOrder?: number | undefined
}

export interface PrintFolderUpdateInput {
  name?: string | undefined
  parentId?: string | null | undefined
  sortOrder?: number | undefined
}

export interface PrintCreateInput {
  title: string
  description?: string | null | undefined
  sourceUrl?: string | null | undefined
  folderId?: string | null | undefined
}

export interface PrintUpdateInput {
  title?: string | undefined
  description?: string | null | undefined
  sourceUrl?: string | null | undefined
  folderId?: string | null | undefined
}

export interface PrintListQuery {
  folderId?: string | undefined
  includeSubfolders?: boolean | undefined
  search?: string | undefined
}

export interface PrintCoverAsset {
  buffer: Buffer
  contentType: 'image/webp'
  etag: string
}

export type PrintCoverLookupResult =
  | { notModified: true; etag: string }
  | ({ notModified: false } & PrintCoverAsset)

export interface PrintFileAsset {
  stream: ReadableStream<Uint8Array>
  fileName: string
  ext: string
  contentType: string
  sizeBytes: number
}
