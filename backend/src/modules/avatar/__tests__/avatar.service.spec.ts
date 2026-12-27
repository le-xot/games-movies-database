import { describe, expect, it, mock } from 'bun:test'
import {
  makeBmpFixture,
  makeOversizedPngHeaderFixture,
  makePngFixture,
} from '@backend/__tests__/helpers/image-fixtures'
import { createMock } from '@backend/__tests__/helpers/mock-factory'
import { S3Service } from '@backend/modules/s3/s3.service'
import { BadRequestError } from '@backend/utils/errors'
import {
  AVATAR_PALETTE,
  AvatarService,
  buildDefaultAvatarSvg,
  pickAvatarColor,
} from '../avatar.service'

const TEST_BUCKET = 'test-gmd'

describe('AvatarService default avatar', () => {
  it('picks a stable palette color for the same user id', () => {
    expect(pickAvatarColor('user-1')).toBe(pickAvatarColor('user-1'))
    expect(AVATAR_PALETTE).toContain(pickAvatarColor('user-1'))
    expect(AVATAR_PALETTE).toContain(pickAvatarColor('user-2'))
  })

  it('builds an svg with the uppercase first letter and palette color', () => {
    const svg = buildDefaultAvatarSvg('user-1', 'ivan').toString()
    expect(svg).toContain('>I</text>')
    expect(svg).toContain(pickAvatarColor('user-1'))
  })

  it('supports cyrillic logins and escapes xml', () => {
    expect(buildDefaultAvatarSvg('user-2', 'иван').toString()).toContain('>И</text>')
    expect(buildDefaultAvatarSvg('user-3', '<bob').toString()).toContain('>&lt;</text>')
  })

  it('falls back to ? for an empty login', () => {
    expect(buildDefaultAvatarSvg('user-4', '').toString()).toContain('>?</text>')
  })

  it('uploads the svg directly and deletes a stale webp avatar if present', async () => {
    const s3 = createMock(S3Service)
    s3.uploadFile = mock(() => Promise.resolve()) as any
    s3.fileExists = mock((key: string) => Promise.resolve(key === 'avatars/user-1.webp')) as any
    s3.deleteFile = mock(() => Promise.resolve()) as any
    const service = new AvatarService(s3, { bucket: TEST_BUCKET })

    const result = await service.generateAndStoreDefaultAvatar('user-1', 'ivan')

    expect(result).toContain('/api/avatar/user-1?t=')
    expect(s3.uploadFile).toHaveBeenCalledWith(
      'avatars/user-1.svg',
      expect.any(Buffer),
      TEST_BUCKET,
      'image/svg+xml',
    )
    const uploaded = (s3.uploadFile as ReturnType<typeof mock>).mock.calls[0]?.[1] as Buffer
    expect(uploaded.toString()).toContain('>I</text>')
    expect(s3.fileExists).toHaveBeenCalledWith('avatars/user-1.webp', TEST_BUCKET)
    expect(s3.deleteFile).toHaveBeenCalledWith('avatars/user-1.webp', TEST_BUCKET)
  })
})

