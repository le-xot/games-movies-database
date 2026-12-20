import { ImgVariant } from '@backend/modules/img/img-variant'
import {
  toTelegramProfile,
  verifyTelegramWebAppInitData,
} from '@backend/modules/telegram/telegram-webapp'
import { env } from '@backend/utils/enviroments'
import type { GatewayDeps } from '@backend/gateway'
import type { ArtifactsService } from '@backend/modules/artifacts/artifacts.service'
import type { AuthService } from '@backend/modules/auth/auth.service'
import type { AvatarService } from '@backend/modules/avatar/avatar.service'
import type { ImgService } from '@backend/modules/img/img.service'
import type { LimitService } from '@backend/modules/limit/limit.service'
import type { SteamService } from '@backend/modules/steam/steam.service'
import type { TelegramBotService } from '@backend/modules/telegram/telegram-bot.service'
import type { TelegramLinkService } from '@backend/modules/telegram/telegram-link.service'
import type { TelegramService } from '@backend/modules/telegram/telegram.service'
import type { TwirService } from '@backend/modules/twir/twir.service'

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
  telegram: TelegramService
  telegramBot: TelegramBotService
  telegramLink: TelegramLinkService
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
  telegram,
  telegramBot,
  telegramLink,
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
      getImage: (urlEncoded, variant) =>
        images.getImageContent(
          urlEncoded,
          variant === 'avatar' ? ImgVariant.AVATAR : ImgVariant.POSTER,
        ),
    },
    avatars: {
      getAvatar: (userId) => avatars.getAvatar(userId),
    },
    steam: {
      getGames: async () => {
        const [games, existing] = await Promise.all([
          steam.getOwnedGames(),
          steam.findDuplicateGames(),
        ])

        return {
          games,
          existingAppIds: games
            .filter((game) => steam.isDuplicate(game, existing))
            .map((game) => String(game.appid)),
        }
      },
      importGames: (games, userId) =>
        steam.importGames(
          games.map((game) => ({
            appId: game.appId,
            status: game.status,
            ...(game.grade !== undefined && game.grade !== null ? { grade: game.grade } : {}),
          })),
          userId,
        ),
    },
    artifacts: {
      list: (options) => artifacts.list(options),
      remove: (id) => artifacts.remove(id),
    },
    oauth: {
      exchangeTwitch: (code) => auth.handleTwitchCallback(code),
      exchangeKick: (code, verifier) => auth.handleKickCallback(code, verifier),
      exchangeGitHub: (code, verifier) => auth.handleGitHubCallback(code, verifier),
      linkTwitch: async (userId, code) => {
        await auth.linkTwitchAccount(userId, code)
      },
      linkKick: async (userId, code, verifier) => {
        await auth.linkKickAccount(userId, code, verifier)
      },
      linkGitHub: async (userId, code, verifier) => {
        await auth.linkGitHubAccount(userId, code, verifier)
      },
      createTelegramRequest: () => telegram.createAuthorizationRequest(),
      exchangeTelegram: (code, verifier) => telegram.exchangeCode(code, verifier),
      loginTelegram: (profile) => auth.handleTelegramOidcLogin(profile),
      linkTelegram: async (userId, profile) => {
        await auth.linkTelegramOidc(userId, profile)
      },
      // Без токена бота Mini App войти не может — как и OIDC-вход: тогда роут
      // честно отвечает 401, а не падает на пустом HMAC-ключе.
      verifyTelegramWebApp: (initData) => {
        const user = verifyTelegramWebAppInitData(initData, env.TELEGRAM_BOT_TOKEN ?? '')

        return user ? toTelegramProfile(user) : null
      },
      ...(env.NODE_ENV !== 'production' ? { loginDev: () => auth.loginDev() } : {}),
    },
    oauthConfig: {
      twitchClientId: env.TWITCH_CLIENT_ID ?? '',
      twitchCallbackUrl: env.TWITCH_CALLBACK_URL,
      kickClientId: env.KICK_CLIENT_ID ?? '',
      kickCallbackUrl: env.KICK_CALLBACK_URL ?? '',
      githubClientId: env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET ? env.GITHUB_CLIENT_ID : '',
      githubCallbackUrl: env.GITHUB_CALLBACK_URL ?? '',
      telegramCallbackUrl: env.TELEGRAM_CALLBACK_URL,
      production: env.NODE_ENV === 'production',
    },
    telegramWebhook: {
      getWebhookSecret: () => telegramBot.getWebhookSecret(),
      handleUpdate: (update) => telegramBot.handleUpdate(update),
    },
    telegramNotifications: {
      createLink: (userId) => telegramLink.createLink(userId),
      disconnect: (userId) => telegramLink.disconnect(userId),
    },
  }
}
