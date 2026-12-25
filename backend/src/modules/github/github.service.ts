import { BadGatewayError, ServiceUnavailableError, UnauthorizedError } from '@backend/utils/errors'
import { fetchJson, HttpRequestError } from '@backend/utils/http-client'
import { Logger } from '@backend/utils/logger'
import { isRecord } from '@backend/utils/type-guards'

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
    let raw: unknown
    try {
      raw = await fetchJson('https://api.github.com/user', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': GITHUB_USER_AGENT,
        },
        timeoutMs: GITHUB_FETCH_TIMEOUT_MS,
      })
    } catch (error) {
      if (error instanceof HttpRequestError) {
        if (error.status === 401 || error.status === 403) {
          throw new UnauthorizedError('Failed to fetch user data from GitHub')
        }
        if (error.isInvalidJson) {
          throw new BadGatewayError('GitHub returned invalid user data')
        }
        if (error.isNetworkError) {
          this.logger.warn(`Failed to fetch user data from GitHub: ${error.message}`)
        }
      }
      throw new BadGatewayError('Failed to fetch user data from GitHub')
    }

    if (
      !isRecord(raw) ||
      typeof raw.id !== 'number' ||
      typeof raw.login !== 'string' ||
      !raw.login
    ) {
      throw new BadGatewayError('GitHub returned empty user data')
    }

    return {
      id: raw.id,
      login: raw.login,
      avatar_url: typeof raw.avatar_url === 'string' ? raw.avatar_url : '',
    }
  }

  async getAuthorizationCode(code: string, codeVerifier: string): Promise<string> {
    const { clientId, clientSecret } = this.requireCredentials()
    const redirectUri = this.config.callbackUrl ?? ''
    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      code_verifier: codeVerifier,
      ...(redirectUri ? { redirect_uri: redirectUri } : {}),
    })

    let raw: unknown
    try {
      raw = await fetchJson('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': GITHUB_USER_AGENT,
        },
        body: params.toString(),
        timeoutMs: GITHUB_FETCH_TIMEOUT_MS,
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
          throw new UnauthorizedError('Failed to fetch access token from GitHub')
        }
        if (error.isInvalidJson) {
          throw new BadGatewayError('GitHub returned invalid token payload')
        }
        if (error.isNetworkError) {
          this.logger.warn(`Failed to fetch access token from GitHub: ${error.message}`)
        }
      }
      throw new BadGatewayError('Failed to fetch access token from GitHub')
    }

    if (!isRecord(raw)) {
      throw new BadGatewayError('GitHub returned invalid token payload')
    }
    if (typeof raw.error === 'string' && raw.error) {
      if (GITHUB_CLIENT_TOKEN_ERRORS.has(raw.error)) {
        throw new UnauthorizedError('Failed to fetch access token from GitHub')
      }
      this.logger.warn(`GitHub OAuth token exchange failed: error=${raw.error}`)
      throw new BadGatewayError('Failed to fetch access token from GitHub')
    }
    if (typeof raw.access_token !== 'string' || !raw.access_token) {
      throw new BadGatewayError('GitHub did not return an access token')
    }

    return raw.access_token
  }

  private requireCredentials(): { clientId: string; clientSecret: string } {
    const clientId = this.config.clientId
    const clientSecret = this.config.clientSecret
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableError('GitHub credentials are not configured')
    }
    return { clientId, clientSecret }
  }
}
