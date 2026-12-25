import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
import { fetchJson, HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'

const KICK_FETCH_TIMEOUT_MS = 10_000

interface KickUser {
  user_id: number
  name: string
  email: string
  profile_picture: string
}

export interface KickConfig {
  clientId?: string | undefined
  clientSecret?: string | undefined
  callbackUrl?: string | undefined
}

export class KickService {
  private readonly logger = new Logger(KickService.name)

  constructor(private readonly config: KickConfig = {}) {}

  async getKickUser(accessToken: string): Promise<KickUser> {
    let data: { data?: KickUser[] }
    try {
      data = await fetchJson<{ data?: KickUser[] }>('https://api.kick.com/public/v1/users', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        timeoutMs: KICK_FETCH_TIMEOUT_MS,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        if (error.status === 401 || error.status === 403) {
          throw new UnauthorizedError('Failed to fetch user data from Kick')
        }
        if (error.isNetworkError || error.isInvalidJson) {
          this.logger.warn(`Failed to fetch user data from Kick: ${error.message}`)
        }
      }
      throw new BadGatewayError('Failed to fetch user data from Kick')
    }

    const user = data?.data?.[0]
    if (!user) {
      throw new BadGatewayError('Kick returned empty user data')
    }
    return user
  }

  async getAuthorizationCode(code: string, codeVerifier: string): Promise<string> {
    const { clientId, clientSecret } = this.requireCredentials()
    let data: { access_token?: string }
    try {
      data = await fetchJson<{ access_token?: string }>('https://id.kick.com/oauth/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: this.config.callbackUrl ?? '',
          code_verifier: codeVerifier,
        }).toString(),
        timeoutMs: KICK_FETCH_TIMEOUT_MS,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        if (
          !error.isNetworkError &&
          !error.isInvalidJson &&
          error.status !== null &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 429
        ) {
          throw new UnauthorizedError('Failed to fetch access token from Kick')
        }
        if (error.isNetworkError || error.isInvalidJson) {
          this.logger.warn(`Failed to fetch access token from Kick: ${error.message}`)
        }
      }
      throw new BadGatewayError('Failed to fetch access token from Kick')
    }

    if (!data?.access_token) {
      throw new BadGatewayError('Kick did not return an access token')
    }
    return data.access_token
  }

  private requireCredentials(): { clientId: string; clientSecret: string } {
    const clientId = this.config.clientId
    const clientSecret = this.config.clientSecret
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableError('Kick credentials are not configured')
    }
    return { clientId, clientSecret }
  }
}