describe('AvatarService.processAndStoreAvatar', () => {
  const makeService = () => {
    const s3 = createMock(S3Service)
    s3.uploadFile = mock(() => Promise.resolve()) as any
    s3.fileExists = mock(() => Promise.resolve(false)) as any
    s3.deleteFile = mock(() => Promise.resolve()) as any
    return { service: new AvatarService(s3, { bucket: TEST_BUCKET }), s3 }
  }

  it('rejects a non-image buffer', async () => {
    const { service } = makeService()

    await expect(
      service.processAndStoreAvatar('user-1', Buffer.from('not an image')),
    ).rejects.toThrow(BadRequestError)
  })

  it('rejects an unsupported raster format (bmp)', async () => {
    const { service } = makeService()
    const bmp = makeBmpFixture(10, 10)

    await expect(service.processAndStoreAvatar('user-1', bmp)).rejects.toThrow(BadRequestError)
  })

  it('rejects raw svg uploads', async () => {
    const { service } = makeService()

    await expect(
      service.processAndStoreAvatar('user-1', buildDefaultAvatarSvg('user-1', 'ivan')),
    ).rejects.toThrow(BadRequestError)
  })

  it('rejects images above the pixel limit', async () => {
    const { service } = makeService()
    const bomb = makeOversizedPngHeaderFixture(5001, 5000)

    await expect(service.processAndStoreAvatar('user-1', bomb)).rejects.toThrow(BadRequestError)
  })

  it('stores a valid png as webp and cleans up stale default svg', async () => {
    const { service, s3 } = makeService()
    s3.fileExists = mock((key: string) => Promise.resolve(key === 'avatars/user-1.svg')) as any
    const png = makePngFixture(400, 200)

    const url = await service.processAndStoreAvatar('user-1', png)

    expect(url).toContain('/api/avatar/user-1')
    expect(s3.uploadFile).toHaveBeenCalledWith(
      'avatars/user-1.webp',
      expect.any(Buffer),
      TEST_BUCKET,
      'image/webp',
    )
    const uploaded = (s3.uploadFile as ReturnType<typeof mock>).mock.calls[0]?.[1] as Buffer
    const meta = await new Bun.Image(uploaded).metadata()
    expect(meta.format).toBe('webp')
    expect(meta.width).toBe(256)
    expect(meta.height).toBe(128)
    expect(s3.fileExists).toHaveBeenCalledWith('avatars/user-1.svg', TEST_BUCKET)
    expect(s3.deleteFile).toHaveBeenCalledWith('avatars/user-1.svg', TEST_BUCKET)
  })
})

describe('AvatarService.deleteUserAvatars', () => {
  it('deletes both webp and svg variants under avatars/ when present', async () => {
    const s3 = createMock(S3Service)
    s3.fileExists = mock(() => Promise.resolve(true)) as any
    s3.deleteFile = mock(() => Promise.resolve()) as any
    const service = new AvatarService(s3, { bucket: TEST_BUCKET })

    await service.deleteUserAvatars('user-1')

    expect(s3.fileExists).toHaveBeenCalledWith('avatars/user-1.webp', TEST_BUCKET)
    expect(s3.fileExists).toHaveBeenCalledWith('avatars/user-1.svg', TEST_BUCKET)
    expect(s3.deleteFile).toHaveBeenCalledWith('avatars/user-1.webp', TEST_BUCKET)
    expect(s3.deleteFile).toHaveBeenCalledWith('avatars/user-1.svg', TEST_BUCKET)
  })
})

describe('AvatarService.getAvatar', () => {
  it('returns webp in a single GET when a custom or legacy webp avatar exists', async () => {
    const s3 = createMock(S3Service)
    const bytes = Buffer.from('webp-bytes')
    s3.fileExists = mock(() => Promise.resolve(true)) as any
    s3.getFileBytes = mock((key: string) =>
      Promise.resolve(key === 'avatars/user-1.webp' ? bytes : null),
    ) as any
    const service = new AvatarService(s3, { bucket: TEST_BUCKET })

    const result = await service.getAvatar('user-1')

    expect(result).toEqual({ buffer: bytes, contentType: 'image/webp' })
    expect(s3.getFileBytes).toHaveBeenCalledWith('avatars/user-1.webp', TEST_BUCKET)
    expect(s3.fileExists).not.toHaveBeenCalled()
  })

  it('falls back to svg when only a default svg avatar exists', async () => {
    const s3 = createMock(S3Service)
    const bytes = buildDefaultAvatarSvg('user-1', 'ivan')
    s3.getFileBytes = mock((key: string) =>
      Promise.resolve(key === 'avatars/user-1.svg' ? bytes : null),
    ) as any
    const service = new AvatarService(s3, { bucket: TEST_BUCKET })

    const result = await service.getAvatar('user-1')

    expect(result).toEqual({ buffer: bytes, contentType: 'image/svg+xml' })
    expect(s3.getFileBytes).toHaveBeenCalledWith('avatars/user-1.svg', TEST_BUCKET)
  })

  it('returns null when no avatar exists in S3', async () => {
    const s3 = createMock(S3Service)
    s3.getFileBytes = mock(() => Promise.resolve(null)) as any
    const service = new AvatarService(s3, { bucket: TEST_BUCKET })

    expect(await service.getAvatar('user-1')).toBeNull()
    expect(s3.getFileBytes).toHaveBeenCalledWith('avatars/user-1.webp', TEST_BUCKET)
    expect(s3.getFileBytes).toHaveBeenCalledWith('avatars/user-1.svg', TEST_BUCKET)
  })
})
