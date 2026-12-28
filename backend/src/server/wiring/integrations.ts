import {
  toTelegramProfile,
  verifyTelegramWebAppInitData,
} from '@backend/modules/telegram/telegram-webapp'
import type { GatewayDeps } from '@backend/gateway'
import type { OAuthConfig, OAuthLinkOutcome } from '@backend/gateway/auth-oauth-helpers'
import type { ArtifactsService } from '@backend/modules/artifacts/artifacts.service'
import type { AccountMergeService } from '@backend/modules/auth/account-merge.service'
import type { AuthService } from '@backend/modules/auth/auth.service'
import type { AvatarService } from '@backend/modules/avatar/avatar.service'
import type { ImgService } from '@backend/modules/img/img.service'
import type { LimitService } from '@backend/modules/limit/limit.service'
import type { SteamService } from '@backend/modules/steam/steam.service'
import type { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import type { TelegramLinkService } from '@backend/modules/telegram/telegram-link.service'
import type { TelegramService } from '@backend/modules/telegram/telegram.service'
import type { TwirService } from '@backend/modules/twir/twir.service'
import type { LinkPlatformResult } from '@backend/modules/user/user.types'

export interface IntegrationServices {
  limits: LimitService
  twir: TwirService
  /** Ключ бота TWIR: пустая строка означает «интеграция выключена». */
  twirApiKey: string | undefined
  images: ImgService
  avatars: AvatarService
  steam: SteamService
  artifacts: ArtifactsService
  auth: AuthService
  accountMerge: AccountMergeService
  telegram: TelegramService
  telegramBot: TelegramBotService
  telegramLink: TelegramLinkService
  telegramBotToken: string | undefined
  devLoginEnabled: boolean
  oauthConfig: OAuthConfig
}

/** Внешние интеграции: OAuth, Steam, артефакты, картинки, лимиты, TWIR. */
export function integrationPorts({
  limits,
  twir,
  twirApiKey,
  images,
  avatars,
  steam,
  artifacts,
  auth,
  accountMerge,
  telegram,
  telegramBot,
  telegramLink,
  telegramBotToken,
  devLoginEnabled,
  oauthConfig,
}: IntegrationServices): Pick<
  GatewayDeps,
  | 'limits'
  | 'twir'
  | 'twirApiKey'
  | 'images'
  | 'avatars'
  | 'steam'
  | 'artifacts'
  | 'oauth'
  | 'oauthConfig'
  | 'telegramWebhook'
  | 'telegramNotifications'
> {
  const resolveLinkOutcome = async (
    userId: string,
    result: LinkPlatformResult,
    previousMergeToken?: string,
  ): Promise<OAuthLinkOutcome> => {
    if (result.status === 'conflict') {
      const mergeToken = await accountMerge.createPendingMerge(
        userId,
        result.existingUserId,
        result.platform,
        result.platformUserId,
        previousMergeToken,
      )
      return { status: 'merge_required', mergeToken }
    }
    return { status: 'linked' }
  }

  return {
    limits: {
      list: () => limits.getLimits(),
      change: (input) => limits.changeLimit(input),
    },
    twir: {
      createSuggestion: (input) => twir.createSuggestionWithTwir(input),
    },
    twirApiKey,
    images: {
      getImage: (urlEncoded, variant) => images.getImageContent(urlEncoded, variant),
    },
    avatars,
    steam: {
      getGames: () => steam.getGamesWithDuplicates(),
      importGames: (games, userId) => steam.importGames(games, userId),
    },
    artifacts,
    oauth: {
      exchangeTwitch: (code) => auth.handleTwitchCallback(code),
      exchangeKick: (code, verifier) => auth.handleKickCallback(code, verifier),
      exchangeGitHub: (code, verifier) => auth.handleGitHubCallback(code, verifier),
      linkTwitch: async (userId, code, previousMergeToken) =>
        await resolveLinkOutcome(
          userId,
          await auth.linkTwitchAccount(userId, code),
          previousMergeToken,
        ),
      linkKick: async (userId, code, verifier, previousMergeToken) =>
        await resolveLinkOutcome(
          userId,
          await auth.linkKickAccount(userId, code, verifier),
          previousMergeToken,
        ),
      linkGitHub: async (userId, code, verifier, previousMergeToken) =>
        await resolveLinkOutcome(
          userId,
          await auth.linkGitHubAccount(userId, code, verifier),
          previousMergeToken,
        ),
      createTelegramRequest: () => telegram.createAuthorizationRequest(),
      exchangeTelegram: (code, verifier) => telegram.exchangeCode(code, verifier),
      loginTelegram: (profile) => auth.handleTelegramOidcLogin(profile),
      linkTelegram: async (userId, profile, previousMergeToken) =>
        await resolveLinkOutcome(
          userId,
          await auth.linkTelegramOidc(userId, profile),
          previousMergeToken,
        ),
      // Без токена бота Mini App войти не может — как и OIDC-вход: тогда роут
      // честно отвечает 401, а не падает на пустом HMAC-ключе.
      verifyTelegramWebApp: (initData) => {
        const user = verifyTelegramWebAppInitData(initData, telegramBotToken ?? '')

        return user ? toTelegramProfile(user) : null
      },
      ...(devLoginEnabled ? { loginDev: () => auth.loginDev() } : {}),
    },
    oauthConfig,
    telegramWebhook: telegramBot,
    telegramNotifications: telegramLink,
  }
}
