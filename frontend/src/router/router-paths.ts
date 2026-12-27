export const ROUTER_PATHS = {
  home: '/',
  db: '/db',
  pc: '/pc',
  studio: '/studio',
  studioRecords: '/studio/records',
  studioSuggestions: '/studio/suggestions',
  studioUsers: '/studio/users',
  studioMerge: '/studio/merge',
  studioSteam: '/studio/steam',
  studioArtifacts: '/studio/artifacts',
  dbGames: '/db/games',
  dbAnime: '/db/anime',
  dbMovie: '/db/movie',
  dbCartoon: '/db/cartoon',
  dbSeries: '/db/series',
  dbSuggestion: '/db/suggestion',
  dbStats: '/db/stats',
  friends: '/db/friends',
  myRatings: '/db/ratings/my',
  userRatings: '/db/users/:id/ratings',
  prints: '/prints',
  wordle: '/wordle',
  bar: '/bar',
  wordleMiniApp: '/tg/wordle',
  authTwitch: '/auth/callback/twitch',
  authKick: '/auth/callback/kick',
  authGithub: '/auth/callback/github',
  authTelegram: '/auth/callback/telegram',
  notFound: '/:pathMatch(.*)*',
} as const

export type RouterPath = (typeof ROUTER_PATHS)[keyof typeof ROUTER_PATHS]

/**
 * Единственный источник имён маршрутов (кроме жанровых — они в реестре жанров):
 * `RouteNamedMap` в `types/vue-router.d.ts` выводится из этой таблицы, а dev-проверка
 * в `router.ts` — из её ключей. Новый маршрут = запись здесь + в `router.ts`.
 */
export const ROUTE_TABLE = {
  'home-layout': ROUTER_PATHS.home,
  home: ROUTER_PATHS.home,
  pc: ROUTER_PATHS.pc,
  db: ROUTER_PATHS.db,
  studio: ROUTER_PATHS.studio,
  'studio-records': ROUTER_PATHS.studioRecords,
  'studio-suggestions': ROUTER_PATHS.studioSuggestions,
  'studio-users': ROUTER_PATHS.studioUsers,
  'studio-merge': ROUTER_PATHS.studioMerge,
  'studio-steam': ROUTER_PATHS.studioSteam,
  'studio-artifacts': ROUTER_PATHS.studioArtifacts,
  suggestion: ROUTER_PATHS.dbSuggestion,
  stats: ROUTER_PATHS.dbStats,
  friends: ROUTER_PATHS.friends,
  'my-ratings': ROUTER_PATHS.myRatings,
  'user-ratings': ROUTER_PATHS.userRatings,
  prints: ROUTER_PATHS.prints,
  wordle: ROUTER_PATHS.wordle,
  bar: ROUTER_PATHS.bar,
  'wordle-miniapp': ROUTER_PATHS.wordleMiniApp,
  'auth-twitch': ROUTER_PATHS.authTwitch,
  'auth-kick': ROUTER_PATHS.authKick,
  'auth-github': ROUTER_PATHS.authGithub,
  'auth-telegram': ROUTER_PATHS.authTelegram,
  'not-found': ROUTER_PATHS.notFound,
} as const

export type RouteName = keyof typeof ROUTE_TABLE
