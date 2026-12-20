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

## Продакшен в Kubernetes (`deploy/kubernetes/`)

Приложение разворачивается в Kubernetes (неймспейс `lexot`) через **Argo CD** (`games-movies-database`, ветка `production`, путь `deploy/kubernetes`) с расшифровкой секретов через **KSOPS**:

- **migrations** (`migrations.yaml`, Argo CD `Sync` Job, `sync-wave: -1`) — one-shot `migrate-and-seed` (миграции Drizzle + бутстрап каталога коктейлей), запускается после создания секретов в wave `-2` и до обновления подов в wave `0`
- **backend** (`backend.yaml`, порт `3000`) — API (`/api/*`) и WebSocket (`/ws`), healthcheck `/api/health/ready`, получает `Secret/gmd-env`
- **frontend** (`frontend.yaml`, `replicas: 2` + `PDB`, порт `8080`) — лёгкий Bun-сервер статики и SEO (`frontend/server/`), healthcheck `/healthz`, секретов не получает
- **redis** (`redis.yaml`, `redis:7-alpine`, порт `6379`) — rate limiting внутри неймспейса
- **rustfs** (`rustfs.yaml`, порт `9000`, PVC `rustfs-data`) — S3-совместимое хранилище изображений и аватаров
- **dbx** (`dbx.yaml`, порт `4224`, PVC `dbx-data`) — веб-клиент для Postgres, Redis и RustFS (не публикуется через Traefik; доступен приватно через Cloudflare Tunnel)
- **cloudflared** (`cloudflared.yaml`) — Cloudflare Tunnel: направляет `le-xot.dev` в `http://traefik.traefik.svc:80` (где `IngressRoute/gmd-http` разводит `/api` и `/ws` на `backend`, остальное — на `frontend`), а `dbx.le-xot.dev` — напрямую в `http://dbx:4224`
- **PostgreSQL** — внешний HA-кластер (`main-pg-rw.databases.svc:5432`, БД `lists`, роль `lexot`; адрес задан в `DATASOURCE_URL` внутри `gmd-env.sops.yaml`)

## Секреты

### GitHub Actions

Для автоматического деплоя через Argo CD в настройках репозитория нужен один секрет:

- `ARGOCD_AUTH_TOKEN` — API-токен аккаунта `lexot` в Argo CD (ограничен проектом `tenant-lexot`). Если токен не задан, CI всё равно обновляет ветку `production`, а Argo CD подхватывает изменения авто-синком.

### Прод-секреты в Kubernetes (SOPS + KSOPS)

Хранятся в репозитории в зашифрованном виде с помощью **SOPS + age** ([.sops.yaml](../.sops.yaml)):

- `deploy/kubernetes/secrets/gmd-env.sops.yaml` — переменные окружения для `backend`, `migrations`, `rustfs` и `dbx` (включая `DATASOURCE_URL`, `REDIS_URL`, `S3_ENDPOINT`)
- `deploy/kubernetes/secrets/gmd-cloudflared.sops.yaml` — `TUNNEL_TOKEN` для `cloudflared`

Имена ключей открыты для читаемого `git diff`, значения (`data` / `stringData`) зашифрованы для двух `age`-ключей — личного (редактирование) и кластерного (расшифровка внутри `argocd-repo-server`).

`deploy/kubernetes/secret-generator.yaml` подключён в `kustomization.yaml` как KSOPS-генератор с аннотациями `argocd.argoproj.io/sync-wave: "-2"` и `kustomize.config.k8s.io/needs-hash: "true"`: при любом изменении секрета создаётся новый `Secret/<name>-<hash>` и зависимые поды перекатываются автоматически.

#### Работа с секретами

- Редактирование: `sops deploy/kubernetes/secrets/gmd-env.sops.yaml` → сохранить → commit & push в `master` → CI обновит ветку `production` и засинкает Argo CD.
- Ротация/добавление ключа: обновить публичные ключи в `.sops.yaml` и выполнить `sops updatekeys deploy/kubernetes/secrets/*.sops.yaml`.
- Файлы `**/*.sops.yaml` исключены из `bun fmt` в `.oxfmtrc.json`, чтобы форматтер не нарушал MAC-подпись SOPS.

## CI/CD (GitHub Actions)

