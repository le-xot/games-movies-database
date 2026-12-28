import { createGateway, type GatewayDeps } from '@backend/gateway'

const EMPTY_STATS = {
  total: 0,
  byGenre: [],
  byStatus: [],
  byGrade: [],
  byFriendsGrade: [],
  byGenreStatus: [],
  byGenreGrade: [],
  byFriendsGenreGrade: [],
}

/**
 * Гейтвей с заглушками на всё, что не важно конкретному тесту. Каждый тест
 * переопределяет только то, что проверяет.
 */
export function createTestGateway(overrides: Partial<GatewayDeps> = {}) {
  return createGateway({
    weather: { getWeatherData: async () => null },
    weatherNotifications: {
      searchCities: async () => [],
      getStatus: async () => {
        throw new Error('weatherNotifications.getStatus не заглушен')
      },
      updateSettings: async () => {
        throw new Error('weatherNotifications.updateSettings не заглушен')
      },
      sendTestNow: async () => ({ ok: true }),
      preview: async () => {
        throw new Error('weatherNotifications.preview не заглушен')
      },
    },
    stats: { getRecordsStats: async () => EMPTY_STATS },
    queue: { getQueue: async () => ({ games: [], videos: [] }) },
    likes: {
      createLike: async () => {
        throw new Error('createLike не заглушен')
      },
      deleteLike: async () => {
        throw new Error('deleteLike не заглушен')
      },
    },
    records: {
      createFromLink: async () => {
        throw new Error('createFromLink не заглушен')
      },
      findById: async () => {
        throw new Error('findById не заглушен')
      },
      patch: async () => {
        throw new Error('patch не заглушен')
      },
      updatePoster: async () => {
        throw new Error('updatePoster не заглушен')
      },
      remove: async () => {
        throw new Error('remove не заглушен')
      },
      getAll: async () => ({ records: [], total: 0 }),
    },
    ratings: {
      rate: async () => {
        throw new Error('rate не заглушен')
      },
      unrate: async () => {
        throw new Error('unrate не заглушен')
      },
      getMy: async () => ({ items: [], total: 0 }),
      getUser: async () => ({ items: [], total: 0 }),
      getFriends: async () => ({ members: [] }),
    },
    users: {
      getAll: async () => [],
      getOwner: async () => null,
      getById: async () => null,
      getAccounts: async () => [],
      remove: async () => {},
      merge: async () => ({
        accountsMoved: 0,
        accountsDropped: 0,
        likesMoved: 0,
        likesDropped: 0,
        ratingsMoved: 0,
        ratingsDropped: 0,
        suggestionsMoved: 0,
        wordleGamesMoved: 0,
        wordleGamesDropped: 0,
      }),
    },
    suggestions: {
      list: async () => [],
      create: async () => ({ title: '', genre: 'GAME' }),
      remove: async () => {},
      getRules: async () => [],
      setRule: async (genre, permission) => ({ genre, permission }),
    },
    limits: {
      list: async () => [],
      change: async (input) => input,
    },
    twir: {
      createSuggestion: async () => ({ title: '', genre: 'GAME' }),
    },
    twirApiKey: undefined,
    images: {
      getImage: async () => ({ buffer: new Uint8Array(), contentType: 'image/webp' }),
    },
    avatars: {
      getAvatar: async () => null,
    },
    steam: {
      getGames: async () => ({ games: [], existingAppIds: [] }),
      importGames: async () => ({ created: [], failed: [] }),
    },
    artifacts: {
      list: async () => ({ artifacts: [], cursor: null, listComplete: true }),
      remove: async (id) => ({ deleted: true, id }),
    },
    oauth: {
      exchangeTwitch: async () => {
        throw new Error('exchangeTwitch не заглушен')
      },
      exchangeKick: async () => {
        throw new Error('exchangeKick не заглушен')
      },
      exchangeGitHub: async () => {
        throw new Error('exchangeGitHub не заглушен')
      },
      linkTwitch: async () => ({ status: 'linked' }),
      linkKick: async () => ({ status: 'linked' }),
      linkGitHub: async () => ({ status: 'linked' }),
      createTelegramRequest: () => ({
        url: 'https://t.me/auth',
        state: 'state',
        codeVerifier: 'verifier',
      }),
      exchangeTelegram: async () => {
        throw new Error('exchangeTelegram не заглушен')
      },
      loginTelegram: async () => {
        throw new Error('loginTelegram не заглушен')
      },
      linkTelegram: async () => ({ status: 'linked' }),
      verifyTelegramWebApp: () => null,
    },
    oauthConfig: {
      twitchClientId: 'twitch-client',
      twitchCallbackUrl: 'http://localhost/api/auth/twitch/callback',
      kickClientId: 'kick-client',
      kickCallbackUrl: 'http://localhost/api/auth/kick/callback',
      githubClientId: 'github-client',
      githubCallbackUrl: 'http://localhost/auth/callback/github',
      telegramCallbackUrl: 'http://localhost/auth/callback/telegram',
      production: false,
    },
    authSession: {
      getAccounts: async () => [],
      unlinkAccount: async () => {},
      updateLogin: async () => {
        throw new Error('updateLogin не заглушен')
      },
      getCustomization: async () => {
        throw new Error('getCustomization не заглушен')
      },
      updateCustomization: async () => {
        throw new Error('updateCustomization не заглушен')
      },
      deleteUser: async () => {},
      uploadAvatar: async () => {
        throw new Error('uploadAvatar не заглушен')
      },
      deleteAvatar: async () => {
        throw new Error('deleteAvatar не заглушен')
      },
    },
    authMerge: {
      getPending: async () => null,
      cancelPending: async () => {},
      confirmMerge: async () => {
        throw new Error('authMerge.confirmMerge не заглушен')
      },
    },
    wordle: {
      getState: async () => {
        throw new Error('getState не заглушен')
      },
      makeGuess: async () => {
        throw new Error('makeGuess не заглушен')
      },
      getStats: async () => {
        throw new Error('getStats не заглушен')
      },
      getLeaderboard: async () => {
        throw new Error('getLeaderboard не заглушен')
      },
      getPracticeState: async () => null,
      startPractice: async () => {
        throw new Error('startPractice не заглушен')
      },
      makePracticeGuess: async () => {
        throw new Error('makePracticeGuess не заглушен')
      },
      giveUpPractice: async () => {
        throw new Error('giveUpPractice не заглушен')
      },
    },
    wordleNotifications: {
      getStatus: async () => {
        throw new Error('getStatus не заглушен')
      },
      updateSettings: async () => {
        throw new Error('updateSettings не заглушен')
      },
    },
    cocktails: {
      getCatalog: async () => ({ shelves: [] }),
      match: async () => [],
      getBar: async () => ({ ingredientIds: [] }),
      setBar: async (_userId, ingredientIds) => ({ ingredientIds }),
    },
    prints: {
      listFolders: async () => [],
      createFolder: async () => {
        throw new Error('prints.createFolder не заглушен')
      },
      updateFolder: async () => {
        throw new Error('prints.updateFolder не заглушен')
      },
      deleteFolder: async () => {},
      listPrints: async () => [],
      getPrintById: async () => {
        throw new Error('prints.getPrintById не заглушен')
      },
      createPrint: async () => {
        throw new Error('prints.createPrint не заглушен')
      },
      updatePrint: async () => {
        throw new Error('prints.updatePrint не заглушен')
      },
      deletePrint: async () => {},
      uploadCover: async () => {
        throw new Error('prints.uploadCover не заглушен')
      },
      reorderCovers: async () => [],
      deleteCover: async () => {},
      getCoverAsset: async () => {
        throw new Error('prints.getCoverAsset не заглушен')
      },
      uploadFile: async () => {
        throw new Error('prints.uploadFile не заглушен')
      },
      deleteFile: async () => {},
      getFileAsset: async () => {
        throw new Error('prints.getFileAsset не заглушен')
      },
    },
    telegramWebhook: {
      getWebhookSecret: () => null,
      handleUpdate: async () => {},
    },
    telegramNotifications: {
      createLink: async () => ({ url: '' }),
      disconnect: async () => {},
    },
    health: { isReady: async () => true },
    auth: { resolve: async () => null },
    rateLimit: { hit: async () => ({ allowed: true, retryAfterSeconds: 0 }) },
    ...overrides,
  })
}
