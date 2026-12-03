import { env } from '@backend/utils/enviroments'
import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'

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
  constructor(private readonly config: KickConfig = {}) {}
  async getKickUser(accessToken: string): Promise<KickUser> {
    const response = await fetch('https://api.kick.com/public/v1/users', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(KICK_FETCH_TIMEOUT_MS),
    })

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new UnauthorizedError('Failed to fetch user data from Kick')
      }
      throw new BadGatewayError('Failed to fetch user data from Kick')
    }

    const data = (await response.json()) as { data?: KickUser[] }
    const user = data.data?.[0]
    if (!user) {
      throw new BadGatewayError('Kick returned empty user data')
    }
    return user
  }

  async getAuthorizationCode(code: string, codeVerifier: string): Promise<string> {
    const { clientId, clientSecret } = this.requireCredentials()
    const response = await fetch('https://id.kick.com/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: this.config.callbackUrl ?? env.KICK_CALLBACK_URL ?? '',
        code_verifier: codeVerifier,
      }).toString(),
      signal: AbortSignal.timeout(KICK_FETCH_TIMEOUT_MS),
    })

    if (!response.ok) {
      if (response.status >= 400 && response.status < 500) {
        throw new UnauthorizedError('Failed to fetch access token from Kick')
      }
      throw new BadGatewayError('Failed to fetch access token from Kick')
    }

    const data = (await response.json()) as { access_token?: string }
    if (!data.access_token) {
      throw new BadGatewayError('Kick did not return an access token')
    }
    return data.access_token
  }

  private requireCredentials(): { clientId: string; clientSecret: string } {
    const clientId = 'clientId' in this.config ? this.config.clientId : env.KICK_CLIENT_ID
    const clientSecret =
      'clientSecret' in this.config ? this.config.clientSecret : env.KICK_CLIENT_SECRET
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableError('Kick credentials are not configured')
    }
    return { clientId, clientSecret }
  }
}