Пайплайн описан в одном workflow (`.github/workflows/ci.yaml`, `CI & Deploy`) и запускается на `pull_request`, на `push` в `master` и вручную через `workflow_dispatch`:

1. **detect** — вычисляет diff (в PR — от `base.sha`, на `master` — от последнего успешного `push`-прогона) и через `scripts/detect-changes.sh` определяет, какие цели затронуты (`infra`, `migrations`, `backend`, `frontend`, `scripts`, `typecheck_frontend`, `deploy_*`). Документация и `AGENTS.md` не триггерят сборки, деплой и тяжёлые тесты, но лёгкие проверки `doc-drift` и паритет `docs/api.md` запускаются в `lint-format` на каждом прогоне. Ручной `workflow_dispatch` позволяет выбрать цели чекбоксами.
2. **Тесты и проверки (параллельно, только для затронутых частей):**
   - `lint-format` — `bun lint`, `bun format:check`, проверка doc-drift (`bun run test:doc-drift`), паритет `docs/api.md`, а также `bun run typecheck:scripts` + `bun run test:scripts` (если менялись `scripts/**`, корневые конфиги или `package.json`) и проверка drift миграций (если менялись `database/**`, `contract/**` или корневые зависимости);
   - `test-backend` — typecheck (`contract`, `database`, `backend`), архитектурные тесты `database` и юнит-тесты бэкенда (пропускается, если `backend`/`database`/`contract` не тронуты);
   - `test-frontend` — typecheck фронтенда (запускается и при правках бэкенда из-за Eden-типов) и юнит-тесты фронтенда + статик-сервера (только если тронут фронтенд/контракт);
   - `test-integration` — поднимает `postgres:17` и гоняет интеграционные тесты бэкенда (полностью пропускается на frontend-only и docs-only правках).
3. **Сборка, smoke-тесты и публикация (`build-backend`, `build-frontend`, `build-migrations`, параллельно после зелёных тестов, только для изменившихся образов):**
   - каждый образ собирается один раз (кэш `type=gha`) и проходит smoke-тест через `scripts/smoke-test.sh`;
   - на `pull_request` образы не пушатся; на `master` и `workflow_dispatch` проверенный образ пушится в GHCR с тегами `latest` и `sha-<commit>`.
4. **deploy** (только на `master` и `workflow_dispatch`, если затронута хотя бы одна деплой-цель) — синхронизирует `deploy/kubernetes/` в GitOps-ветку `production`, обновляя `newTag: sha-<commit>` в `kustomization.yaml` только для пересобранных образов (остальные теги сохраняются), затем триггерит sync приложения `games-movies-database` в Argo CD и ждёт статуса `Synced / Healthy`.
5. **Очистка GHCR (`.github/workflows/cleanup-ghcr.yaml`)** — раз в неделю (и по `workflow_dispatch`, с поддержкой `dry_run`) запускает `scripts/cleanup-ghcr.sh`: удаляет untagged-манифесты и старые тегированные версии `backend`/`frontend`/`migrations` в GHCR, сохраняя `latest` и последние 10 тегированных версий. Для личных аккаунтов GitHub может потребовать либо роль `Admin` для репозитория в _Package settings → Manage Actions access_, либо опциональный секрет `GHCR_CLEANUP_TOKEN` (PAT с `read:packages` + `delete:packages`).

## Откат

| Способ           | Как                                                                                     | Время    |
| ---------------- | --------------------------------------------------------------------------------------- | -------- |
| Через git        | `git revert <merge-commit>` в `master` — CI пересоберёт и выкатит через `production`    | ~3–6 мин |
| Через Argo CD UI | Открыть `games-movies-database` на `argocd.twir.app` → **History and Rollback**         | секунды  |
| По SHA-тегу      | Поменять `newTag: sha-<commit>` в `deploy/kubernetes/kustomization.yaml` в `production` | ~15 сек  |

Посмотреть дайджест текущего опубликованного образа:

```bash
docker buildx imagetools inspect ghcr.io/le-xot/games-movies-database-backend:latest | head -3
docker buildx imagetools inspect ghcr.io/le-xot/games-movies-database-frontend:latest | head -3
```

**Ограничение:** образ `migrations` — one-shot, и если схема БД уже уехала вперёд, откат кода её не отменит: сначала нужно откатить миграцию, потом бэкенд.
