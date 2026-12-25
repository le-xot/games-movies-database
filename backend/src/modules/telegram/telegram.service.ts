import { Buffer } from 'node:buffer'
import { randomBytes } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
import { fetchJson, HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import {
  TELEGRAM_OIDC_ISSUER,
  TELEGRAM_OIDC_JWKS_URL,
  TELEGRAM_OIDC_TOKEN_URL,
} from './telegram.constants'
import { buildTelegramAuthorizeUrl, createPkcePair, mapTelegramOidcClaims } from './telegram.utils'
import type { TelegramProfile } from './telegram.types'

export interface TelegramOidcConfig {
  clientId?: string | undefined
  clientSecret?: string | undefined
  redirectUri?: string | undefined
}

export class TelegramService {
  private readonly logger = new Logger(TelegramService.name)
  private readonly jwks = createRemoteJWKSet(new URL(TELEGRAM_OIDC_JWKS_URL))

  constructor(private readonly config: TelegramOidcConfig = {}) {}

  get isConfigured(): boolean {
    return Boolean(this.config.clientId && this.config.clientSecret)
  }

  assertConfigured(): void {
    if (!this.isConfigured) {
      throw new ServiceUnavailableError('Telegram auth is not configured')
    }
  }

  createAuthorizationRequest(): { url: string; state: string; codeVerifier: string } {
    const { clientId } = this.requireCredentials()

    const state = randomBytes(16).toString('hex')
    const { verifier, challenge } = createPkcePair()
    const url = buildTelegramAuthorizeUrl({
      clientId,
      redirectUri: this.config.redirectUri ?? '',
      state,
      codeChallenge: challenge,
    })

    return { url, state, codeVerifier: verifier }
  }

  async exchangeCode(code: string, codeVerifier: string): Promise<TelegramProfile> {
    const { clientId, clientSecret } = this.requireCredentials()

    const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')

    let data: { id_token?: string }
    try {
      data = await fetchJson<{ id_token?: string }>(TELEGRAM_OIDC_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${credentials}`,
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: this.config.redirectUri ?? '',
          client_id: clientId,
          code_verifier: codeVerifier,
        }).toString(),
        timeoutMs: 15_000,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        const detail =
          error.status !== null
            ? `(${error.status}): ${error.bodyText.slice(0, 200)}`
            : error.message
        this.logger.warn(`Telegram token exchange failed ${detail}`)
      }
      throw new BadGatewayError('Telegram token exchange failed')
    }

    if (!data?.id_token) {
      throw new BadGatewayError('Telegram did not return an id_token')
    }

    return this.verifyIdToken(data.id_token)
  }

  async verifyIdToken(idToken: string): Promise<TelegramProfile> {
    try {
      const { payload } = await jwtVerify(idToken, this.jwks, {
        issuer: TELEGRAM_OIDC_ISSUER,
        ...(this.config.clientId ? { audience: this.config.clientId } : {}),
      })
      return mapTelegramOidcClaims(payload)
    } catch (error) {
      this.logger.warn(`Telegram id_token verification failed: ${String(error)}`)
      throw new UnauthorizedError('Invalid Telegram id_token')
    }
  }

  private requireCredentials(): { clientId: string; clientSecret: string } {
    this.assertConfigured()

    const clientId = this.config.clientId
    const clientSecret = this.config.clientSecret
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableError('Telegram auth is not configured')
    }
    return { clientId, clientSecret }
  }
}
