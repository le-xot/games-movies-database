# Деплой и эксплуатация

## Локальная сборка Docker-образов

Прод состоит из трёх образов — каждый собирается независимо из корня монорепы:

```bash
# Бэкенд (API + WebSocket, порт 3000)
docker build -f backend/Dockerfile -t games-movies-database-backend .
docker run -p 3000:3000 --env-file backend/.env games-movies-database-backend

# Фронтенд (SPA + SEO-инжекция + /sitemap.xml + /healthz, порт 8080, без node_modules)
docker build -f frontend/Dockerfile -t games-movies-database-frontend .
docker run -p 8080:8080 -e APP_PUBLIC_URL=https://le-xot.dev games-movies-database-frontend

# Миграции (one-shot Drizzle migrate + seed)
docker build -f database/Dockerfile -t games-movies-database-migrations .
```

## Продакшен-стеки (`docker-compose.infra.yml` + `docker-compose.yml`)

Инфраструктура и приложение разнесены в два отдельных Compose-проекта, связанных внутренней сетью `gmd-internal` и общей меткой `gmd.stack=true` (по ней Dozzle собирает логи обоих стеков):

### 1. Инфраструктура (`docker-compose.infra.yml`, проект `games-movies-database`)

- **postgres** (`postgres:17`) — основная БД с persistent volume `games-movies-database_pgdata`
- **redis** (`redis:7-alpine`) — rate limiting (внутренняя сеть, без внешних портов)
- **rustfs** (`rustfs/rustfs:latest`) — S3-совместимое хранилище изображений и аватаров (веб-консоль выключена)
- **dbx** (`${DBX_DOMAIN}`) — веб-клиент для Postgres, Redis и RustFS (плагин S3 Browser)
- **logs** (Dozzle, `${LOGS_DOMAIN}`) — просмотр логов всех контейнеров с меткой `gmd.stack=true`

### 2. Приложение (`docker-compose.yml`, проект `games-movies-database-app`)

- **migrations** — one-shot сервис: запускает `migrate-and-seed` (миграции Drizzle + бутстрап каталога коктейлей на пустой базе)
- **backend** — API (`/api/*`) и WebSocket (`/ws`) за Traefik (`${APP_DOMAIN}`, priority `200`, порт `3000`, healthcheck `/api/health/ready`), подключён к `gmd-internal` и `traefik-public`
- **frontend** — лёгкий Bun-сервер статики и SEO (`frontend/server/`) за Traefik (`${APP_DOMAIN}`, priority `100`, порт `8080`, healthcheck `/healthz`); подключён **только** к `traefik-public`, не получает `.env`-секретов и не имеет сетевого доступа к БД/Redis/RustFS

Дополнительные требования:

- Внешняя сеть `traefik-public` (attachable overlay) для Traefik.
- `dbx` и `logs` закрыты Traefik-middleware `ipallowlist` по `ADMIN_ALLOWED_IPS` — без этой переменной роутеры не соберутся.
- На публичных entrypoint'ах Traefik **не должно быть** `forwardedHeaders.insecure=true`, иначе клиент сможет подделывать `X-Real-Ip` / `X-Forwarded-For` и обходить `ipallowlist` и rate limits.
- Образы тянутся из GHCR (`ghcr.io/le-xot/games-movies-database-{backend,frontend,migrations}:latest`) — на сервере нет git и ничего не собирается. Если пакеты в GHCR приватные, потребуется `docker login ghcr.io` на сервере (либо перевести пакеты в public в настройках GHCR).

## Прод-переменные (`docker-compose*.yml`)

Эти переменные читают compose-файлы и `scripts/render-env.sh` (все обязательны):

| Переменная                                            | Описание                                                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Креды и имя БД (`POSTGRES_PASSWORD` обязателен)                                          |
| `RUSTFS_ACCESS_KEY` / `RUSTFS_SECRET_KEY`             | Креды RustFS (прокидываются в `backend` как `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`) |
| `APP_DOMAIN`                                          | Домен основного приложения                                                               |
| `DBX_DOMAIN`                                          | Домен веб-интерфейса DBX                                                                 |
| `LOGS_DOMAIN`                                         | Домен веб-просмотра логов (Dozzle)                                                       |
| `DBX_PASSWORD`                                        | Пароль веб-интерфейса DBX                                                                |
| `ADMIN_ALLOWED_IPS`                                   | IP/CIDR для `ipallowlist` на служебных роутерах (`dbx`, `logs`)                          |

## Секреты

### GitHub Actions

Для CI/CD в настройках репозитория нужны:

