import { AccountPlatform } from '@gmdb/contract'
import { SignJWT } from 'jose'
import { formatTelegramLogin } from '@backend/modules/telegram/telegram.utils'
import { NotFoundError } from '@backend/utils/errors'
import { Logger } from '@backend/utils/logger'
import type { GitHubService } from '@backend/modules/github/github.service'
import type { KickService } from '@backend/modules/kick/kick.service'
import type { TelegramProfile } from '@backend/modules/telegram/telegram.types'
import type { TwitchService } from '@backend/modules/twitch/twitch.service'
import type { UserService } from '@backend/modules/user/user.service'
import type { LinkPlatformResult, UserDomain } from '@backend/modules/user/user.types'

const TOKEN_TTL = '30d'

export class AuthService {
  private readonly logger = new Logger(AuthService.name)
  constructor(
    private readonly jwtSecret: string,
    private readonly userService: UserService,
    private readonly twitch: TwitchService,
    private readonly kick: KickService,
    private readonly github: GitHubService,
  ) {}

  private async signJwt(userId: string, tokenVersion = 0): Promise<string> {
    return await new SignJWT({ id: userId, tv: tokenVersion })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime(TOKEN_TTL)
      .sign(new TextEncoder().encode(this.jwtSecret))
  }

  private async completeLogin(provider: string, user: UserDomain): Promise<string> {
    const token = await this.signJwt(user.id, user.tokenVersion ?? 0)
    this.logger.log(`${provider} auth completed for userId=${user.id}`)
    return token
  }

  /** Выпускает свежий JWT с текущим `tokenVersion` пользователя (например, после unlink). */
  async issueSessionToken(userId: string): Promise<string | null> {
    const user = await this.userService.getUserById(userId)
    if (!user) return null
    return await this.signJwt(user.id, user.tokenVersion ?? 0)
  }

  async handleTwitchCallback(code: string) {
    const authorizationCode = await this.twitch.getAuthorizationCode(code)
    const twitchUser = await this.twitch.getTwitchUser(authorizationCode)

    const user = await this.userService.upsertUser(
      twitchUser.id,
      {
        login: twitchUser.login,
        platformAvatar: twitchUser.profile_image_url,
      },
      AccountPlatform.TWITCH,
    )

    return this.completeLogin('Twitch', user)
  }

  async handleKickCallback(code: string, codeVerifier: string) {
    const accessToken = await this.kick.getAuthorizationCode(code, codeVerifier)
    const kickUser = await this.kick.getKickUser(accessToken)

    const user = await this.userService.upsertUser(
      kickUser.user_id.toString(),
      {
        login: kickUser.name,
        platformAvatar: kickUser.profile_picture,
      },
      AccountPlatform.KICK,
    )

    return this.completeLogin('Kick', user)
  }

  async linkKickAccount(
    userId: string,
    code: string,
    codeVerifier: string,
  ): Promise<LinkPlatformResult> {
    const accessToken = await this.kick.getAuthorizationCode(code, codeVerifier)
    const kickUser = await this.kick.getKickUser(accessToken)

    return await this.userService.linkPlatformAccount(userId, {
      platform: AccountPlatform.KICK,
      platformUserId: kickUser.user_id.toString(),
      platformLogin: kickUser.name,
      platformAvatar: kickUser.profile_picture,
    })
  }

  async handleGitHubCallback(code: string, codeVerifier: string) {
    const accessToken = await this.github.getAuthorizationCode(code, codeVerifier)
    const githubUser = await this.github.getGitHubUser(accessToken)

    const user = await this.userService.upsertUser(
      githubUser.id.toString(),
      {
        login: githubUser.login,
        platformAvatar: githubUser.avatar_url || undefined,
      },
      AccountPlatform.GITHUB,
    )

    return this.completeLogin('GitHub', user)
  }

  async linkGitHubAccount(
    userId: string,
    code: string,
    codeVerifier: string,
  ): Promise<LinkPlatformResult> {
    const accessToken = await this.github.getAuthorizationCode(code, codeVerifier)
    const githubUser = await this.github.getGitHubUser(accessToken)

    return await this.userService.linkPlatformAccount(userId, {
      platform: AccountPlatform.GITHUB,
      platformUserId: githubUser.id.toString(),
      platformLogin: githubUser.login,
      platformAvatar: githubUser.avatar_url || undefined,
    })
  }

  async linkTwitchAccount(userId: string, code: string): Promise<LinkPlatformResult> {
    const accessToken = await this.twitch.getAuthorizationCode(code)
    const twitchUser = await this.twitch.getTwitchUser(accessToken)

    return await this.userService.linkPlatformAccount(userId, {
      platform: AccountPlatform.TWITCH,
      platformUserId: twitchUser.id,
      platformLogin: twitchUser.login,
      platformAvatar: twitchUser.profile_image_url,
    })
  }

  async handleTelegramOidcLogin(profile: TelegramProfile): Promise<string> {
    const user = await this.userService.upsertUser(
      profile.id,
      { login: formatTelegramLogin(profile), platformAvatar: profile.photoUrl },
      AccountPlatform.TELEGRAM,
    )

    return this.completeLogin('Telegram', user)
  }

  async linkTelegramOidc(userId: string, profile: TelegramProfile): Promise<LinkPlatformResult> {
    return await this.userService.linkPlatformAccount(userId, {
      platform: AccountPlatform.TELEGRAM,
      platformUserId: profile.id,
      platformLogin: formatTelegramLogin(profile),
      platformAvatar: profile.photoUrl,
    })
  }

  /** Локальный вход в режиме разработки: выдаёт токен существующему админу из dev-БД. */
  async loginDev(): Promise<string> {
    const admin = await this.userService.getAdminUser()
    if (!admin) throw new NotFoundError('В локальной базе нет пользователя с ролью ADMIN')

    return this.completeLogin('Dev', admin)
  }
}
