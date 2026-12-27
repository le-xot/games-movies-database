# Быстрый старт и локальная разработка

## Зависимости

- [Bun](https://bun.sh/) — рантайм, пакетный менеджер, тест-раннер и форматтер (**npm/pnpm не поддерживаются**)
- [Docker](https://docs.docker.com/engine/) — для dev-инфраструктуры (PostgreSQL, Redis, RustFS, DBX)

## Установка и запуск

### 1. Клонирование и зависимости

```bash
git clone https://github.com/le-xot/games-movies-database.git
cd games-movies-database
bun install
```

### 2. Dev-инфраструктура

```bash
bun infra:start
```

Поднимает в Docker:

- **PostgreSQL 17** — `localhost:5432`
- **Redis** — `localhost:6379`
- **RustFS** (локальный S3 для dev; в prod используется Cloudflare R2) — `127.0.0.1:9000` (только loopback); при первом запуске создайте бакет `gmd` (или значение `S3_BUCKET`) через DBX → `RustFS (dev)` (S3 Browser)
- **DBX** — `127.0.0.1:4224` (только loopback; веб-пароль из `DBX_PASSWORD`, по умолчанию `dbx`)

Остановка: `bun infra:stop`.

### 3. Переменные окружения

```bash
cp backend/.env.example backend/.env
```

Для старта обязательны три переменные (иначе `parseEnv` остановит запуск):

- `DATASOURCE_URL`
- `JWT_SECRET`
- `TWITCH_CALLBACK_URL`

Дефолты из `backend/.env.example` уже подходят для локальной dev-инфраструктуры. Полный список переменных и настройка OAuth/ботов — в [docs/configuration.md](configuration.md).

### 4. Миграции базы данных

Воркспейс `database` не читает `backend/.env`, поэтому скопируйте его отдельный `.env` (или экспортируйте `DATASOURCE_URL`):

```bash
cp database/.env.example database/.env
bun db:migrate
```

Схема описана в `database/src/schema/`, SQL-миграции генерируются командой `bun db:generate` (руками `database/migrations/` не правятся). Для наполнения каталога коктейлей, словаря Вордли и дефолтных правил советов (`suggestion_rules`) есть `bun db:seed` (существующие данные не перезаписываются).

### 5. Запуск приложения

```bash
bun dev
```

- Frontend: `http://localhost:5173` (Vite проксирует `/api` и `/ws` на `http://localhost:3000`; переопределяется через `VITE_BACKEND_TARGET`)
- Backend API: `http://localhost:3000/api`
- DBX: `http://localhost:4224`

## Доступные скрипты

| Команда                       | Описание                                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `bun dev`                     | Запуск frontend и backend в режиме разработки                                                                               |
| `bun dev:frontend`            | Только frontend (порт 5173; бэкенд не обязателен — типы идут из Eden)                                                       |
| `bun dev:backend`             | Только backend (порт 3000)                                                                                                  |
| `bun build`                   | Сборка frontend (Vite) + проверка типов backend/database/contract                                                           |
| `bun build:frontend`          | Сборка только frontend                                                                                                      |
| `bun build:backend`           | Проверка типов backend (отдельного артефакта нет: Bun запускает TS напрямую)                                                |
| `bun start:backend`           | Запуск backend в продакшене                                                                                                 |
| `bun infra:start`             | Запуск dev-инфраструктуры (postgres, redis, rustfs, dbx)                                                                    |
| `bun infra:stop`              | Остановка dev-инфраструктуры                                                                                                |
| `bun db:generate`             | Генерация SQL-миграции из изменений схемы                                                                                   |
| `bun db:migrate`              | Применение миграций к базе данных                                                                                           |
| `bun db:seed`                 | Идемпотентный бутстрап справочников: каталог коктейлей, словарь Вордли и дефолтные `suggestion_rules`                       |
| `bun run db:cleanup-test-dbs` | Удалить осиротевшие тестовые БД `lists_*_test` от удалённых worktree (`--dry-run` для предпросмотра)                        |
| `bun lint`                    | Проверка кода `oxlint`                                                                                                      |
| `bun lint:fix`                | Автоисправление `oxlint`                                                                                                    |
| `bun format`                  | Форматирование (`bun fmt`)                                                                                                  |
| `bun format:check`            | Проверка форматирования без изменений                                                                                       |
| `bun typecheck`               | Проверка типов: `bun check -b` (`backend`, `database`, `contract`, `frontend --runExternalCode`) + `scripts`                |
| `bun run verify`              | Единый локальный гейт: `lint`, `format`, `typecheck`, unit-тесты, `doc-drift` и `db:drift` (`--affected`, `--json`)         |
| `bun run release`             | Создать аннотированный SemVer-тег `vX.Y.Z` на `master` (`auto`, `patch`, `minor`, `major`, `vX.Y.Z`, `--push`, `--dry-run`) |
| `bun run hooks:install`       | Включить git-хуки `.githooks/pre-commit` (`bun fmt --staged`) и `.githooks/pre-push` (`bun run verify --affected`)          |
| `bun run test:scripts`        | Тесты `scripts/verify.ts`, `scripts/release.ts` и скриптов CI (`detect-changes`, `cleanup-ghcr`)                            |

## Тестирование

| Команда                            | Описание                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| `bun run test:contract`            | Unit-тесты общего контракта `@gmdb/contract` (`contract/src/__tests__/`)                          |
| `bun run test:database`            | Архитектурные тесты схемы БД и безопасности миграций (`database/src/__tests__/`)                  |
| `cd backend && bun test`           | Unit-тесты backend (без БД и внешних сервисов)                                                    |
| `bun --filter=./frontend run test` | Unit-тесты frontend (`bun test src` + `frontend/server/`: коалесцер WS, палитра, статистика, SEO) |
| `bun run test:doc-drift`           | Проверка существования путей в `README.md`, `docs/`, `AGENTS.md` и `.agents/skills/`              |
| `bun run test:k8s`                 | Инварианты манифестов `deploy/kubernetes/` (Argo CD `tenant-lexot`, PodSecurity `baseline`, SOPS) |
| `bun run test:integration`         | Интеграционные тесты репозиториев на реальном Postgres (см. ниже)                                 |
| `bun run test:e2e`                 | E2E (Playwright, Chromium): гости + админ на изолированных портах `3100`/`5273`                   |
| `bun run test:scripts`             | Тесты `verify.ts`, `release.ts` и скриптов CI (`detect-changes`, `cleanup-ghcr`)                  |

Поведение роутов покрыто тестами в `backend/src/gateway/__tests__/`: конверты ошибок, авторизация, лимиты и коды ответов. Отдельного эталона OpenAPI нет — типы фронта выводятся из тех же схем через Eden, поэтому смена контракта ломает типизацию сама по себе.

### Интеграционные тесты

Используют изолированную БД в dev-контейнере postgres (`lists_test` в основном checkout или `lists_<hash>_test` в git worktree — подставляется автоматически через `scripts/worktree-env.ts`):

```bash
bun infra:start
bun run test:integration
```

- При необходимости DSN можно задать явно через `TEST_DATASOURCE_URL` (как в CI).
- Осиротевшие БД от удалённых worktree подчищаются командой `bun run db:cleanup-test-dbs`.

- Рабочие данные (`lists`) не затрагиваются: guard разрешает только URL с суффиксом `_test`, между тестами таблицы очищаются (`TRUNCATE ... RESTART IDENTITY CASCADE`).
- Схема тестовой БД обновляется миграциями автоматически; при структурном рассинхроне поможет `bun run test:integration:reset` (пересоздаёт тестовую БД текущего worktree).
- Без `RUN_DB_TESTS=1` интеграционные спеки скипаются, поэтому обычный `bun test` не требует БД.

### E2E (Playwright)

Требуют запущенной dev-инфраструктуры (`bun infra:start`): Playwright сам создаёт и мигрирует `lists_test`, сеет админа `e2e-admin` и демо-запись, поднимает backend на `3100` и frontend на `5273` (`bun dev` на `3000`/`5173` можно не останавливать).

Артефакты прогона — `frontend/test-results` и `frontend/playwright-report` (в `.gitignore`). В GitHub Actions E2E намеренно не добавлен — набор гоняется локально.

## Troubleshooting

| Проблема                       | Решение                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Не подключается к БД           | Проверьте, что контейнер PostgreSQL запущен: `docker ps`                                                           |
| Ошибки авторизации             | Проверьте Twitch/Kick/Telegram/GitHub ключи в `backend/.env`                                                       |
| Сервисы недоступны             | Проверьте порты: frontend `5173`, backend `3000`, БД `5432`                                                        |
| Bun не установлен              | Поставьте [Bun](https://bun.sh): проект bun-only, npm/pnpm не работают (`bun check -b`, `bun fmt`, `bun --filter`) |
| Ошибки TypeScript              | Выполните `bun install` и убедитесь, что зависимости во всех воркспейсах актуальны                                 |
| Ошибки миграций базы данных    | Проверьте `database/.env` и выполните `bun db:migrate`                                                             |
| Rate limits не срабатывают     | Проверьте, что контейнер Redis запущен (`bun infra:start`)                                                         |
| S3 ошибки (InvalidAccessKeyId) | Убедитесь, что `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` совпадают с `RUSTFS_ACCESS_KEY`/`RUSTFS_SECRET_KEY`       |
| Bucket не найден               | Создайте bucket `gmd` (или значение `S3_BUCKET`) через DBX: подключение `RustFS (dev)` (плагин S3 Browser)         |
