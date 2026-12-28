# Технический бэклог

Список отложенных улучшений, заблокированных внешними релизами или требующих возврата позже. После выполнения пункт удаляется отсюда в том же PR.

## Заменить `oxlint` + `tsrs` на встроенный `bun lint --type-aware`

**Статус:** ждём релиз Bun с поддержкой `--runExternalCode` и плагина `vue` в `bun lint`.

### Почему пока нельзя (проверено на Bun 1.5.0)

- Встроенный `bun lint --no-script --type-aware --max-warnings=0` читает `.oxlintrc.json`, но падает на `frontend/tsconfig.json` (`"contentMappers": [{ "package": "@vue/content-mapper", ... }]`) с ошибкой:
  ```text
  error: Invalid tsconfig typescript/tsconfig-error
  note: Content mappers require the '--runExternalCode' command line flag to be enabled.
  ```
- Флаг `--runExternalCode` сейчас работает только в `bun check`, а `bun lint` его пока не принимает (`Invalid option '--runExternalCode'`; передача `bun --runExternalCode lint ...` тоже не пробрасывает его в линтер).
- Встроенный `bun lint` пока не включает плагин `vue` (`note: bun lint has no "vue" rules, so none of them ran`), поэтому переезд без него молча отключил бы 33 `vue/*` правила из `.oxlintrc.json`.

### Как проверить после обновления Bun

```bash
bun lint --help
bun lint --no-script --type-aware --runExternalCode --max-warnings=0
```

### Что сделать, когда заработает

1. Перевести скрипты `"lint"` и `"lint:fix"` в `package.json` с `TSRS_LINT_RUN_EXTERNAL_CODE=1 oxlint ...` на встроенный `bun lint --type-aware` (учесть имя скрипта: `bun lint` запускает npm-скрипт `"lint"`, поэтому при замене проверить вызов через `--no-script` или переименование/вызов).
2. Удалить `oxlint` и `tsrs` из `devDependencies` в корневом `package.json`, обновить `bun.lock` и проверить `"$schema"` в `.oxlintrc.json` (сейчас указывает на `./node_modules/oxlint/configuration_schema.json`).
3. Обновить упоминания `oxlint` в `AGENTS.md`, `backend/src/AGENTS.md`, `docs/architecture.md`, `docs/getting-started.md` и `scripts/stop-verify-hook.ts` (и при необходимости `scripts/verify.ts` / тесты).
4. Прогнать `bun run verify` и удалить этот пункт из `docs/backlog.md`.

## Обновить корневой `typescript` с `6.0.3` до `7.x` после отказа `@vue/compiler-sfc` от `ts.sys`

**Статус:** ждём релиз `@vue/compiler-sfc` без зависимости от JS Compiler API TypeScript 6.

- В корневом `package.json` намеренно закреплён `"typescript": "6.0.3"`, хотя все 4 воркспейса используют `"typescript": "7.1.2"`.
- Во время `vite build` поднятый в корень `@vue/compiler-sfc` вызывает `require('typescript')` для JS-API TypeScript 6 (`ts.sys`, `ts.findConfigFile`, `ts.resolveModuleName`), которого нет в нативном `typescript@7.x` (экспортирует только `./lib/version.cjs`).
- Когда `@vue/compiler-sfc` перестанет требовать `ts.sys`, поднять `typescript` в корневом `package.json` до `7.1.2+`, прогнать `bun --filter=./frontend run build:ci && bun run verify` и удалить этот пункт.

## Перевести валидацию `backend/src/utils/env.ts` на TypeBox-схему

**Статус:** отложено для отдельного рефакторинга.

- Сейчас `parseEnv` в `backend/src/utils/env.ts` валидирует переменные окружения набором ручных хелперов (`requiredStr`, `requiredInProdStr`, `defaultStr`, `defaultNum`, `readChoice`) без общей схемы, хотя в проекте уже используется TypeBox (`elysia` / `@sinclair/typebox/value`).
- Перевести описание `AppEnv` на декларативную TypeBox-схему (форматы URL/портов/имён S3-бакетов, `NODE_ENV`-зависимые обязательные поля, единый вывод ошибок валидации через `Value.Errors`), вывести `AppEnv` из схемы, покрыть тестами в `backend/src/utils/__tests__/env.spec.ts` и удалить этот пункт.

## Самостоятельное объединение аккаунтов пользователями

**Статус:** запланировано к доработке.

- **Проблема:** сейчас при входе через разные провайдеры (например, сначала через Telegram, затем выход и вход через GitHub) создаются два отдельных аккаунта. При попытке привязать второй провайдер в настройках (`frontend/src/components/account/ConnectedAccounts.vue`) возвращается конфликт (`ConflictError` в `UserService.linkPlatformAccount`, так как провайдер уже привязан к другому аккаунту).
- **Что уже есть:** принудительное админское слияние аккаунтов — `POST /users/:id/merge` (`backend/src/gateway/users.ts`), `UserService.mergeUsers` (`backend/src/modules/user/user.service.ts`) и панель в админке (`frontend/src/pages/studio/components/MergeAccountsPanel.vue`).
- **Что нужно сделать:**
  - Реализовать безопасный пользовательский сценарий объединения двух собственных аккаунтов с подтверждением владения обоими (например, через OAuth-вход вторым провайдером при конфликте привязки или через одноразовый токен/код слияния).
  - Определить выбор целевого аккаунта и добавить понятное подтверждение в UI (какие данные переносятся и какой аккаунт-дубль удаляется).
  - Переиспользовать `UserService.mergeUsers` с учётом ограничений безопасности (роли, админские аккаунты, отзыв сессий) и удалить этот пункт после реализации.

## Переработать блок лидеров Wordle: показать максимальную серию наряду с текущей

**Статус:** запланировано к доработке.

- **Проблема:** во вкладке «Лидеры» (`frontend/src/pages/wordle/components/WordleLeaderboardPanel.vue`) в режиме «По серии» отображается и участвует в сортировке только текущая серия (`currentStreak`), а максимальная серия (`maxStreak`) не показывается. При этом бэкенд уже возвращает оба поля в `WordleLeaderboardEntryDTO` (`backend/src/gateway/wordle.ts`, `buildLeaderboard` в `backend/src/modules/wordle/wordle.stats.ts`).
- **Что нужно сделать:**
  - Переработать блок лидеров в `frontend/src/pages/wordle/components/WordleLeaderboardPanel.vue`, чтобы в интерфейсе были предельно понятно и без путаницы видны как текущая, так и максимальная (рекордная) серия.
  - Продумать сортировку и подписи/индикаторы (текущая серия vs рекорд), проверить читаемость в боковой панели и мобильном шите, а также согласованность с вкладкой личной статистики (`frontend/src/pages/wordle/components/WordleStatsPanel.vue`).
  - После реализации удалить этот пункт из `docs/backlog.md`.
