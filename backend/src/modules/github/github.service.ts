import { env } from '@backend/utils/enviroments'
import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'

const GITHUB_FETCH_TIMEOUT_MS = 10_000
const GITHUB_USER_AGENT = 'games-movies-database'
const GITHUB_CLIENT_TOKEN_ERRORS = new Set([
  'bad_verification_code',
  'access_denied',
  'unverified_user_email',
  'invalid_grant',
])

interface GitHubUser {
  id: number
  login: string
  avatar_url: string
}

export interface GitHubConfig {
  clientId?: string | undefined
  clientSecret?: string | undefined
  callbackUrl?: string | undefined
}

export class GitHubService {
  private readonly logger = new Logger(GitHubService.name)

  constructor(private readonly config: GitHubConfig = {}) {}

  async getGitHubUser(accessToken: string): Promise<GitHubUser> {
    const response = await this.fetchOrThrow(
      'https://api.github.com/user',
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': GITHUB_USER_AGENT,
        },
        signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
      },
      'Failed to fetch user data from GitHub',
    )

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new UnauthorizedError('Failed to fetch user data from GitHub')
      }
      throw new BadGatewayError('Failed to fetch user data from GitHub')
    }

    const data = await this.readJsonObject(response, 'GitHub returned invalid user data')
    if (typeof data.id !== 'number' || typeof data.login !== 'string' || !data.login) {
      throw new BadGatewayError('GitHub returned empty user data')
    }

    return {
      id: data.id,
      login: data.login,
      avatar_url: typeof data.avatar_url === 'string' ? data.avatar_url : '',
    }
  }

  async getAuthorizationCode(code: string, codeVerifier: string): Promise<string> {
    const { clientId, clientSecret } = this.requireCredentials()
    const redirectUri =
      ('callbackUrl' in this.config ? this.config.callbackUrl : env.GITHUB_CALLBACK_URL) ?? ''
    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: codeVerifier,
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    })

    const response = await this.fetchOrThrow(
      'https://github.com/login/oauth/access_token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': GITHUB_USER_AGENT,
        },
        body: params.toString(),
        signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
      },
      'Failed to fetch access token from GitHub',
    )

    if (!response.ok) {
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        throw new UnauthorizedError('Failed to fetch access token from GitHub')
      }
      throw new BadGatewayError('Failed to fetch access token from GitHub')
    }

    const data = await this.readJsonObject(response, 'GitHub returned invalid token payload')
    if (typeof data.error === 'string' && data.error) {
      if (GITHUB_CLIENT_TOKEN_ERRORS.has(data.error)) {
        throw new UnauthorizedError('Failed to fetch access token from GitHub')
      }
      this.logger.warn(`GitHub OAuth token exchange failed: error=${data.error}`)
      throw new BadGatewayError('Failed to fetch access token from GitHub')
    }
    if (typeof data.access_token !== 'string' || !data.access_token) {
      throw new BadGatewayError('GitHub did not return an access token')
    }

    return data.access_token
  }

  private async fetchOrThrow(
    url: string,
    init: RequestInit,
    errorMessage: string,
  ): Promise<Response> {
    try {
      return await fetch(url, init)
    } catch (error) {
      this.logger.warn(`${errorMessage}: ${error instanceof Error ? error.message : String(error)}`)
      throw new BadGatewayError(errorMessage)
    }
  }

  private async readJsonObject(
    response: Response,
    errorMessage: string,
  ): Promise<Record<string, unknown>> {
    let parsed: unknown
    try {
      parsed = await response.json()
    } catch {
      throw new BadGatewayError(errorMessage)
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new BadGatewayError(errorMessage)
    }
    return parsed as Record<string, unknown>
  }

  private requireCredentials(): { clientId: string; clientSecret: string } {
    const clientId = 'clientId' in this.config ? this.config.clientId : env.GITHUB_CLIENT_ID
    const clientSecret =
      'clientSecret' in this.config ? this.config.clientSecret : env.GITHUB_CLIENT_SECRET
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableError('GitHub credentials are not configured')
    }
    return { clientId, clientSecret }
  }
}
