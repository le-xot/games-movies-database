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

- **migrations** (`migrations.yaml`, Argo CD `Sync` Job, `sync-wave: -1`) — one-shot `migrate-and-seed` (миграции Drizzle + бутстрап каталога коктейлей, словаря Вордли и дефолтных `suggestion_rules`), запускается после создания секретов в wave `-2` и до обновления подов в wave `0`
- **backend** (`backend.yaml`, порт `3000`) — API (`/api/*`), WebSocket (`/ws`), liveness `/api/health/live`, readiness `/api/health/ready`, внутренний Prometheus `/metrics` (вне Traefik) и опциональные OTel-трейсы (через `http://alloy.observability.svc:4318` в VictoriaTraces с проверкой `k8s.namespace.name`), получает `Secret/gmd-env`
- **frontend** (`frontend.yaml`, `replicas: 2` + `PDB`, порт `8080` + внутренний `9090/metrics` через `METRICS_PORT`) — лёгкий Bun-сервер статики и SEO (`frontend/server/`), healthcheck `/healthz`, секретов не получает
- **redis** (`redis.yaml`, `redis:7.4-alpine`, порт `6379`) — rate limiting внутри неймспейса
- **dbx** (`dbx.yaml`, порт `4224`, PVC `dbx-data`) — веб-клиент для Postgres, Redis и Cloudflare R2 (не публикуется через Traefik; доступен приватно через Cloudflare Tunnel)
- **ingress** (`ingress.yaml`) — `Issuer/gmd-letsencrypt-prod` (`serviceType: ClusterIP`), `Certificate/gmd-tls` (`cert-manager`), `IngressRoute/gmd-https` (`websecure`: `/api` и `/ws` на `backend`, остальное на `frontend`) и `IngressRoute/gmd-http` (`web`: 301-редирект на HTTPS) для `le-xot.dev` через Traefik
- **cloudflared** (`cloudflared.yaml`) — Cloudflare Tunnel: публикует приватный `dbx.le-xot.dev` напрямую в `http://dbx:4224`; отдаёт метрики на `:2000/metrics`
- **monitoring** (`monitoring.yaml`) — `VMServiceScrape` для `backend` (`/metrics`) и `frontend` (`:9090/metrics`) плюс `VMPodScrape` для `cloudflared` (`:2000/metrics`) под VictoriaMetrics Operator
- **PostgreSQL** — внешний HA-кластер (`main-pg-rw.databases.svc:5432`, БД `lists`, роль `lexot`; адрес задан в `DATASOURCE_URL` внутри `gmd-env.sops.yaml`)
- **Cloudflare R2** — внешнее S3-совместимое хранилище изображений и аватаров в общем бакете с префиксами `images/` и `avatars/` (эндпоинт `S3_ENDPOINT`, ключи `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` и опциональные `S3_REGION`, `S3_BUCKET` задаются в `gmd-env.sops.yaml`)

## Секреты

### GitHub Actions

Для автоматического деплоя через Argo CD в настройках репозитория нужен один секрет:

- `ARGOCD_AUTH_TOKEN` — API-токен аккаунта `lexot` в Argo CD (ограничен проектом `tenant-lexot`). Если токен не задан, CI всё равно обновляет ветку `production`, а Argo CD подхватывает изменения авто-синком.

### Прод-секреты в Kubernetes (SOPS + KSOPS)

Хранятся в репозитории в зашифрованном виде с помощью **SOPS + age** ([.sops.yaml](../.sops.yaml)):

