#!/usr/bin/env bash
# Ежедневный бэкап PostgreSQL из docker-compose.infra.yml (gzip + ротация).
#
# Использование (из каталога деплоя, например через cron):
#   0 4 * * * cd /opt/games-movies-database && bash backup-db.sh >> /var/log/gmd-backup.log 2>&1
#
# Переменные окружения:
#   BACKUP_DIR=./backups       # куда складывать дампы
#   BACKUP_RETENTION_DAYS=14   # сколько дней хранить старые дампы
#   COMPOSE_FILE=docker-compose.infra.yml
set -euo pipefail

backup_dir="${BACKUP_DIR:-./backups}"
retention_days="${BACKUP_RETENTION_DAYS:-14}"
compose_file="${COMPOSE_FILE:-docker-compose.infra.yml}"

if [ -f .env ]; then
  pg_user="$(sed -nE "s/^POSTGRES_USER=['\"]?([^'\"]+)['\"]?$/\1/p" .env | head -n 1)"
  pg_db="$(sed -nE "s/^POSTGRES_DB=['\"]?([^'\"]+)['\"]?$/\1/p" .env | head -n 1)"
fi
pg_user="${pg_user:-le_xot}"
pg_db="${pg_db:-lists}"

mkdir -p "$backup_dir"
chmod 700 "$backup_dir"

timestamp="$(date -u +%Y%m%d-%H%M%S)"
target="${backup_dir}/${pg_db}-${timestamp}.sql.gz"
tmp="${target}.tmp"
trap 'rm -f "$tmp"' EXIT

docker compose -f "$compose_file" exec -T postgres \
  pg_dump --no-owner --no-privileges -U "$pg_user" "$pg_db" | gzip -c > "$tmp"

if [ ! -s "$tmp" ]; then
  echo "backup-db.sh: empty dump produced, aborting" >&2
  exit 1
fi

chmod 600 "$tmp"
mv "$tmp" "$target"
trap - EXIT

find "$backup_dir" -maxdepth 1 -type f -name "${pg_db}-*.sql.gz" -mtime "+${retention_days}" -delete

echo "backup-db.sh: saved ${target} ($(du -h "$target" | awk '{print $1}'))"
