import { env } from '@backend/utils/enviroments'
import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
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
  private readonly logger = new Logger(TwitchService.name)

  constructor(private readonly config: TwitchConfig = {}) {}

  async onModuleInit() {
    const clientId = this.config.clientId ?? env.TWITCH_CLIENT_ID
    const clientSecret = this.config.clientSecret ?? env.TWITCH_CLIENT_SECRET
    if (!clientId || !clientSecret) {
      this.logger.warn('Twitch credentials not configured, skipping TwitchService init')
      return
    }
    this.logger.log('Initializing TwitchService and fetching app access token')
    await this.getAppAccessToken()
  }

  async getTwitchUser(accessToken: string): Promise<TwitchUser> {
    const clientId = this.requireClientId()
    const response = await fetch('https://api.twitch.tv/helix/users', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Client-ID': clientId,
      },
      signal: AbortSignal.timeout(TWITCH_FETCH_TIMEOUT_MS),
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new UnauthorizedError('Failed to fetch user data from Twitch')
      }
      throw new BadGatewayError('Failed to fetch user data from Twitch')
    }

    const data = (await response.json()) as { data?: TwitchUser[] }
    const user = data.data?.[0]
    if (!user) {
      throw new BadGatewayError('Twitch returned empty user data')
    }
    return user
  }

  async getAuthorizationCode(code: string): Promise<string> {
    const { clientId, clientSecret } = this.requireCredentials()
    const response = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: this.config.callbackUrl ?? env.TWITCH_CALLBACK_URL,
      }).toString(),
      signal: AbortSignal.timeout(TWITCH_FETCH_TIMEOUT_MS),
    })

    if (!response.ok) {
      if (response.status >= 400 && response.status < 500) {
        throw new UnauthorizedError('Failed to fetch access token from Twitch')
      }
      throw new BadGatewayError('Failed to fetch access token from Twitch')
    }

    const data = (await response.json()) as { access_token?: string }
    if (!data.access_token) {
      throw new BadGatewayError('Twitch did not return an access token')
    }
    return data.access_token
  }

  async getAppAccessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) {
      return this.token.access_token
    }

    try {
      const { clientId, clientSecret } = this.requireCredentials()
      const response = await fetch('https://id.twitch.tv/oauth2/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'client_credentials',
        }).toString(),
        signal: AbortSignal.timeout(TWITCH_FETCH_TIMEOUT_MS),
      })

      if (!response.ok) {
        throw new BadGatewayError('Failed to fetch Twitch app access token')
      }

      const data = (await response.json()) as { access_token?: string; expires_in?: number }
      if (!data.access_token || typeof data.expires_in !== 'number') {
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
      throw error
    }
  }

  private requireClientId(): string {
    const clientId = 'clientId' in this.config ? this.config.clientId : env.TWITCH_CLIENT_ID
    if (!clientId) throw new ServiceUnavailableError('TWITCH_CLIENT_ID is not configured')
    return clientId
  }

  private requireCredentials(): { clientId: string; clientSecret: string } {
    const clientId = 'clientId' in this.config ? this.config.clientId : env.TWITCH_CLIENT_ID
    const clientSecret =
      'clientSecret' in this.config ? this.config.clientSecret : env.TWITCH_CLIENT_SECRET
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableError('Twitch credentials are not configured')
    }
    return { clientId, clientSecret }
  }
}
