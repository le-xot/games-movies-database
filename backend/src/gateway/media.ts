import { createHash } from 'node:crypto'
import { ImageVariant } from '@gmdb/contract'
import { Elysia, t } from 'elysia'
import { apiErrorModels, errorBody, publicErrors } from '@backend/gateway/errors'
import { rateLimitGuard, type RateLimiter } from '@backend/gateway/rate-limit'
import { RATE_LIMITS } from '@backend/utils/rate-limits'

export interface ImageReader {
  getImage(
    urlEncoded: string,
    variant: ImageVariant,
  ): Promise<{ buffer: Uint8Array; contentType: string }>
}

export interface AvatarReader {
  getAvatar(userId: string): Promise<{ buffer: Uint8Array; contentType: string } | null>
}

export interface MediaRouteDeps {
  images: ImageReader
  avatars: AvatarReader
  rateLimit: RateLimiter
}

const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'
const AVATAR_CACHE = 'public, max-age=86400'

export function mediaRoutes({ images, avatars, rateLimit }: MediaRouteDeps) {
  const limit = rateLimitGuard(rateLimit)

  return new Elysia({ name: 'media' })
    .model({ ...apiErrorModels })
    .get(
      '/img',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.img)

        const query = ctx.query as { urlEncoded: string; variant?: ImageVariant }
        const variant = query.variant ?? 'poster'
        const etag = `"${createHash('sha256').update(`${query.urlEncoded}:${variant}`).digest('hex')}"`

        if (ctx.request.headers.get('if-none-match') === etag) {
          return new Response(null, {
            status: 304,
            headers: {
              'cache-control': IMMUTABLE_CACHE,
              etag,
            },
          })
        }

        const { buffer, contentType } = await images.getImage(query.urlEncoded, variant)

        return new Response(new Uint8Array(buffer), {
          headers: {
            'content-type': contentType,
            'cache-control': IMMUTABLE_CACHE,
            etag,
          },
        })
      },
      {
        query: t.Object({
          urlEncoded: t.String({ minLength: 1, maxLength: 2048 }),
          variant: t.Optional(t.Enum(ImageVariant)),
        }),
        response: { 200: t.Void(), 304: t.Void(), ...publicErrors() },
      },
    )
    .get(
      '/avatar/:userId',
      async (ctx) => {
        await limit(ctx, RATE_LIMITS.public)

        const avatar = await avatars.getAvatar(ctx.params.userId)

        if (!avatar) {
          // Контракт обещает `ApiErrorDto` на 404 — пустое тело ему противоречит.
          return new Response(JSON.stringify(errorBody(404, 'Not Found')), {
            status: 404,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          })
        }

        const headers: Record<string, string> = {
          'content-type': avatar.contentType,
          'cache-control': AVATAR_CACHE,
          'x-content-type-options': 'nosniff',
        }
        if (avatar.contentType === 'image/svg+xml') {
          headers['content-security-policy'] = "default-src 'none'; sandbox"
        }

        return new Response(new Uint8Array(avatar.buffer), { headers })
      },
      {
        params: t.Object({
          userId: t.String({ minLength: 1, maxLength: 64, pattern: '^[a-zA-Z0-9_-]+$' }),
        }),
        response: { 200: t.Void(), ...publicErrors() },
      },
    )
}
