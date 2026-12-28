# MODULES OVERVIEW

Доменные сервисы для медиатеки, авторизации и внешних интеграций.

Nest здесь больше нет: модуль — это папка с сервисом и репозиториями. HTTP-слой
живёт в `backend/src/gateway/{домен}.ts`, проводка — в `server/container.ts`.

## MODULE TEMPLATE

Инварианты и ловушки — в корневом `AGENTS.md`; здесь только локальные правила модулей.

- `{name}.service.ts` — бизнес-логика, обычный класс без декораторов
- `repositories/drizzle-{name}.repository.ts` — доступ к БД через `DrizzleService`
- `{name}.types.ts` — доменные типы (интерфейсы); схемы валидации лежат в гейтвее
  (`gateway/<домен>.ts`). Файлы `*.entity.ts` и class-DTO (`*.dto.ts`) запрещены
  (`architecture.spec.ts`)
- хуки `onModuleInit` / `onApplicationBootstrap` / `onModuleDestroy` остались
  по имени с Nest-эпохи: их вызывает `container.init()` / `container.close()`

## MODULE INVENTORY

Счётчик — не-тестовые `.ts` файлы модуля.

| Module                | Files | Purpose                                                                        |
| :-------------------- | :---- | :----------------------------------------------------------------------------- |
| **artifacts**         | 2     | Cloudflare Worker management API client for admin artifacts viewer             |
| **auth**              | 3     | Выпуск JWT, OAuth-state/PKCE, тикеты объединения аккаунтов (роуты — в гейтвее) |
| **avatar**            | 1     | Avatar upload/delete via S3, `Bun.Image` processing + SVG defaults             |
| **cocktail**          | 7     | Каталог ингредиентов, подбор коктейлей, бар пользователя, бот `/bar`           |
| **github**            | 1     | GitHub OAuth & API client for user metadata                                    |
| **img**               | 3     | Image proxy and resizing via `Bun.Image`                                       |
| **kick**              | 1     | Kick API client for user metadata                                              |
| **like**              | 3     | Лайки советов                                                                  |
| **limit**             | 3     | Suggestion quantity constraints                                                |
| **llm**               | 1     | OpenAI-совместимый клиент для генерации погодных сводок                        |
| **print**             | 4     | 3D-мастерская: папки, карточки принтов, WebP-обложки и билд-файлы в S3         |
| **queue**             | 3     | Read-only выдача очереди (`GET /api/queue`)                                    |
| **rating**            | 3     | Оценки записей, средние и топ по пользователям                                 |
| **record**            | 3     | Media entries (games/movies), provider integration                             |
| **records-providers** | 2     | External metadata fetchers (Kinopoisk, Shikimori, IGDB, Steam)                 |
| **s3**                | 1     | S3-compatible storage abstraction (Cloudflare R2 / RustFS)                     |
| **stats**             | 3     | Public records stats (genre/status/grade breakdowns)                           |
| **steam**             | 2     | Steam library sync and IGDB import (admin)                                     |
| **suggestion**        | 3     | Советы зрителей, правила приёма по жанрам (`suggestion_rules`)                 |
| **telegram**          | 9     | Telegram Login (OIDC, PKCE, JWKS), WebApp initData, бот и привязка чата        |
| **twir**              | 1     | External bot webhooks: payload → `UserService`/`SuggestionService`             |
| **twitch**            | 1     | Twitch API client for metadata and validation                                  |
| **user**              | 5     | User CRUD, profile management, косметика, склейка, update-users events         |
| **weather**           | 9     | Open-Meteo (виджет + геокодинг), праздники и ежедневные Telegram-сводки        |
| **wordle**            | 17    | Слово дня, тренировка, лидерборды, статистика, Mini App и уведомления          |

## MODULE INTERACTIONS

- **Database**: `DrizzleService` создаётся один раз в `server/container.ts` и передаётся репозиториям в конструктор (сервисы в БД напрямую не ходят — проверяется `architecture.spec.ts`).
- **Identity**: `resolveUser` достаёт пользователя из cookie `token`, `requireUser` / `requireRole` из `gateway/auth.ts` вызываются прямо в роутах — глобального `AuthGuard` нет.
- **Events**: `DomainEvents` (`backend/src/utils/domain-events.ts`) вместо `EventEmitter2`; сервисы эмитят `update-*`, подписки собирает composition root.
- **Broadcasting**: транспорт — `gateway/ws.ts` (нативный WebSocket на `/ws`); `bridgeWsEvents` подписывает эмиттер на `WsEvents` и пушит кадры клиентам.
- **Rate Limiting**: `rateLimitGuard` + пресеты `RATE_LIMITS` из `utils/rate-limits.ts`, вызов внутри роута; порядок — лимит → auth → роли.
- **Scheduling**: общий `Scheduler` (`backend/src/utils/scheduler.ts`) в `container.ts` запускает обновление погоды (5 мин), очистку stale-игр Wordle (60 мин) и тики уведомлений Wordle/погоды (1 мин).
- **Wiring**: граф зависимостей собирается руками в `createContainer()`:
  - `AuthService` -> `UserService`, `TwitchService`, `KickService`, `GitHubService`
  - `AccountMergeService` -> `UserService`, `AuthService`, Redis
  - `RecordService` -> `RecordsProviders`, `ImgService`, `DrizzleRecordRepository`, `DrizzleRatingRepository`, events
  - `RatingService` -> `DrizzleRatingRepository`, events
  - `LikeService` -> `DrizzleLikeRepository`, events
  - `SuggestionService` -> `RecordsProviders`, `DrizzleSuggestionRepository`, `DrizzleRecordRepository`, events
  - `SteamService` -> `RecordsProviders`, `DrizzleRecordRepository`, events
  - `ArtifactsService` -> `artifacts.le-xot.dev` (Cloudflare Worker API, outbound)
  - `TwirService` -> `UserService`, `SuggestionService`
  - `AvatarService` -> `S3Service`; `UserService` -> `AvatarService`
  - `PrintService` -> `DrizzlePrintRepository`, `S3Service`
  - `ImgService` -> `S3Service`
  - `CocktailBotService` -> `TelegramBotService`, `TelegramLinkService`, `CocktailService`, `UserService`
  - `WordleMiniAppService` -> `TelegramBotService`, `TelegramLinkService`, `UserService`, `WordleService`
  - `TelegramLinkService` -> `TelegramBotService`, `DrizzleTelegramChatRepository`, `UserService`, Redis
  - `WordleNotificationService` -> `TelegramBotService`, `TelegramLinkService`, репозиторий, Redis
  - `WeatherNotificationService` -> `TelegramBotService`, `TelegramLinkService`, репозиторий, `OpenMeteoService`, `HolidaysService`, `LlmService`, Redis
  - `TelegramService` -> `oauth.telegram.org` (OpenID Connect, outbound)

## ANTI-PATTERNS

- **Mapping**: форму ответа держит TypeBox-схема; `server/wiring/` — адаптер порта (сигнатуры,
  presentation-конверсии), а не маппер DTO. Не размазывайте конверсии по роутам.
- **Direct Socket Calls**: сервисы эмитят события через `DomainEvents`, а не трогают WebSocket напрямую.
- **Guard Sprawl**: не переписывайте проверку доступа; используйте `requireUser` / `requireRole` из `gateway/auth.ts`.
- **Throttler**: `@nestjs/throttler` удалён — лимиты ставятся `rateLimitGuard` с пресетами `RATE_LIMITS` в роутах гейтвея.
- **Provider Leaks**: Keep external API keys in `.env`; read `env` only in `server/container.ts` and pass typed config objects into service constructors.
