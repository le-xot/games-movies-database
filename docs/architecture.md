# Архитектура

В проде бэкенд (API + WebSocket) и фронтенд (SPA + SEO-сервер) работают в отдельных контейнерах за Traefik. Ниже — как устроен код и почему.

## Общая картина

```
┌─────────────────────┐        Eden Treaty (типы из `App`)        ┌──────────────────────────┐
│  Vue 3 SPA          │ ────────────────────────────────────────► │  Elysia gateway /api     │
│  frontend/src       │ ◄──────────── JSON по схемам ──────────── │  backend/src/gateway     │
└─────────┬───────────┘                                           └────────────┬─────────────┘
          │ ws://.../ws                                                        │ порты (интерфейсы)
          ▼                                                                    ▼
┌─────────────────────┐                                           ┌──────────────────────────┐
│  useWebSocket       │ ◄──── { event, payload } ──────────────── │  server/wiring + modules │
│  frontend/composables│                                          │  доменные сервисы        │
└─────────────────────┘                                           └────────────┬─────────────┘
                                                                               ▼
                                                                  ┌──────────────────────────┐
                                                                  │ DrizzleService → Postgres│
                                                                  └──────────────────────────┘
```

## Слои

| Слой      | Где                                            | Отвечает за                                                         | Не знает про         |
| --------- | ---------------------------------------------- | ------------------------------------------------------------------- | -------------------- |
| Транспорт | `backend/src/server/http.ts`                   | префикс `/api`, WebSocket `/ws`, CORS, security-заголовки, JSON-404 | домен                |
| Гейтвей   | `backend/src/gateway/`                         | роуты, схемы TypeBox, коды ответов, лимиты, gard'ы                  | как устроен сервис   |
| Проводка  | `backend/src/server/wiring/`                   | адаптеры портов: сигнатуры и presentation-конверсии (даты)          | бизнес-логику        |
| Домен     | `backend/src/modules/`                         | бизнес-логика, репозитории, события                                 | HTTP, Elysia, cookie |
| Данные    | `backend/src/database/`, `database/src/schema` | пул соединений, схема, миграции                                     | HTTP-формы           |
| Контракт  | `contract/` (`@gmdb/contract`)                 | enum'ы, WS-события, косметика, расчёт оценок, `parseWsMessage`      | всё остальное        |

Направление зависимостей — `server → gateway → modules`. Единственное исключение: гейтвей может
импортировать из `modules/` чистые функции и константы (`assertOAuthState`, `TELEGRAM_OIDC_*`),
но не сервисы.

## Composition root

`createContainer()` (`backend/src/server/container.ts`) собирает всё руками: `new` сервисов,
`new` репозиториев, один `DrizzleService`, один `RedisClient`, один `DomainEvents`. DI-контейнера нет.

- Сервисы регистрируются в `Lifecycle` там же, где создаются: `lifecycle.add(new X(...))`.
  Хуки `onModuleInit` / `onApplicationBootstrap` / `onModuleDestroy` (имена остались с Nest-эпохи)
  вызываются в порядке регистрации; отдельного списка `started`/`stoppable` больше нет, поэтому
  забыть сервис с таймером или прогревом нельзя.
- Хуки вызывает `container.init()` / `container.close()`. Ошибка в хуке не роняет старт: пишем
  warning и живём дальше.
- `main.ts` на `SIGTERM`/`SIGINT` делает `app.stop()` (новые соединения не принимаются) и
  `container.close()` (закрываются пул Postgres и Redis).

## Жизненный цикл запроса

1. `onRequest` в `http.ts` ставит security-заголовки и CORS-origin, если он в списке `CORS_ORIGINS`
2. Запрос попадает в `/api` → роут гейтвея
3. `rateLimitGuard(rateLimit)` в каждом роут-плагине — фикс-окно в Redis по ключу
   `rl:{METHOD} {path}:{ip}` (путь из `ctx.route`, не из URL — параметры в ключ не попадают;
   IP — из `X-Real-Ip` или последнего хопа `X-Forwarded-For`; при недоступном Redis работает
   fail-open с таймаутом 250 мс)
4. Аутентификация: `resolveUser` читает JWT из cookie `token`; `requireUser` / `requireRole`
   бросают 401/403
5. Порт из `wiring/` превращает query/body в аргументы сервиса
6. Доменный сервис работает с репозиторием и эмитит событие в `DomainEvents`
7. Ответ проверяется схемой TypeBox; несоответствие — 500 и запись в лог (это баг сервера,
   а не клиента)
8. Ошибки собираются в одном месте — `onError` в `backend/src/gateway/index.ts` — и превращаются в конверт
   `ApiErrorDto`

Порядок «лимит → auth → роли» зафиксирован тестами: сначала дешёвая проверка, потом работа.

## Форма данных

Схема TypeBox — единственный источник типов фронта: Eden выводит их из `export type App`.
Поэтому наружу уходит ровно то, что описано в схеме.

- **Даты — ISO-строки на всей глубине.** Колонки объявлены через `isoTimestamp`
  (`database/src/schema/timestamp.ts`), сущности уже несут `string`, конвертации на выходе нет.
