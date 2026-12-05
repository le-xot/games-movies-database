#!/usr/bin/env bash
# Чистит старые Docker-артефакты проекта на сервере после успешного деплоя,
# не трогая запущенные контейнеры, тома, чужие образы и актуальные `:rollback`.
# Использование (из каталога деплоя): bash cleanup-server.sh
set -euo pipefail

cd "$(dirname "$0")"

# 1. Удаляем остановленные контейнеры нашего стека (например, one-shot `migrations`),
#    не затрагивая контейнеры других проектов на сервере.
docker container prune -f --filter "label=gmd.stack=true" >/dev/null || true

# 2. Собираем защищённые ID образов: всё, что используют существующие контейнеры,
#    плюс актуальные `.rollback-image-{backend,frontend}`.
protected_ids="$(docker ps -aq | xargs -r docker inspect --format '{{.Image}}' 2>/dev/null || true)"
for f in .rollback-image-backend .rollback-image-frontend; do
  if [ -s "$f" ]; then
    protected_ids="$(printf '%s\n%s\n' "$protected_ids" "$(tr -d '\r\n' < "$f")")"
  fi
done

is_protected_id() {
  local id="$1"
  [ -z "$id" ] && return 1
  printf '%s\n' "$protected_ids" | grep -Fqx "$id"
}

# 3. Удаляем устаревшие теги только наших образов (например, старый монолитный
#    `games-movies-database:*` или старые ручные `:sha-*`), сохраняя `:latest` и `:rollback`
#    для активных сервисов (`backend`, `frontend`, `migrations`).
while IFS=' ' read -r ref id; do
  [ -z "$ref" ] && continue
  case "$ref" in
    *:\<none\> | \
    ghcr.io/le-xot/games-movies-database-backend:latest | \
    ghcr.io/le-xot/games-movies-database-backend:rollback | \
    ghcr.io/le-xot/games-movies-database-frontend:latest | \
    ghcr.io/le-xot/games-movies-database-frontend:rollback | \
    ghcr.io/le-xot/games-movies-database-migrations:latest)
      continue
      ;;
    ghcr.io/le-xot/games-movies-database:* | \
    ghcr.io/le-xot/games-movies-database-*:*)
      if is_protected_id "$id"; then
        continue
      fi
      docker rmi "$ref" >/dev/null 2>&1 || true
      ;;
  esac
done < <(docker images --no-trunc --format '{{.Repository}}:{{.Tag}} {{.ID}}' 2>/dev/null || true)

# 4. Сразу чистим все dangling-образы (`<none>:<none>` — предыдущие `:latest` и старые
#    слои от прошлых деплоев). Актуальные `:rollback`-образы имеют тег и не удаляются.
docker image prune -f >/dev/null || true

# 5. На сервере ничего не собирается — чистим старый build-кэш, если остался.
docker builder prune -f --filter "until=24h" >/dev/null 2>&1 || true
