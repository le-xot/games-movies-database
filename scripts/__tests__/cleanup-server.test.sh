#!/usr/bin/env bash
# Tests for scripts/cleanup-server.sh.
# Run: bash scripts/__tests__/cleanup-server.test.sh
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$REPO_ROOT/scripts/cleanup-server.sh"
failures=0

pass() { echo "ok - $1"; }
fail() { echo "not ok - $1"; failures=$((failures + 1)); }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"

cp "$SCRIPT" "$work/cleanup-server.sh"

export DOCKER_LOG="$work/docker.log"
cat > "$work/bin/docker" <<'EOF'
#!/usr/bin/env bash
printf 'docker %s\n' "$*" >> "$DOCKER_LOG"
case "$1" in
  ps)
    printf 'cid-backend\ncid-frontend\n'
    ;;
  inspect)
    printf 'sha256:running-backend\nsha256:running-frontend\n'
    ;;
  images)
    cat <<'IMAGES'
ghcr.io/le-xot/games-movies-database-backend:latest sha256:running-backend
ghcr.io/le-xot/games-movies-database-backend:rollback sha256:rollback-backend
ghcr.io/le-xot/games-movies-database-backend:sha-old111 sha256:old-backend
ghcr.io/le-xot/games-movies-database-backend:sha-same-as-rollback sha256:rollback-backend
ghcr.io/le-xot/games-movies-database-frontend:latest sha256:running-frontend
ghcr.io/le-xot/games-movies-database-frontend:rollback sha256:rollback-frontend
ghcr.io/le-xot/games-movies-database-frontend:sha-old222 sha256:old-frontend
ghcr.io/le-xot/games-movies-database-migrations:latest sha256:latest-migrations
ghcr.io/le-xot/games-movies-database-migrations:sha-old333 sha256:old-migrations
ghcr.io/le-xot/games-movies-database:latest sha256:legacy-monolith
ghcr.io/le-xot/games-movies-database:rollback sha256:legacy-monolith-rb
ghcr.io/le-xot/games-movies-database-backend:<none> sha256:dangling-id
traefik:v3.0 sha256:other-service
IMAGES
    ;;
esac
exit 0
EOF
chmod +x "$work/bin/docker"

printf 'sha256:rollback-backend\n' > "$work/.rollback-image-backend"
printf 'sha256:rollback-frontend\n' > "$work/.rollback-image-frontend"
: > "$DOCKER_LOG"

if (cd "$work" && PATH="$work/bin:$PATH" bash ./cleanup-server.sh); then
  pass "cleanup-server exits 0"
else
  fail "cleanup-server exits 0"
fi

log="$(cat "$DOCKER_LOG")"

assert_in_log() {
  local name="$1"
  local pattern="$2"
  if printf '%s\n' "$log" | grep -Fq "$pattern"; then
    pass "$name"
  else
    fail "$name (missing: $pattern)"
  fi
}

assert_not_in_log() {
  local name="$1"
  local pattern="$2"
  if printf '%s\n' "$log" | grep -Fq "$pattern"; then
    fail "$name (unexpected: $pattern)"
  else
    pass "$name"
  fi
}

assert_in_log "prunes stopped containers of gmd.stack only" "docker container prune -f --filter label=gmd.stack=true"
assert_in_log "removes old backend sha tag" "docker rmi ghcr.io/le-xot/games-movies-database-backend:sha-old111"
assert_in_log "removes old frontend sha tag" "docker rmi ghcr.io/le-xot/games-movies-database-frontend:sha-old222"
assert_in_log "removes old migrations sha tag" "docker rmi ghcr.io/le-xot/games-movies-database-migrations:sha-old333"
assert_in_log "removes legacy monolithic latest tag" "docker rmi ghcr.io/le-xot/games-movies-database:latest"
assert_in_log "removes legacy monolithic rollback tag" "docker rmi ghcr.io/le-xot/games-movies-database:rollback"
assert_in_log "prunes dangling images immediately without 168h delay" "docker image prune -f"
assert_in_log "prunes old builder cache" "docker builder prune -f --filter until=24h"

assert_not_in_log "keeps backend:latest" "docker rmi ghcr.io/le-xot/games-movies-database-backend:latest"
assert_not_in_log "keeps backend:rollback" "docker rmi ghcr.io/le-xot/games-movies-database-backend:rollback"
assert_not_in_log "keeps frontend:latest" "docker rmi ghcr.io/le-xot/games-movies-database-frontend:latest"
assert_not_in_log "keeps frontend:rollback" "docker rmi ghcr.io/le-xot/games-movies-database-frontend:rollback"
assert_not_in_log "keeps migrations:latest" "docker rmi ghcr.io/le-xot/games-movies-database-migrations:latest"
assert_not_in_log "keeps tag sharing protected rollback image ID" "docker rmi ghcr.io/le-xot/games-movies-database-backend:sha-same-as-rollback"
assert_not_in_log "does not rmi <none> tag directly" "docker rmi ghcr.io/le-xot/games-movies-database-backend:<none>"
assert_not_in_log "never touches unrelated images like traefik" "docker rmi traefik:v3.0"
assert_not_in_log "never prunes volumes" "volume prune"
assert_not_in_log "never uses image prune -a" "image prune -a"

if [ "$failures" -ne 0 ]; then
  echo "$failures test(s) failed" >&2
  exit 1
fi
echo "all tests passed"