- **`t.Date()` и `t.Transform` в ответах запрещены**: первый ломает контракт (`type: "Date"`),
  второй делает `static` типом `Date`, а по проводу придёт строка.
- **`t.Unsafe` в схемах ответа запрещён** — ломает рантайм-валидацию TypeBox.
- **`null` в ответе** Elysia отдаёт пустым телом; для nullable нужен явный `Response('null')`.
- **Прямые схемы TypeBox**: в роутах используются прямые ссылки на TypeBox-константы без `t.Ref` и
  реестров `.model(...)`, поэтому Elysia сама приводит query-параметры к числам и массивам.
- **Enum'ы — из `@gmdb/contract`.** TypeBox-схемы собираются штатным `t.Enum` (`backend/src/gateway/models.ts`),
  `pgEnum` — те же константы; совпадение множеств проверяет `backend/src/gateway/__tests__/enum-sources.spec.ts`.
  Порядок значений в БД исторический, порядок отображения задаёт контракт.

## Аутентификация и роли

- JWT в httpOnly cookie `token`, подпись — `backend/src/modules/auth/auth.service.ts`, проверка —
  `backend/src/gateway/jwt-authenticator.ts`
- Провайдеры: Twitch (OAuth), Kick (OAuth + PKCE), GitHub (OAuth + PKCE), Telegram (OpenID Connect + PKCE, cookie
  `tg_oidc_*`). Роуты — `backend/src/gateway/auth-oauth.ts`, сессия — `backend/src/gateway/auth-session.ts`
- Роли: `ADMIN`, `USER_ROLES` (обычный пользователь + админ), `RATER_ROLES`. Глобального
  guard'а нет — каждый роут вызывает `requireRole` явно
- Публичные роуты не вызывают `requireUser`, но могут звать `resolveUser` ради персонализации
  (например, `GET /records` отдаёт оценки зрителя, если он залогинен)

## Ошибки

Все ошибки — один конверт:

```json
{ "statusCode": 404, "message": "Not Found", "error": "Not Found" }
```

- Домен и гейтвей бросают `HttpError`-подклассы из `backend/src/utils/errors.ts` (`BadRequestError`,
  `NotFoundError`, …); `onError` в `backend/src/gateway/index.ts` превращает их в конверт. Generic `Error`
  на клиентских ветках запрещён — он станет 500.
- `standardErrors()` — для защищённых роутов (400/401/403/404/409/429/500),
  `publicErrors()` — без 401/403
- Неизвестный путь под `/api` отдаёт JSON-конверт `ApiErrorDto`, а не plain-text 404

## Логирование и конфигурация

- Единственный фасад — `Logger` (`backend/src/utils/logger.ts`): контекст в префиксе, уровни
  `debug | info | warn | error`. Уровень берётся из `LOG_LEVEL` (devDefault — `debug`) и
  задаётся один раз в `main.ts` через `configureLogger`.
- `console.*` вне логгера разрешён только в `main.ts`, скриптах и тестовых харнессах —
  это проверяет oxlint (`eslint/no-console`) в `.oxlintrc.json`.
- `process.env` читается только в `backend/src/utils/env.ts`, а сам `backend/src/utils/env.ts` импортируется только в
  `backend/src/main.ts` и `backend/src/server/container.ts` — сервисы получают типизированный конфиг через конструктор.
  Нарушение ловит `backend/src/__tests__/architecture.spec.ts`.

## WebSocket

- Нативный WS на Bun, путь `/ws` (`backend/src/gateway/ws.ts`), одна комната, Socket.IO нет
- Сервисы эмитят доменные события в `DomainEvents`; `bridgeWsEvents` подписывается на них и
  рассылает кадры `{ event, payload }` всем клиентам
- Клиент ничего не отправляет на сервер; после реконнекта фронт догоняет состояние
  (`websocket-resync`), а не полагается на пропущенные кадры
- Список событий и payload'ов — в `contract/src/ws.ts` (см. [api.md](api.md#websocket))

## Контракт с фронтом

- `backend/src/gateway/index.ts` экспортирует `export type App`; фронт берёт его через
  `import type { App } from '@backend/gateway'` — в бандл ничего не попадает
- `frontend/src/lib/api.ts` — `treaty<App>()`; `unwrap()` / `assertOk()` достают данные или
  бросают `Response` с телом ошибки
- Имена доменных типов для фронта — `backend/src/api-types.ts` (ручные алиасы, не кодоген)
- Enum'ы и WS-события — `@gmdb/contract`, общий пакет для бэкенда и фронта; там же каталог
  косметики профиля (рамки-чекпоинты и пороги условий): бэкенд валидирует по нему id и решает,
  что открыто, фронт по нему рендерит

## Данные

- Postgres 17, Drizzle ORM, схема в `database/src/schema/`, SQL-миграции в `database/migrations/`
- Миграции генерируются только `bun db:generate`; CI падает на drift
- В проде миграции применяет one-shot сервис `migrations` до старта `backend`, а бутстрап
  справочников (`database/src/seed/seed.ts`) идемпотентно засеивает `cocktails`, `wordle`,
  `suggestion_rules` и `limits`, не перезаписывая существующие прод-значения