- Секрет `SERVER_HOST` — адрес сервера
- Секрет `SERVER_USER` — SSH-пользователь
- Секрет `SERVER_SSH_KEY` — приватный SSH-ключ
- Переменная `DEPLOY_DIR` — каталог деплоя на сервере (обязательна)

### Прод-секреты на сервере

Хранятся в репозитории в зашифрованном виде с помощью **SOPS + age** ([.sops.yaml](../.sops.yaml) + `secrets/prod.enc.env`, формат `dotenv`):

- Имена переменных открыты для читаемого `git diff`, значения зашифрованы для двух `age`-ключей — личного (редактирование) и серверного (только расшифровка на VPS в `~/.config/sops/age/keys.txt`, права `600`).
- На сервере установлен бинарь `sops` (в `PATH` или `~/.local/bin/sops`); при деплое CI загружает `secrets/prod.enc.env` в `$DEPLOY_DIR/prod.enc.env`. GitHub Actions не видит ни приватный `age`-ключ, ни расшифрованный `.env`.
- `bash render-env.sh` (из каталога деплоя) расшифровывает `./prod.enc.env` (или `./secrets/prod.enc.env` в корне репо; переопределяется через `SOPS_FILE` / `SOPS_AGE_KEY_FILE`) и атомарно записывает `.env` с правами `600`. Руками продовый `.env` править нельзя — следующий деплой его перезапишет.
- `render-env.sh` падает закрыто: если расшифровка не удалась, вернула пустой результат или не хватает обязательных переменных compose (`POSTGRES_PASSWORD`, `RUSTFS_ACCESS_KEY`, `RUSTFS_SECRET_KEY`, `APP_DOMAIN`, `DBX_DOMAIN`, `LOGS_DOMAIN`), текущий `.env` остаётся нетронутым.
- Правки `secrets/*.enc.env` автоматически триггерят деплой `infra` + `backend` (без пересборки Docker-образов).

#### Работа с секретами

- Редактирование: `sops secrets/prod.enc.env` → сохранить → commit & push в `master` → CI обновит `.env`, `infra` и выкатит `backend`.
- Ротация/добавление ключа: обновить публичные ключи в `.sops.yaml` и выполнить `sops updatekeys secrets/prod.enc.env`.
- Настройка нового сервера: поставить `sops`, сгенерировать новый серверный `age`-ключ в `~/.config/sops/age/keys.txt` (`chmod 600`), добавить его публичный ключ в `.sops.yaml` и прогнать `sops updatekeys secrets/prod.enc.env`.

## CI/CD (GitHub Actions)

Пайплайн описан в одном workflow (`.github/workflows/ci.yaml`, `CI & Deploy`) и запускается на `pull_request`, на `push` в `master` и вручную через `workflow_dispatch`:

1. **detect** — вычисляет diff (в PR — от `base.sha`, на `master` — от последнего успешного `push`-прогона) и через `scripts/detect-changes.sh` определяет, какие цели затронуты (`infra`, `migrations`, `backend`, `frontend`, `scripts`, `typecheck_frontend`, `deploy_*`). Документация и `AGENTS.md` не триггерят сборки, деплой и тяжёлые тесты, но лёгкие проверки `doc-drift` и паритет `docs/api.md` запускаются в `lint-format` на каждом прогоне. Ручной `workflow_dispatch` позволяет выбрать цели чекбоксами.
2. **Тесты и проверки (параллельно, только для затронутых частей):**
   - `lint-format` — `bun lint`, `bun format:check`, проверка doc-drift (`bun run test:doc-drift`), паритет `docs/api.md`, а также `bun run typecheck:scripts` + `bun run test:scripts` (если менялись `scripts/**`, корневые конфиги или `package.json`) и проверка drift миграций (если менялись `database/**`, `contract/**` или корневые зависимости);
   - `test-backend` — typecheck (`contract`, `database`, `backend`), архитектурные тесты `database` и юнит-тесты бэкенда (пропускается, если `backend`/`database`/`contract` не тронуты);
   - `test-frontend` — typecheck фронтенда (запускается и при правках бэкенда из-за Eden-типов) и юнит-тесты фронтенда + статик-сервера (только если тронут фронтенд/контракт);
   - `test-integration` — поднимает `postgres:17` и гоняет интеграционные тесты бэкенда (полностью пропускается на frontend-only и docs-only правках).
