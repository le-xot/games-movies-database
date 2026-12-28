import { afterEach, describe, expect, it } from 'bun:test'
import { getImageUrl, isImageReady, preloadImage, preloadImageUrl } from './image'

class FakeImage {
  static instances: FakeImage[] = []
  src = ''
  complete = false
  naturalWidth = 0
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  decodeCalls = 0

  constructor() {
    FakeImage.instances.push(this)
  }

  decode() {
    this.decodeCalls += 1
    return Promise.resolve()
  }
}

const originalImage = globalThis.Image

afterEach(() => {
  FakeImage.instances = []
  globalThis.Image = originalImage
})

describe('isImageReady', () => {
  it('returns false without an image element', () => {
    expect(isImageReady(null)).toBe(false)
    expect(isImageReady(undefined)).toBe(false)
  })

  it('returns false while the browser still fetches the picture', () => {
    expect(isImageReady({ complete: false, naturalWidth: 0 })).toBe(false)
  })

  it('returns false for a broken picture', () => {
    expect(isImageReady({ complete: true, naturalWidth: 0 })).toBe(false)
  })

  it('returns true when the browser already has the picture', () => {
    expect(isImageReady({ complete: true, naturalWidth: 300 })).toBe(true)
  })
})

describe('preloadImage', () => {
  it('ignores empty URLs and missing Image constructor', () => {
    globalThis.Image = FakeImage as unknown as typeof Image
    preloadImage(null)
    preloadImage(undefined)
    preloadImage('')
    expect(FakeImage.instances).toHaveLength(0)

    globalThis.Image = undefined as unknown as typeof Image
    expect(() => preloadImage('https://cdn.example/ssr.jpg')).not.toThrow()
  })

  it('preloads via /api/img proxy and deduplicates repeat calls', async () => {
    globalThis.Image = FakeImage as unknown as typeof Image
    const url = 'https://cdn.example/poster-dedupe.jpg'

    preloadImage(url)
    preloadImage(url)

    expect(FakeImage.instances).toHaveLength(1)
    const img = FakeImage.instances[0]
    expect(img.src).toBe(getImageUrl(url))

    img.onload?.()
    await Promise.resolve()
    expect(img.decodeCalls).toBe(1)

    preloadImage(url)
    expect(FakeImage.instances).toHaveLength(1)
  })

  it('allows retrying after an image load error', () => {
    globalThis.Image = FakeImage as unknown as typeof Image
    const url = 'https://cdn.example/poster-retry.jpg'

    preloadImage(url)
    expect(FakeImage.instances).toHaveLength(1)

    FakeImage.instances[0].onerror?.()

    preloadImage(url)
    expect(FakeImage.instances).toHaveLength(2)
  })
})

describe('preloadImageUrl', () => {
  it('preloads direct same-origin URLs without proxying and deduplicates repeats', async () => {
    globalThis.Image = FakeImage as unknown as typeof Image
    const src = '/api/prints/covers/cover-1'

    preloadImageUrl(src)
    preloadImageUrl(src)
    preloadImageUrl(null)
    preloadImageUrl('')

    expect(FakeImage.instances).toHaveLength(1)
    expect(FakeImage.instances[0]?.src).toBe(src)

    FakeImage.instances[0]?.onload?.()
    await Promise.resolve()
    expect(FakeImage.instances[0]?.decodeCalls).toBe(1)

    preloadImageUrl(src)
    expect(FakeImage.instances).toHaveLength(1)
  })

  it('retries direct URL preload after an error', () => {
    globalThis.Image = FakeImage as unknown as typeof Image
    const src = '/api/prints/covers/cover-retry'

    preloadImageUrl(src)
    expect(FakeImage.instances).toHaveLength(1)

    FakeImage.instances[0]?.onerror?.()

    preloadImageUrl(src)
    expect(FakeImage.instances).toHaveLength(2)
  })
})
