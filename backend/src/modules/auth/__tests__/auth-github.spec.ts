import { beforeEach, describe, expect, it, mock } from 'bun:test'
import { jwtVerify } from 'jose'
import { ConflictError } from '@backend/utils/errors'
import { AuthService } from '../auth.service'
import type { GitHubService } from '@backend/modules/github/github.service'
import type { KickService } from '@backend/modules/kick/kick.service'
import type { TwitchService } from '@backend/modules/twitch/twitch.service'
import type { UserService } from '@backend/modules/user/user.service'

const JWT_SECRET = 'test-secret'

describe('AuthService github oauth', () => {
  let service: AuthService
  let userService: {
    upsertUser: ReturnType<typeof mock>
    linkPlatformAccount: ReturnType<typeof mock>
  }
  let githubService: {
    getAuthorizationCode: ReturnType<typeof mock>
    getGitHubUser: ReturnType<typeof mock>
  }

  const githubUser = {
    id: 101,
    login: 'octocat',
    avatar_url: 'https://avatars.githubusercontent.com/u/101?v=4',
  }

  beforeEach(() => {
    userService = {
      upsertUser: mock(() => Promise.resolve({ id: 'user-1' })),
      linkPlatformAccount: mock(() => Promise.resolve({ status: 'linked' })),
    }
    githubService = {
      getAuthorizationCode: mock(() => Promise.resolve('gho_access_token')),
      getGitHubUser: mock(() => Promise.resolve(githubUser)),
    }
    service = new AuthService(
      JWT_SECRET,
      userService as unknown as UserService,
      {} as unknown as TwitchService,
      {} as unknown as KickService,
      githubService as unknown as GitHubService,
    )
  })

  it('upserts the user and returns a signed jwt on callback', async () => {
    const jwt = await service.handleGitHubCallback('code-1', 'verifier-1')
    const { payload } = await jwtVerify(jwt, new TextEncoder().encode(JWT_SECRET))

    expect(payload['id']).toBe('user-1')
    expect(githubService.getAuthorizationCode).toHaveBeenCalledWith('code-1', 'verifier-1')
    expect(githubService.getGitHubUser).toHaveBeenCalledWith('gho_access_token')
    expect(userService.upsertUser).toHaveBeenCalledWith(
      '101',
      {
        login: 'octocat',
        platformAvatar: 'https://avatars.githubusercontent.com/u/101?v=4',
      },
      'GITHUB',
    )
  })

  it('links the github account to the current user', async () => {
    const linked = await service.linkGitHubAccount('user-1', 'code-2', 'verifier-2')

    expect(linked).toEqual({ status: 'linked' })
    expect(userService.linkPlatformAccount).toHaveBeenCalledWith('user-1', {
      platform: 'GITHUB',
      platformUserId: '101',
      platformLogin: 'octocat',
      platformAvatar: 'https://avatars.githubusercontent.com/u/101?v=4',
    })
  })

  it('propagates ConflictError when github is already linked', async () => {
    userService.linkPlatformAccount = mock(() =>
      Promise.reject(new ConflictError('This platform is already linked to your account')),
    )

    await expect(service.linkGitHubAccount('user-1', 'code-2', 'verifier-2')).rejects.toThrow(
      ConflictError,
    )
  })
})