3. **Сборка, smoke-тесты и публикация (`build-backend`, `build-frontend`, `build-migrations`, параллельно после зелёных тестов, только для изменившихся образов):**
   - каждый образ собирается один раз (кэш `type=gha`), `backend` и `frontend` проходят smoke-тест через `scripts/smoke-test.sh`;
   - на `pull_request` образы не пушатся; на `master` и `workflow_dispatch` проверенный образ пушится в GHCR с тегами `latest` и `sha-<commit>`.
4. **deploy** (только на `master` и `workflow_dispatch`, если затронута хотя бы одна деплой-цель) — копирует на сервер `docker-compose.infra.yml`, `docker-compose.yml`, `secrets/prod.enc.env`, `scripts/render-env.sh`, `scripts/rollback.sh` и `scripts/cleanup-server.sh`, затем по SSH:
   - устанавливает/проверяет плагин `docker-rollout` (версия и sha256 закреплены в workflow);
   - рендерит `.env` через `bash render-env.sh`;
   - обновляет инфру при изменении `docker-compose.infra.yml` / `secrets/*.enc.env`, при ручном `workflow_dispatch` с `deploy_infra=true` или если ещё не создана сеть `gmd-internal`, и ждёт `healthy` от `postgres` и `redis` (при ручном `deploy_infra=true` перед `up -d` также запускает `docker compose -f docker-compose.infra.yml pull`, чтобы обновить плавающие теги вроде `amir20/dozzle:latest`, `postgres:17`, `redis:7-alpine`, `rustfs/rustfs:latest`);
   - прогоняет one-shot `migrations` (если менялись `database/**`, `contract/**` или корневые зависимости) и сразу удаляет отработавший контейнер `migrations`;
   - для изменившихся `backend` и/или `frontend` сохраняет id текущего образа в `.rollback-image-<service>` с тегом `:rollback` (защита от очистки) и выкатывает без даунтайма через `docker rollout -t 60 --wait-after-healthy 5 <service>`.
5. **Health check и очистка** — проверяет `https://${APP_DOMAIN}/api/health/ready` (если выкатывался `backend` или обновлялась инфра при запущенном `backend`) и `https://${APP_DOMAIN}/healthz` (если выкатывался `frontend`). При успехе обоих шагов (`Deploy` и `Health check`) запускает `bash cleanup-server.sh` (удаляет остановленные контейнеры стека `gmd.stack=true`, устаревшие теги `games-movies-database*`, все dangling-образы и build-кэш старше 24 ч, не трогая тома, чужие образы и `:rollback`); при провале печатает логи и для реально выкатывавшихся сервисов приложения (`backend`/`frontend`) автоматически запускает `bash rollback.sh <service>`.
6. **Очистка GHCR (`.github/workflows/cleanup-ghcr.yaml`)** — раз в неделю (и по `workflow_dispatch`, с поддержкой `dry_run`) запускает `scripts/cleanup-ghcr.sh`: удаляет untagged-манифесты и старые тегированные версии `backend`/`frontend`/`migrations` в GHCR, сохраняя `latest` и последние 10 тегированных версий. Для личных аккаунтов GitHub может потребовать либо роль `Admin` для репозитория в _Package settings → Manage Actions access_, либо опциональный секрет `GHCR_CLEANUP_TOKEN` (PAT с `read:packages` + `delete:packages`).

## Откат

| Способ            | Как                                                                                                                                                  | Время    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Автоматически     | Провал health-check в `Deploy` сам вызывает `scripts/rollback.sh backend` / `frontend`                                                               | ~1 мин   |
| Руками на сервере | `cd <DEPLOY_DIR> && bash rollback.sh [backend\|frontend\|all]` — вернёт образ из `.rollback-image-*`                                                 | секунды  |
| Через git         | `git revert <merge-commit>` в `master` — CI пересоберёт и выкатит                                                                                    | ~3–6 мин |
| По SHA-тегу       | `docker tag ghcr.io/le-xot/games-movies-database-<svc>:sha-<commit> ghcr.io/le-xot/games-movies-database-<svc>:latest && docker rollout -t 60 <svc>` | минуты   |

Посмотреть дайджест текущего опубликованного образа:

```bash
docker buildx imagetools inspect ghcr.io/le-xot/games-movies-database-backend:latest | head -3
docker buildx imagetools inspect ghcr.io/le-xot/games-movies-database-frontend:latest | head -3
```

**Ограничение:** откатываются только `backend` и `frontend`. Образ `migrations` — one-shot, и если схема БД уже уехала вперёд, откат кода её не отменит: сначала нужно откатить миграцию, потом бэкенд. В этом случае `rollback.sh` честно сообщит, что сервис не поднялся, вместо тихой поломки.