- `deploy/kubernetes/secrets/gmd-env.sops.yaml` — переменные окружения для `backend`, `migrations` и `dbx` (включая `DATASOURCE_URL`, `REDIS_URL`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`)
- `deploy/kubernetes/secrets/gmd-cloudflared.sops.yaml` — `TUNNEL_TOKEN` для `cloudflared`

Имена ключей открыты для читаемого `git diff`, значения (`data` / `stringData`) зашифрованы для двух `age`-ключей — личного (редактирование) и кластерного (расшифровка внутри `argocd-repo-server`).

`deploy/kubernetes/secret-generator.yaml` подключён в `kustomization.yaml` как KSOPS-генератор с аннотациями `argocd.argoproj.io/sync-wave: "-2"` и `kustomize.config.k8s.io/needs-hash: "true"`: при любом изменении секрета создаётся новый `Secret/<name>-<hash>` и зависимые поды перекатываются автоматически.

#### Работа с секретами

- Редактирование: `sops deploy/kubernetes/secrets/gmd-env.sops.yaml` → сохранить → commit & push в `master` → выкатить новым релиз-тегом (`bun run release auto --push`) или вручную через `workflow_dispatch` с `deploy_infra: true` (без пересборки образов).
- Ротация/добавление ключа: обновить публичные ключи в `.sops.yaml` и выполнить `sops updatekeys deploy/kubernetes/secrets/*.sops.yaml`.
- Файлы `**/*.sops.yaml` исключены из `bun fmt` в `.oxfmtrc.json`, чтобы форматтер не нарушал MAC-подпись SOPS.

## Релизы (SemVer-теги)

Выкатка в продакшен происходит по git-тегам в формате **`vMAJOR.MINOR.PATCH`** (начиная с `v3.0.0` после переезда на Kubernetes). Коммиты в `master` прогоняют только CI (тесты, сборки и smoke-тесты) и не трогают прод.

### Правила версионирования

Версия хранится в git-тегах формата `vMAJOR.MINOR.PATCH` (отдельные поля `version` в `package.json` не бампаются). Стартовый релиз после переезда на Kubernetes — **`v3.0.0`**.

| Компонент            | Когда повышается                                                                                                                      | Как запускать                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| **Patch** (`v3.0.1`) | Только `fix`, `perf`, `refactor`, `chore`, `docs`, обновления зависимостей, правки манифестов/секретов и реверты (`Revert "..."`)     | `bun run release auto --push` (или `patch`) |
| **Minor** (`v3.1.0`) | Среди не-мердж коммитов с прошлого тега есть хотя бы один `feat:` / `feat(<scope>):`                                                  | `bun run release auto --push` (или `minor`) |
| **Major** (`v4.0.0`) | Крупные вехи/архитектурные переезды — **только по явному решению владельца** (автоматически никогда не повышается, даже при `feat!:`) | `bun run release major --push` или `v4.0.0` |

> Если за релизный цикл накопились только технические `feat(agents):` / `feat(ci):` коммиты без пользовательских фич, а нужен именно `patch`, можно явно передать `bun run release patch --push` вместо `auto`.

### Как выпустить релиз

Через скрипт `scripts/release.ts` (в режиме `--dry-run` считает превью относительно `origin/master` из любой ветки/worktree; при реальном создании проверяет чистый working tree, ветку `master`, синхронизацию с `origin/master` и наличие новых коммитов с прошлого тега, создаёт аннотированный тег `vX.Y.Z`, а при ошибке `git push` откатывает локальный тег):

```bash
# Первый релиз на Kubernetes (предпросмотр → создание и пуш)
bun run release v3.0.0 --dry-run
bun run release v3.0.0 --push

# Последующие релизы: автоподбор minor/patch по коммитам с прошлого тега
bun run release auto --dry-run
bun run release auto --push

# Явный бамп (major — только по запросу)
bun run release patch --push
bun run release minor --push
bun run release major --push
```

Без `--push` тег создаётся только локально; публикация и деплой стартуют после `git push origin vX.Y.Z`.

## CI/CD (GitHub Actions)

Пайплайн описан в одном workflow (`.github/workflows/ci.yaml`, `CI & Release`) и запускается на `pull_request`, `push` в `master`, `push` тегов `v*.*.*` и вручную через `workflow_dispatch`:

1. **detect** — определяет режим запуска:
   - на `pull_request` и `push` в `master` вычисляет diff (в PR — от `base.sha`, на `master` — от последнего успешного `push`-прогона) и через `scripts/detect-changes.sh` включает только затронутые цели (`infra`, `migrations`, `backend`, `frontend`, `scripts`, `typecheck_frontend`) с `should_deploy=false`. Документация и `AGENTS.md` не триггерят сборки и тяжёлые тесты, но `doc-drift` и паритет `docs/api.md` запускаются в `lint-format` на каждом прогоне;
   - на `push` тега `v*.*.*` валидирует строгий SemVer `^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`, проверяет, что коммит тега входит в `origin/master`, и включает все проверки, все 3 образа и деплой с `image_tag=vX.Y.Z`;
   - на `workflow_dispatch` (разрешён только с `master` или SemVer-тега; все чекбоксы по умолчанию `false`) позволяет вручную выбрать цели — например, выкатить только `deploy_infra` после правки SOPS-секретов без пересборки образов, либо пересобрать отдельный сервис без утечки невыкаченных правок `deploy/kubernetes/` (при `deploy_infra: false` манифесты берутся из `origin/production`).
2. **Тесты и проверки (параллельно, только для затронутых частей; на релиз-теге — все):**
   - `lint-format` — `bun lint`, `bun format:check`, проверка doc-drift (`bun run test:doc-drift`), паритет `docs/api.md`, а также `bun run typecheck:scripts` + `bun run test:scripts` (если менялись `scripts/**`, корневые конфиги или `package.json`) и проверка drift миграций (если менялись `database/**`, `contract/**` или корневые зависимости);
   - `test-backend` — typecheck (`contract`, `database`, `backend`), архитектурные тесты `database` и юнит-тесты бэкенда (включая AOT);
   - `test-frontend` — typecheck фронтенда (запускается и при правках бэкенда из-за Eden-типов) и юнит-тесты фронтенда + статик-сервера (включая AOT);
   - `test-integration` — поднимает `postgres:17` и гоняет интеграционные тесты бэкенда.
3. **Сборка и smoke-тесты (`build-backend`, `build-frontend`, `build-migrations`, параллельно после зелёных тестов):**
   - каждый затронутый образ собирается один раз с `permissions: contents: read` (кэш `type=gha`, OCI-лейблы `source`/`revision`/`version`) и проходит smoke-тест через `scripts/smoke-test.sh`;
   - на `pull_request` и `push` в `master` образы **не пушатся**.
4. **Публикация (`publish-images`, только на тегах `v*.*.*` и `workflow_dispatch` после зелёных тестов и smoke-тестов):**
   - переиспользует тёплый кэш `type=gha` и пушит затронутые образы в GHCR с тегами `vX.Y.Z`, `sha-<commit>` и `latest`.
5. **deploy** (только на тегах `v*.*.*` и `workflow_dispatch`, если выбрана хотя бы одна цель) — синхронизирует `deploy/kubernetes/` в GitOps-ветку `production`, обновляя `newTag` в `kustomization.yaml` (на релиз-теге — `vX.Y.Z` для всех 3 образов; на `workflow_dispatch` — только для пересобранных, сохраняя остальные теги), затем триггерит sync приложения `games-movies-database` в Argo CD и ждёт статуса `Synced / Healthy`.
6. **release** (только на тегах `v*.*.*` после успешного `deploy`) — идемпотентно создаёт GitHub Release `vX.Y.Z` со списком опубликованных Docker-образов и автогенерируемыми release notes (`.github/release.yml`, diff от предыдущего `v*.*.*` тега).
7. **Очистка GHCR (`.github/workflows/cleanup-ghcr.yaml`)** — раз в неделю (и по `workflow_dispatch`, с поддержкой `dry_run`) запускает `scripts/cleanup-ghcr.sh`: удаляет untagged-манифесты и старые тегированные версии `backend`/`frontend`/`migrations` в GHCR, сохраняя `latest` и последние 10 тегированных версий. Для личных аккаунтов GitHub может потребовать либо роль `Admin` для репозитория в _Package settings → Manage Actions access_, либо опциональный секрет `GHCR_CLEANUP_TOKEN` (PAT с `read:packages` + `delete:packages`).

## Откат

| Способ           | Как                                                                                                 | Время    |
| ---------------- | --------------------------------------------------------------------------------------------------- | -------- |
| Через Argo CD UI | Открыть `games-movies-database` на `argocd.twir.app` → **History and Rollback**                     | секунды  |
| По релиз-тегу    | Поменять `newTag: vX.Y.Z` в `deploy/kubernetes/kustomization.yaml` в ветке `production`             | ~15 сек  |
| Через новый тег  | `git revert <merge-commit>` в `master` → выпустить новый patch-тег (`bun run release patch --push`) | ~3–6 мин |

Посмотреть дайджест текущего опубликованного образа:

```bash
docker buildx imagetools inspect ghcr.io/le-xot/games-movies-database-backend:latest | head -3
docker buildx imagetools inspect ghcr.io/le-xot/games-movies-database-frontend:latest | head -3
```

**Ограничение:** образ `migrations` — one-shot, и если схема БД уже уехала вперёд, откат кода её не отменит: сначала нужно откатить миграцию, потом бэкенд.
