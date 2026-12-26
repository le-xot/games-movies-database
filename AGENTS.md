# PROJECT KNOWLEDGE BASE

**Stack:** Bun + Elysia + Vue 3 + Drizzle (PostgreSQL 17) + Redis + Tailwind 4 / shadcn-vue.
Nest, Socket.IO, Swagger и кодоген контракта выпилены: типы фронта выводятся через Eden (`import type { App }`).

## КАРТА РЕПОЗИТОРИЯ

| Область               | Где смотреть                                                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Бэкенд (слои и домен) | `backend/src/AGENTS.md`, `backend/src/modules/AGENTS.md`, `backend/src/server/AGENTS.md`                                                            |
| Фронтенд (SPA + SEO)  | `frontend/src/AGENTS.md`, `frontend/server/page-meta.ts`                                                                                            |
| Общий контракт        | `contract/src/` (`@gmdb/contract`: enum'ы, WS-события, косметика; **без зависимостей**)                                                             |
| База и миграции       | `database/src/schema/`, `database/migrations/` (только `bun db:generate`, руками не править)                                                        |
| Архитектура и API     | `docs/architecture.md`, `docs/api.md`                                                                                                               |
| Старт, env и деплой   | `docs/getting-started.md`, `docs/configuration.md`, `docs/deploy.md`                                                                                |
| Плейбуки и скиллы     | `docs/playbooks/` (`bugfix.md`, `feature.md`, `prove-ui.md`, `correct.md`), `.agents/skills/verify-gmd/SKILL.md`                                    |
| Технический бэклог    | `docs/backlog.md` (отложенные апгрейды и follow-up задачи)                                                                                          |
| Секреты и K8s         | `deploy/kubernetes/` + `.sops.yaml` (Argo CD + KSOPS; правка `sops deploy/kubernetes/secrets/gmd-env.sops.yaml`)                                    |
| Платформа K8s         | https://github.com/Satont/k8s-infra (кластерный конфиг: `AppProject/tenant-lexot`, `lexot-isolation`, Traefik, Postgres — сверяй перед правкой K8s) |

## АРХИТЕКТУРНЫЙ КОНТРАКТ

Инварианты, не стиль (подробности — `docs/architecture.md`):

1. **Один владелец на понятие** — расширяй владельца, не заводи второй список:
   - enum'ы — `contract/src/enums.ts` → `t.Enum(...)` в `backend/src/gateway/models.ts` → `pgEnum`;
   - жанры и меню — `frontend/src/lib/genre-registry.ts`; статусы/оценки — `frontend/src/lib/record-vocabulary.ts`;
   - ключи storage — `frontend/src/lib/storage-keys.ts`; `document.title` — `frontend/src/stores/use-title.ts` из `route.meta.title`;
   - маршруты — `ROUTE_TABLE` (`frontend/src/router/router-paths.ts`) + `frontend/server/page-meta.ts`;
   - модалки — `createDialogStore`; списки записей — `frontend/src/composables/factories/`;
   - кэш-ключи — `frontend/src/composables/query-keys.ts`; WS — `frontend/src/composables/ws-handlers.ts`.
2. **Направление зависимостей:** `server → gateway → modules`. Гейтвей знает только порты; домен не знает HTTP и ходит в БД только через репозитории.
3. **Ошибки, auth, лимиты:** только `HttpError` (`backend/src/utils/errors.ts`); порядок в роуте: `rateLimitGuard` → auth → роли; ключ лимита из `ctx.route`.
4. **Жизненный цикл, логи, env:** сервисы через `lifecycle.add(new X(...))`; логи — `Logger` (`console.*` запрещён); `process.env` — только в `backend/src/utils/env.ts`.
5. **Удаление вместо наслоения:** новый канон = миграция всех вызывающих + удаление старого + тест-ловушка в том же PR. Абстракция без двух реальных вызывающих не нужна (Deletion Test).
6. **Схема — не тип:** форму ответа держит TypeBox-схема (`t.Enum`, без `t.Unsafe` и без `*.dto.ts`/class-DTO).
7. **Стиль и стек:** только Bun; oxlint + `bun fmt` (`.oxfmtrc.json`: single quotes, без `;`, 100 chars, сортировка импортов); иконки только `@lucide/vue` / `vue3-simple-icons`; не коммитить `backend/.env` и расшифрованные K8s-секреты.

## ЛОВУШКИ (ENFORCEMENT)

| Инвариант                                                                                                                                                                  | Чем держится                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| orphan `.ts`, `process.env`, границы слоёв, нет class-DTO/`t.Unsafe`/подавлений, паритет `docs/api.md` + лимитов                                                           | `backend/src/__tests__/architecture.spec.ts`                                                                                                                 |
| contract ↔ TypeBox ↔ `pgEnum`; конверт ошибок; rate-limit; lifecycle                                                                                                       | `backend/src/gateway/__tests__/*.spec.ts`, `backend/src/server/__tests__/lifecycle.spec.ts`                                                                  |
| `uniqueIndex()` вместо `.unique()`, нет подавлений, защита новых миграций от разрушительного DDL                                                                           | `database/src/__tests__/schema-architecture.spec.ts`                                                                                                         |
| нейминг `.vue`/`.ts`, orphan `src/`, `defineStore` только в `stores/`+`factories/`, корни `query-keys`, изоляция `pages/`, `useClipboard`, нет `waitForTimeout`/подавлений | `frontend/src/__tests__/architecture.spec.ts`                                                                                                                |
| паритет `ROUTER_PATHS` ↔ `page-meta.ts`, маршруты и заголовки, словари, ключи storage, WS-хендлеры                                                                         | `frontend/server/__tests__/page-meta.spec.ts`, `frontend/src/router/*.spec.ts`, `frontend/src/lib/*.spec.ts`, `frontend/src/composables/ws-handlers.spec.ts` |
| граница `@backend/*`, запрет `console.*` и `ilike` (локаль `C`) на бэкенде, чужие иконки                                                                                   | `.oxlintrc.json`                                                                                                                                             |
| существование путей в `README.md`, `docs/*.md`, `AGENTS.md`, плейбуках и `.agents/skills/` (doc-drift), размер `AGENTS.md` (<= 120 строк)                                  | `scripts/__tests__/doc-drift.spec.ts`                                                                                                                        |
| нулевые runtime-зависимости и относительные импорты `@gmdb/contract`                                                                                                       | `contract/src/__tests__/package-invariants.spec.ts`                                                                                                          |
| инварианты `deploy/kubernetes/` (Argo CD `tenant-lexot`, PodSecurity `baseline`, SOPS-шифрование, kustomization)                                                           | `scripts/__tests__/k8s-manifests.spec.ts`                                                                                                                    |
| актуальность миграций (schema drift)                                                                                                                                       | `bun run verify`, `.github/workflows/ci.yaml`                                                                                                                |
| финальный verify при завершении работы                                                                                                                                     | `.agents/hooks.json`, `scripts/stop-verify-hook.ts`, `scripts/__tests__/stop-verify-hook.spec.ts`                                                            |

Повторяющуюся ошибку агента опускаем вниз по пирамиде (см. `docs/playbooks/correct.md`).

## WORKFLOW

1. **Нетривиальные задачи:** используй глобальный роутер `$work` (подбирает плейбук, грузит шаги в `update_steps`) + проектные `docs/playbooks/` и `.agents/skills/verify-gmd/SKILL.md` для живой проверки.
2. **После любых правок** перед ответом «готово» и перед коммитом прогони `bun run verify --affected` (макс. 2–3 попытки ремонта) и `$deslop`. В Antigravity `bun run verify --affected` автоматически контролирует `Stop`-хук `.agents/hooks.json`.
3. **Ревью Carbon — по запросу** (`$review` / `/review`, не на каждую мелкую правку): новый независимый read-only инстанс Carbon (`delegate_task`, `gemini-4-carbon`); для сложных/рискованных PR — `$review --adversarial` (доказанные в worktree находки) или `$blast-radius`. После тяжёлых задач — `$reflect`.

## КОМАНДЫ

```bash
bun run verify --affected      # Основной гейт перед PR (lint, format, typecheck, tests, db:drift по diff)
bun run verify --affected --json # То же в машиночитаемом JSON с hint при падении
bun run verify                 # Полный прогон всех проверок
bun dev                        # Frontend (5173) + Backend (3000); Vite проксирует /api и /ws
bun infra:start                # Dev-инфра: postgres + redis + rustfs + dbx (`bun infra:stop` — стоп)
bun lint / bun lint:fix        # oxlint
bun format / bun format:check  # bun fmt (читает .oxfmtrc.json)
bun typecheck                  # bun check -b (все воркспейсы, включая --runExternalCode во frontend) + scripts
bun test                       # contract + database + backend + frontend (включая frontend/server)
bun run test:integration       # Интеграционные тесты на Postgres (нужен bun infra:start)
bun run test:e2e               # Playwright E2E (нужны postgres + redis: bun infra:start)
bun run test:scripts           # Тесты scripts/ + doc-drift
bun run release auto --dry-run # Подготовка SemVer-тега vX.Y.Z (auto = minor/patch; major — только по запросу; --push деплоит прод)
bun db:generate / bun db:migrate / bun run db:cleanup-test-dbs
bun run hooks:install          # Включить .githooks (pre-commit: bun fmt --staged; pre-push: verify --affected)
```

## GIT

- **Коммитить и пушить можно только в ворктри на отдельной ветке.** На `master` — никогда.
- `commit` и `push` в ветку ворктри — без отдельного разрешения.
- **Требует явного подтверждения каждый раз:** merge/сквош PR в `master`, push релиз-тега `vX.Y.Z` (деплоит прод), бамп `major`-версии, force-push, удаление ветки, всё, что попадает в задеплоенную ветку.
