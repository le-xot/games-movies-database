import { describe, expect, it } from 'bun:test'
import { setAssetCacheHeaders } from '../static-cache-headers'

describe('setAssetCacheHeaders', () => {
  it('sets immutable cache control for hashed assets', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, '/app/frontend/dist/assets/index-Dg3RdX1P.js')

    expect(headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  })

  it('leaves index.html revalidatable', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, '/app/frontend/dist/index.html')

    expect(headers.get('cache-control')).toBeNull()
  })

  it('does not treat lookalike directories as hashed assets', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, '/app/frontend/dist/my-assets/app.js')

    expect(headers.get('cache-control')).toBeNull()
  })

  it('does not treat an ancestor directory named assets as the build output', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, '/var/www/assets/site/dist/index.html')

    expect(headers.get('cache-control')).toBeNull()
  })

  it('matches hashed assets under dist/assets on any platform separator', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, 'C:\\app\\frontend\\dist\\assets\\index-Dg3RdX1P.js')

    expect(headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
  })

  it('keeps public images cached between visits', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, '/app/frontend/dist/images/lexot.webp')

    expect(headers.get('cache-control')).toBe('public, max-age=86400')
  })

  it('matches public images on any platform separator', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, 'C:\\app\\frontend\\dist\\images\\lexot.webp')

    expect(headers.get('cache-control')).toBe('public, max-age=86400')
  })

  it('does not treat lookalike image directories as build images', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, '/app/frontend/dist/my-images/lexot.webp')

    expect(headers.get('cache-control')).toBeNull()
  })

  it('caches self-hosted fonts, icons, and favicons', () => {
    const fontHeaders = new Headers()
    setAssetCacheHeaders(fontHeaders, '/app/frontend/dist/fonts/inter.woff2')
    expect(fontHeaders.get('cache-control')).toBe('public, max-age=604800')

    const iconHeaders = new Headers()
    setAssetCacheHeaders(iconHeaders, '/app/frontend/dist/icons/services/twitch.svg')
    expect(iconHeaders.get('cache-control')).toBe('public, max-age=86400')

    const favHeaders = new Headers()
    setAssetCacheHeaders(favHeaders, '/app/frontend/dist/favicon.ico')
    expect(favHeaders.get('cache-control')).toBe('public, max-age=86400')
  })

  it('supports custom static root directory names when root is provided', () => {
    const headers = new Headers()

    setAssetCacheHeaders(headers, '/srv/public/fonts/inter.woff2', '/srv/public')

    expect(headers.get('cache-control')).toBe('public, max-age=604800')
  })
})
