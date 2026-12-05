#!/usr/bin/env bash
#
# Возвращает `backend`, `frontend` или оба сервиса на образ, который работал до
# последнего деплоя.
#
# Использование (из каталога деплоя):
#   bash rollback.sh            # откатить все сервисы, у которых есть .rollback-image-*
#   bash rollback.sh all        # то же самое
#   bash rollback.sh backend    # откатить только backend
#   bash rollback.sh frontend   # откатить только frontend
#
# `.github/workflows/ci.yaml` перед обновлением складывает id текущего образа в
# `.rollback-image-<service>`; при провале health-чека шаг деплоя вызывает
# `bash rollback.sh <service>`.
#
# Откатываются только сервисы приложения: миграции — отдельный one-shot образ,
# и если схема уже уехала вперёд, откат кода её не отменит. В таком случае
# скрипт честно скажет, что сервис не поднялся, вместо тихой поломки.
set -euo pipefail

TARGET="${1:-all}"
ATTEMPTS="${ROLLBACK_ATTEMPTS:-30}"

cd "$(dirname "$0")"

app_domain=""
if [ -f .env ]; then
  app_domain="$(sed -nE "s/^APP_DOMAIN=['\"]?([^'\"]+)['\"]?\$/\1/p" .env | head -n 1)"
fi

image_for() {
  case "$1" in
    backend) echo "ghcr.io/le-xot/games-movies-database-backend:latest" ;;
    frontend) echo "ghcr.io/le-xot/games-movies-database-frontend:latest" ;;
    *) return 1 ;;
  esac
}

health_url_for() {
  local service="$1"
  case "$service" in
    backend)
      if [ -n "${BACKEND_HEALTH_URL:-}" ]; then
        echo "$BACKEND_HEALTH_URL"
      elif [ "$TARGET" = "backend" ] && [ -n "${HEALTH_URL:-}" ]; then
        echo "$HEALTH_URL"
      elif [ -n "$app_domain" ]; then
        echo "https://${app_domain}/api/health/ready"
      fi
      ;;
    frontend)
      if [ -n "${FRONTEND_HEALTH_URL:-}" ]; then
        echo "$FRONTEND_HEALTH_URL"
      elif [ "$TARGET" = "frontend" ] && [ -n "${HEALTH_URL:-}" ]; then
        echo "$HEALTH_URL"
      elif [ -n "$app_domain" ]; then
        echo "https://${app_domain}/healthz"
      fi
      ;;
  esac
}

rollback_service() {
  local service="$1"
  local image state health_url previous
  image="$(image_for "$service")"
  state=".rollback-image-${service}"
  health_url="$(health_url_for "$service")"

  if [ -z "$health_url" ]; then
    echo "rollback.sh ($service): не задан HEALTH_URL и не найден APP_DOMAIN в .env" >&2
    return 1
  fi

  if [ ! -s "$state" ]; then
    echo "rollback.sh ($service): нет сохранённого образа ($state) — откатывать некуда" >&2
    return 1
  fi

  previous="$(head -n 1 "$state")"

  if ! docker image inspect "$previous" >/dev/null 2>&1; then
    echo "rollback.sh ($service): образ $previous отсутствует локально (удалён prune'ом)" >&2
    echo "rollback.sh ($service): нужен откат коммитом в master или пул по digest" >&2
    return 1
  fi

  echo "rollback.sh ($service): возвращаю $image на $previous"
  docker tag "$previous" "$image"

  if docker rollout --version >/dev/null 2>&1; then
    if ! docker rollout -t 60 --wait-after-healthy 5 "$service"; then
      echo "rollback.sh ($service): docker rollout не удался — переключаю через compose up --force-recreate" >&2
      docker compose up -d --force-recreate --no-deps "$service"
    fi
  else
    docker compose up -d --force-recreate --no-deps "$service"
  fi

  for _ in $(seq 1 "$ATTEMPTS"); do
    if curl -fsS --max-time 5 "$health_url" >/dev/null 2>&1; then
      echo "rollback.sh ($service): сервис снова отвечает на $health_url"
      return 0
    fi
    sleep 2
  done

  echo "rollback.sh ($service): откат не помог — нужен ручной разбор" >&2
  docker compose logs --tail 50 "$service" || true
  return 1
}

case "$TARGET" in
  backend | frontend)
    rollback_service "$TARGET"
    ;;
  all)
    services=()
    for candidate in backend frontend; do
      if [ -s ".rollback-image-${candidate}" ]; then
        services+=("$candidate")
      fi
    done

    if [ "${#services[@]}" -eq 0 ]; then
      echo "rollback.sh: нет сохранённых образов (.rollback-image-backend / .rollback-image-frontend) — откатывать некуда" >&2
      exit 1
    fi

    failed=0
    for service in "${services[@]}"; do
      if ! rollback_service "$service"; then
        failed=1
      fi
    done
    exit "$failed"
    ;;
  *)
    echo "rollback.sh: неизвестная цель '$TARGET' (допустимо: backend, frontend, all)" >&2
    exit 1
    ;;
esac
