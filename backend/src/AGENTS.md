# BACKEND SOURCE KNOWLEDGE BASE

## OVERVIEW

Elysia API на Bun. HTTP-слой — тонкий гейтвей (`gateway/`), домен — обычные классы в
`modules/` без DI-контейнера. Схемы TypeBox в гейтвее — единственный источник
валидации и типов фронта (Eden выводит их из `export type App`).

## STRUCTURE

```
backend/src/
├── main.ts              # Точка входа: container.init() → http-сервер → listen
├── gateway/             # HTTP/WS-слой: роуты, схемы TypeBox, auth, лимит, ошибки
│   ├── index.ts         # createGateway(deps) + onError (конверт ApiErrorDto)
│   ├── errors.ts        # ApiErrorDto-модели и errorBody (сами ошибки — utils/errors.ts)
│   ├── ws.ts            # native WebSocket на Bun + мост из доменных событий
│   └── <домен>.ts       # модели + роуты одного домена
├── server/              # composition root, wiring/, http-сервер, lifecycle/shutdown
├── api-types.ts         # алиасы доменных типов для фронта (только типы)
├── database/            # DrizzleService (Bun.SQL + drizzle), collation.ts, pg-errors.ts
├── utils/               # env, ошибки, логгер, лимиты, доменные события
├── __tests__/           # хелперы юнит-тестов
├── __integration__/     # интеграционные тесты на Postgres (lists_test)
├── __e2e__/             # сид данных для Playwright
└── modules/             # Доменные сервисы и репозитории (без Nest)
```

## WHERE TO LOOK

| Target      | File/Path                                  | Notes                                                             |
| ----------- | ------------------------------------------ | ----------------------------------------------------------------- |
| Роут        | `gateway/<домен>.ts`                       | Модели + `.get/.post`, схемы ответов по кодам                     |
| Сборка      | `gateway/index.ts`                         | `createGateway(deps)` — список портов и подключение роутов        |
| Проводка    | `server/container.ts`                      | Composition root: `lifecycle.add(new X(...))` — хуки подхватятся  |
| Rate limits | `gateway/rate-limit.ts`                    | `rateLimitGuard` закрывает роут; пресеты — `utils/rate-limits.ts` |
| Ошибки      | `utils/errors.ts`                          | `HttpError`-подклассы; конверт — `onError` в `gateway/index.ts`   |
| Auth        | `gateway/auth.ts` + `jwt-authenticator.ts` | cookie `token` → пользователь; `requireUser`/`requireRole`        |
| Real-time   | `gateway/ws.ts`                            | `/ws`, одна комната, кадры `{ event, payload }`                   |
| Env         | `utils/env.ts`                             | `parseEnv`                                                        |
| Логи        | `utils/logger.ts`                          | `Logger` с уровнями; уровень — `LOG_LEVEL` из env                 |
| Типы фронта | `api-types.ts`                             | Алиасы доменных типов; сами схемы — в `gateway/*.ts`              |

## CONVENTIONS

- **Роут = прямая TypeBox-схема + ответ по кодам.** Модели TypeBox (`RecordEntity`, `ApiErrorModel`)
  объявлены в самом гейтвее; `api-types.ts` — ручные алиасы для фронта, генерации нет.
  Схемы передаются напрямую в `body:` и `response:` (без `.model(...)` и `t.Ref(...)`),
  поэтому Elysia сама приводит query-числа и массивы.
- **Порядок middleware**: лимит → auth → роли (`USER_ROLES` / `ADMIN_ROLES` из `gateway/auth.ts`).
- **Ошибки**: публичные роуты без auth используют `publicErrors()`, защищённые — `standardErrors()`.
- **`onTransform` только на уровне плагина**: в опциях роута Elysia его игнорирует.
- **Внешние HTTP-вызовы и конфиг**: `utils/http-client.ts` (`fetchJson`, `fetchText`,
  `Singleflight`); `utils/env.ts` импортируется только в `main.ts` и `server/container.ts`.
- **Домен не знает про HTTP-слой.** Гейтвей получает порты (`WeatherReader`,
  `LikesService`), а не классы Nest.
  Из `modules/` гейтвею разрешены только чистые функции и константы — это проверяет
  `__tests__/architecture.spec.ts`.
- **События**: `DomainEvents` (см. `utils/domain-events.ts`), мост в WS — `bridgeWsEvents`.
- **Enum'ы**: значения — только из `@gmdb/contract`; TypeBox-схемы собираются штатным
  `t.Enum(dictionary)` (`gateway/models.ts`), литералы доменных значений в схемах запрещены.
  Инвариант contract ↔ TypeBox ↔ pgEnum держит `gateway/__tests__/enum-sources.spec.ts`.

## ANTI-PATTERNS

- **Свои обёртки над TypeBox/Elysia**: не изобретать `enumUnion`-подобное — у TypeBox есть
  `t.Enum`, и он сохраняет литеральные типы Eden.
- **Drizzle**: не создавать `Bun.SQL` / `pg.Pool` вне `DrizzleService`.
  Для регистронезависимого поиска и сортировки под локалью `C` используй
  `database/collation.ts` (`pg_c_utf8`), а для проверки нарушений уникальности (`23505`) —
  `database/pg-errors.ts` (`isUniqueViolation`).
- **SQL в сервисах**: доменный сервис не импортирует `DrizzleService`/`@gmdb/database/schema` —
  только через репозиторий; проверяет `__tests__/architecture.spec.ts`.
- **`console.*` в коде** — только `utils/logger.ts`, `main.ts` и скрипты; oxlint это ловит.
- **`process.env` / `utils/env.ts`**: `process.env` — только в `utils/env.ts`, а сам `env` —
  только в `main.ts` и `server/container.ts` (сервисы получают конфиг в конструктор); иначе
  падает `__tests__/architecture.spec.ts`.
- **`t.Unsafe` в схемах ответа**: ломает рантайм-валидацию TypeBox («Unknown type»),
  выглядит валидным в типах и падает 500 на живом запросе.
- **`null` в ответе**: Elysia отдаёт пустое тело — для nullable-ответов нужен явный
  `Response('null')`.
- **Ошибки — только `HttpError`-подклассы** из `utils/errors.ts` (`BadRequestError`,
  `NotFoundError`, …). Generic `Error` на клиентских ветках станет 500.
