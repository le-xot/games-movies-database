import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
import { fetchJson, HttpRequestError, Singleflight } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'

const TWITCH_FETCH_TIMEOUT_MS = 10_000

interface TwitchToken {
  access_token: string
  expires_in: number
  expiresAt: number
}

interface TwitchUser {
  id: string
  login: string
  profile_image_url: string
}

export interface TwitchConfig {
  clientId?: string | undefined
  clientSecret?: string | undefined
  callbackUrl?: string | undefined
}

export class TwitchService {
  private token: TwitchToken | null = null
  private readonly tokenFlight = new Singleflight<'app', string>()
  private readonly logger = new Logger(TwitchService.name)

  constructor(private readonly config: TwitchConfig = {}) {}

  async onModuleInit() {
    if (!this.config.clientId || !this.config.clientSecret) {
      this.logger.warn('Twitch credentials not configured, skipping TwitchService init')
      return
    }
    this.logger.log('Initializing TwitchService and fetching app access token')
    await this.getAppAccessToken()
  }

  async getTwitchUser(accessToken: string): Promise<TwitchUser> {
    const clientId = this.requireClientId()
    let data: { data?: TwitchUser[] }
    try {
      data = await fetchJson<{ data?: TwitchUser[] }>('https://api.twitch.tv/helix/users', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Client-ID': clientId,
        },
        timeoutMs: TWITCH_FETCH_TIMEOUT_MS,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        if (error.status === 401 || error.status === 403) {
          throw new UnauthorizedError('Failed to fetch user data from Twitch')
        }
        if (error.isNetworkError || error.isInvalidJson) {
          this.logger.warn(`Failed to fetch user data from Twitch: ${error.message}`)
        }
      }
      throw new BadGatewayError('Failed to fetch user data from Twitch')
    }

    const user = data?.data?.[0]
    if (!user) {
      throw new BadGatewayError('Twitch returned empty user data')
    }
    return user
  }

  async getAuthorizationCode(code: string): Promise<string> {
    const { clientId, clientSecret } = this.requireCredentials()
    let data: { access_token?: string }
    try {
      data = await fetchJson<{ access_token?: string }>('https://id.twitch.tv/oauth2/token', {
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
        }).toString(),
        timeoutMs: TWITCH_FETCH_TIMEOUT_MS,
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
          throw new UnauthorizedError('Failed to fetch access token from Twitch')
        }
        if (error.isNetworkError || error.isInvalidJson) {
          this.logger.warn(`Failed to fetch access token from Twitch: ${error.message}`)
        }
      }
      throw new BadGatewayError('Failed to fetch access token from Twitch')
    }

    if (!data?.access_token) {
      throw new BadGatewayError('Twitch did not return an access token')
    }
    return data.access_token
  }

  async getAppAccessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) {
      return this.token.access_token
    }

    return await this.tokenFlight.run('app', async () => {
      if (this.token && Date.now() < this.token.expiresAt) {
        return this.token.access_token
      }

      try {
        const { clientId, clientSecret } = this.requireCredentials()
        const data = await fetchJson<{ access_token?: string; expires_in?: number }>(
          'https://id.twitch.tv/oauth2/token',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
              client_id: clientId,
              client_secret: clientSecret,
              grant_type: 'client_credentials',
            }).toString(),
            timeoutMs: TWITCH_FETCH_TIMEOUT_MS,
          },
        )

        if (!data?.access_token || typeof data.expires_in !== 'number') {
          throw new BadGatewayError('Twitch returned invalid app access token payload')
        }

        this.token = {
          access_token: data.access_token,
          expires_in: data.expires_in,
          expiresAt: Date.now() + (data.expires_in - 60) * 1000,
        }

        return this.token.access_token
      } catch (error) {
        this.logger.error(
          'Error fetching Twitch app access token:',
          error instanceof Error ? error.message : String(error),
        )
        if (error instanceof ServiceUnavailableError || error instanceof BadGatewayError) {
          throw error
        }
        throw new BadGatewayError('Failed to fetch Twitch app access token')
      }
    })
  }

  private requireClientId(): string {
    if (!this.config.clientId)
      throw new ServiceUnavailableError('TWITCH_CLIENT_ID is not configured')
    return this.config.clientId
  }

  private requireCredentials(): { clientId: string; clientSecret: string } {
    if (!this.config.clientId || !this.config.clientSecret) {
      throw new ServiceUnavailableError('Twitch credentials are not configured')
    }
    return { clientId: this.config.clientId, clientSecret: this.config.clientSecret }
  }
}
