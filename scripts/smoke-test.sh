#!/usr/bin/env bash
# Smoke-тест собранного Docker-образа backend, frontend или migrations до публикации в GHCR.
# Использование: bash scripts/smoke-test.sh <backend|frontend|migrations> <image>
set -euo pipefail

target="${1:-}"
image="${2:-}"

if [ -z "$target" ] || [ -z "$image" ]; then
  echo "Использование: $0 <backend|frontend|migrations> <image>" >&2
  exit 1
fi

container="gmd-${target}-smoke-$$"
cleanup() {
  local rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "Smoke-тест $target провалился, логи контейнера:" >&2
    docker logs "$container" >&2 || true
  fi
  docker rm -f "$container" >/dev/null 2>&1 || true
  exit "$rc"
}
trap cleanup EXIT

case "$target" in
  backend)
    docker run -d --name "$container" -p 127.0.0.1::3000 \
      -e NODE_ENV=production \
      -e DATASOURCE_URL=postgresql://user:password@127.0.0.1:5432/db \
      -e JWT_SECRET=ci-smoke-secret-32-chars-minimum! \
      -e TWITCH_CALLBACK_URL=http://localhost:3000/api/auth/twitch/callback \
      -e S3_ENDPOINT=https://smoke.r2.cloudflarestorage.com \
      -e S3_ACCESS_KEY_ID=smoke-access-key \
      -e S3_SECRET_ACCESS_KEY=smoke-secret-key \
      "$image" >/dev/null

    host_port="$(docker port "$container" 3000/tcp | head -n 1 | awk -F: '{print $NF}')"
    base_url="http://127.0.0.1:${host_port}"

    # --max-time обязателен: пока Redis недоступен, первый запрос ждёт
    # переподключения десятками секунд, и цикл перестаёт быть ограничением.
    for _ in $(seq 1 30); do
      if curl -fsS --max-time 2 "${base_url}/api/health" >/dev/null; then break; fi
      sleep 1
    done

    curl -fsS --max-time 5 "${base_url}/api/health" | grep -q '"status":"ok"'
    # Проверяем, что неизвестный путь под /api отдаёт JSON-конверт ApiErrorDto.
    curl -sS --max-time 5 "${base_url}/api/nope" | grep -q '"statusCode":404'
    # Проверяем валидацию `:param`-роута Elysia + auth-гард (401, а не 500), `wget` для healthcheck и CA-бандл для исходящего HTTPS.
    curl -sS --max-time 5 -X DELETE "${base_url}/api/likes/123" | grep -q '"statusCode":401'
    docker exec "$container" wget -q -T 2 -O /dev/null http://127.0.0.1:3000/api/health
    docker exec "$container" test -s /etc/ssl/certs/ca-certificates.crt
    ;;

  frontend)
    docker run -d --name "$container" -p 127.0.0.1::8080 \
      -e APP_PUBLIC_URL=https://le-xot.dev \
      "$image" >/dev/null

    host_port="$(docker port "$container" 8080/tcp | head -n 1 | awk -F: '{print $NF}')"
    base_url="http://127.0.0.1:${host_port}"

    for _ in $(seq 1 30); do
      if curl -fsS --max-time 2 "${base_url}/healthz" >/dev/null; then break; fi
      sleep 1
    done

    curl -fsS --max-time 5 "${base_url}/healthz" | grep -q '"status":"ok"'
    curl -fsS --max-time 5 "${base_url}/db/games" | grep -q '<!doctype html'
    curl -fsS --max-time 5 "${base_url}/db/games" | grep -q 'Игры Лешота'
    curl -fsS --max-time 5 "${base_url}/sitemap.xml" | grep -q '<urlset'

    miniapp_headers="$(curl -fsSI --max-time 5 "${base_url}/tg/wordle")"
    printf '%s\n' "$miniapp_headers" | grep -qi 'https://web.telegram.org'
    ! printf '%s\n' "$miniapp_headers" | grep -qi '^x-frame-options:'

    home_html="$(curl -fsS --max-time 5 "${base_url}/")"
    asset_path="$(printf '%s\n' "$home_html" | grep -oE '/assets/[^"'\'' ]+\.js' | awk 'NR == 1 { print }')"
    test -n "$asset_path"
    br_headers="$(curl -fsS --max-time 5 -D - -o /dev/null -H 'Accept-Encoding: br, gzip' "${base_url}${asset_path}")"
    printf '%s\n' "$br_headers" | grep -qi '^content-encoding: br'
    printf '%s\n' "$br_headers" | grep -qi '^vary: .*accept-encoding'

    docker exec "$container" wget -q -T 2 -O /dev/null http://127.0.0.1:8080/healthz
    ;;

  migrations)
    # Проверяем запуск AOT-бинаря `/app/migrate` от `USER bun` (линковка musl/libstdc++),
    # ожидаемый fail-fast без DATASOURCE_URL и читаемость журнала миграций.
    set +e
    mig_output="$(docker run --rm "$image" 2>&1)"
    mig_rc=$?
    set -e
    test "$mig_rc" -eq 1
    printf '%s\n' "$mig_output" | grep -q 'DATASOURCE_URL is not set'
    docker run --rm --entrypoint /bin/sh "$image" -c 'test -r /app/migrations/meta/_journal.json && test -s /app/migrations/meta/_journal.json && test -s /etc/ssl/certs/ca-certificates.crt'
    ;;

  *)
    echo "Неизвестная цель smoke-теста: $target (ожидается backend, frontend или migrations)" >&2
    exit 1
    ;;
esac
