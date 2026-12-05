# Деплой и эксплуатация

## Локальная сборка Docker-образа

```bash
docker build -t games-movies-database .
docker run -p 3000:3000 --env-file backend/.env games-movies-database
```

Образ многостадийный (`deps → runtime-deps → frontend-builder → runtime`): один контейнер собирает SPA-фронтенд и раздаёт его вместе с API на порту `3000`.

## Продакшен-стек (`docker-compose.yml`)

В продакшене поднимаются следующие сервисы:

- **postgres** (`postgres:17`) — основная БД с persistent volume
- **redis** (`redis:7-alpine`) — rate limiting (внутренняя сеть, без внешних портов)
- **rustfs** (`rustfs/rustfs:latest`) — S3-совместимое хранилище изображений и аватаров (веб-консоль выключена)
- **migrations** — one-shot сервис: запускает `migrate-and-seed` (миграции Drizzle + бутстрап каталога коктейлей на пустой базе) перед выкаткой `application`
- **application** — приложение за Traefik (`${APP_DOMAIN}`) с healthcheck на `/api/health/ready`
- **dbx** (`${DBX_DOMAIN}`) — веб-клиент для Postgres, Redis и RustFS (плагин S3 Browser)
- **logs** (Dozzle, `${LOGS_DOMAIN}`) — просмотр логов контейнеров

Дополнительные требования:

- Внешняя сеть `traefik-public` (attachable overlay) для Traefik.
- `dbx` и `logs` закрыты Traefik-middleware `ipallowlist` по `ADMIN_ALLOWED_IPS` — без этой переменной роутеры не соберутся.
- На публичных entrypoint'ах Traefik **не должно быть** `forwardedHeaders.insecure=true`, иначе клиент сможет подделывать `X-Real-Ip` / `X-Forwarded-For` и обходить `ipallowlist` и rate limits.
- Образы приложения и миграций тянутся из GHCR (`ghcr.io/le-xot/games-movies-database:latest`, `ghcr.io/le-xot/games-movies-database-migrations:latest`) анонимно — на сервере нет git и ничего не собирается. Если сделать пакеты приватными, потребуется `docker login ghcr.io` на сервере.

## Прод-переменные (`docker-compose.yml`)

Эти переменные читает не приложение, а `docker-compose.yml` и `scripts/render-env.sh` (все обязательны):

| Переменная                                            | Описание                                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Креды и имя БД (`POSTGRES_PASSWORD` обязателен)                               |
| `RUSTFS_ACCESS_KEY` / `RUSTFS_SECRET_KEY`             | Креды RustFS — должны совпадать с `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` |
| `APP_DOMAIN`                                          | Домен основного приложения                                                    |
| `DBX_DOMAIN`                                          | Домен веб-интерфейса DBX                                                      |
| `LOGS_DOMAIN`                                         | Домен веб-просмотра логов (Dozzle)                                            |
| `DBX_PASSWORD`                                        | Пароль веб-интерфейса DBX                                                     |
| `ADMIN_ALLOWED_IPS`                                   | IP/CIDR для `ipallowlist` на служебных роутерах (`dbx`, `logs`)               |

## Секреты

### GitHub Actions

Для CI/CD в настройках репозитория нужны:

- Секрет `SERVER_HOST` — адрес сервера
- Секрет `SERVER_USER` — SSH-пользователь
- Секрет `SERVER_SSH_KEY` — приватный SSH-ключ
- Переменная `DEPLOY_DIR` — каталог деплоя на сервере (обязательна)

### Прод-секреты на сервере

Хранятся во внешнем провайдере секретов (**Doppler** по умолчанию или **Infisical**):

- На сервере установлен CLI провайдера, read-only токен читается из файла с правами `600` (путь задаётся через `GMD_SECRETS_ENV`).
- `bash render-env.sh` (из каталога деплоя) рендерит `.env`. Руками продовый `.env` править нельзя — следующий деплой его перезапишет.
- Провайдер выбирается через `SECRETS_PROVIDER=doppler|infisical`; для Infisical дополнительно поддерживаются `INFISICAL_TOKEN`, `INFISICAL_PROJECT_ID`, `INFISICAL_ENV`, `INFISICAL_DOMAIN`.
- `render-env.sh` падает закрыто: если провайдер вернул пустой ответ или не хватает обязательных переменных compose (`POSTGRES_PASSWORD`, `RUSTFS_ACCESS_KEY`, `RUSTFS_SECRET_KEY`, `APP_DOMAIN`, `DBX_DOMAIN`, `LOGS_DOMAIN`), текущий `.env` остаётся нетронутым.

## CI/CD (GitHub Actions)

Пайплайн состоит из двух workflow (`.github/workflows/checks.yaml` и `.github/workflows/docker.yaml`). При пуше в `master`:

1. **Checks** — линт, форматирование, typecheck, тесты (backend, frontend, integration, scripts), проверка drift миграций, сборка обоих Docker-образов и smoke-тест приложения.
2. **Deploy / build** — запускается после зелёного `Checks` (`workflow_run`), собирает и пушит образы `application` и `migrations` в GHCR с тегами `latest` и `sha-<commit>` (кэш `type=gha`).
3. **Deploy / deploy** — копирует на сервер `docker-compose.yml`, `scripts/render-env.sh` и `scripts/rollback.sh`, затем по SSH:
   - устанавливает/проверяет плагин `docker-rollout` (версия и sha256 закреплены в workflow);
   - сохраняет id текущего образа `application` в `.rollback-image` и вешает тег `ghcr.io/le-xot/games-movies-database:rollback` (защита от `docker image prune`);
   - рендерит `.env` через `bash render-env.sh`;
   - пуллит `application` и `migrations`;
   - обновляет инфраструктуру (`postgres rustfs redis dbx logs`), прогоняет one-shot `migrations`, и выкатывает `application` без даунтайма через `docker rollout -t 60 --wait-after-healthy 5 application`.
4. **Health check** — проверяет `https://${APP_DOMAIN}/api/health/ready` (до 30 попыток с паузой 2 с). При успехе чистит старые образы (`docker image prune -f --filter until=168h`); при провале печатает логи и автоматически запускает `bash rollback.sh`.

## Откат

| Способ            | Как                                                                                                                                            | Время    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Автоматически     | Провал health-check в `Deploy` сам вызывает `scripts/rollback.sh`                                                                              | ~1 мин   |
| Руками на сервере | `cd <DEPLOY_DIR> && bash rollback.sh` — вернёт образ из `.rollback-image`                                                                      | секунды  |
| Через git         | `git revert <merge-commit>` в `master` — CI пересоберёт и выкатит                                                                              | ~5–8 мин |
| По SHA-тегу       | `docker tag ghcr.io/le-xot/games-movies-database:sha-<commit> ghcr.io/le-xot/games-movies-database:latest && docker rollout -t 60 application` | минуты   |

Посмотреть дайджест текущего опубликованного образа:

```bash
docker buildx imagetools inspect ghcr.io/le-xot/games-movies-database:latest | head -3
```

**Ограничение:** откатывается только `application`. Образ `migrations` — one-shot, и если схема БД уже уехала вперёд, откат кода её не отменит: сначала нужно откатить миграцию, потом приложение. В этом случае `rollback.sh` честно сообщит, что приложение не поднялось, вместо тихой поломки.