- Локаль БД — `C`, поэтому регистронезависимое сравнение, поиск, сортировка и уникальный индекс
  логина (`users_login_lower_key`) используют `COLLATE "pg_c_utf8"` (`backend/src/database/collation.ts`)
- Удаление `users` и `records` каскадно чистит дочерние строки на уровне БД (`ON DELETE CASCADE`)
- JSONB-колонки объявлены через `bunJsonb` (`database/src/schema/jsonb.ts`) рядом с `isoTimestamp` — это предотвращает двойную сериализацию `Bun.SQL`
- Enum'ы — `@gmdb/contract` → `pgEnum` (`@gmdb/database`)

## Тесты по слоям

| Что                                     | Где                                  | Чем поднимается                    |
| --------------------------------------- | ------------------------------------ | ---------------------------------- |
| Общий контракт (enum'ы, WS, рейтинги)   | `contract/src/__tests__/`            | `bun run test:contract`            |
| Схема БД и безопасность миграций        | `database/src/__tests__/`            | `bun run test:database`            |
| Гейтвей: коды, конверты, лимиты, gard'ы | `backend/src/gateway/__tests__/`     | `bun test`, моки                   |
| Домен, утилиты и архитектурные ловушки  | `backend/src/**/__tests__/`          | `bun test`                         |
| Репозитории на реальном Postgres        | `backend/src/__integration__/`       | `RUN_DB_TESTS=1`, БД `lists_test`  |
| Фронт и SEO-сервер                      | `frontend/{src,server}/**/*.spec.ts` | `bun --filter=./frontend run test` |
| Пользовательские сценарии               | `frontend/e2e/`                      | Playwright, свои порты 3100/5273   |
| Скрипты, `verify` и doc-drift           | `scripts/__tests__/`                 | `bun run test:scripts`             |

## Прод

- Три отдельных образа: `backend/Dockerfile` (API + WS, порт `3000`), `frontend/Dockerfile`
  (собранный SPA + лёгкий Bun-сервер статики и SEO `frontend/server/` без `node_modules`,
  порт `8080`) и `database/Dockerfile` (one-shot миграции)
- Kubernetes-манифесты в `deploy/kubernetes/` (неймспейс `lexot`): `backend`, `frontend` (`x2` +
  `PDB`), `migrations` (Argo CD `Sync` Job в `sync-wave: -1`), `redis`, `dbx`,
  `cloudflared`, `Certificate/gmd-tls` и `IngressRoute/gmd-https` (`/api` и `/ws` → `backend`, остальное → `frontend`; `gmd-http` редиректит HTTP → HTTPS)
- PostgreSQL — внешний HA-кластер (`main-pg-rw.databases.svc:5432`, БД `lists`)
- S3-хранилище — внешний Cloudflare R2 (общий бакет `S3_BUCKET` с префиксами `images/` и `avatars/`; в локальном dev — RustFS в `docker-compose.dev.yml`)
- Секреты (`deploy/kubernetes/secrets/*.sops.yaml`, SOPS + age) расшифровываются KSOPS на стороне
  Argo CD в `sync-wave: -2` с суффиксом хэша (перекат подов при изменении секретов); контейнер
  `frontend` секретов не получает
- Трейсинг: `backend` экспортирует OTLP/HTTP JSON (`OTEL_EXPORTER_OTLP_ENDPOINT=http://alloy.observability.svc:4318`) в общий Grafana Alloy DaemonSet, который подставляет проверенный `k8s.namespace.name` по IP пира и пересылает спаны в VictoriaTraces
- Деплой: релизы по SemVer-тегам `vX.Y.Z` (`master` гоняет только CI) — сборка и публикация всех
  3 GHCR-образов с тегом `vX.Y.Z` → GitOps через ветку `production` → Argo CD sync (`Synced /
  Healthy`) → автогенерация GitHub Release

## Как добавить домен

1. `backend/src/modules/<домен>/` — сервис (обычный класс, зависимости в конструктор) и
   репозиторий через `DrizzleService`
2. `backend/src/gateway/<домен>.ts` — интерфейс порта, TypeBox-модели, `publicErrors()` /
   `standardErrors()`, роуты с лимитом и gard'ами
3. `backend/src/server/wiring/<группа>.ts` — адаптер порта: query/body → аргументы сервиса и
   presentation-конверсии (даты/локаль). Форму ответа держит TypeBox-схема
4. `backend/src/server/container.ts` — создать сервис через `lifecycle.add(new X(...))`
   (хуки подхватятся сами), развернуть порт в `deps`
5. `backend/src/gateway/index.ts` — `.use(<домен>Routes(deps))`
6. Если нужен realtime — эмитить событие в `DomainEvents` и добавить его в `contract/src/ws.ts`
7. Тесты: юнит на сервис и роуты, при работе с БД — интеграционный спек
8. Если поменялся контракт, env или команды — обновить [api.md](api.md), [configuration.md](configuration.md) и [getting-started.md](getting-started.md)
