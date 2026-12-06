#!/usr/bin/env bash
# Renders .env for docker compose by decrypting the SOPS + age dotenv file.
#
# Usage (from the docker compose project directory):
#   bash render-env.sh
#
# Optional environment overrides:
#   SOPS_FILE=...          # encrypted dotenv path (default: ./prod.enc.env or ./secrets/prod.enc.env)
#   SOPS_AGE_KEY_FILE=...  # age private key path (sops default: ~/.config/sops/age/keys.txt)
#
# Fails closed: if decryption fails, returns empty output, or misses required
# docker-compose.yml variables, .env is left untouched.
set -euo pipefail

sops_bin="$(command -v sops || true)"
if [ -z "$sops_bin" ] && [ -x "$HOME/.local/bin/sops" ]; then
  sops_bin="$HOME/.local/bin/sops"
fi
if [ -z "$sops_bin" ]; then
  echo "render-env.sh: sops binary not found in PATH or $HOME/.local/bin/sops" >&2
  exit 1
fi

sops_file="${SOPS_FILE:-}"
if [ -z "$sops_file" ]; then
  if [ -f "./prod.enc.env" ]; then
    sops_file="./prod.enc.env"
  else
    sops_file="./secrets/prod.enc.env"
  fi
fi
if [ ! -f "$sops_file" ]; then
  echo "render-env.sh: sops file not found: $sops_file" >&2
  exit 1
fi

tmp="$(mktemp ./.env.tmp.XXXXXX)"
trap 'rm -f "$tmp"' EXIT

"$sops_bin" decrypt --input-type dotenv --output-type dotenv "$sops_file" > "$tmp"

# Denylist: variables that would hijack the host shell or the docker CLI when
# .env is sourced (e.g. DOCKER_CONFIG=/root/.docker left over from running
# docker as root breaks `docker compose` for unprivileged users).
sed -i -E '/^DOCKER_CONFIG=/d' "$tmp"

required_vars=(
  POSTGRES_PASSWORD
  RUSTFS_ACCESS_KEY
  RUSTFS_SECRET_KEY
  APP_DOMAIN
  DBX_DOMAIN
  LOGS_DOMAIN
)

missing=()
for var in "${required_vars[@]}"; do
  if ! grep -qE "^${var}=.+" "$tmp"; then
    missing+=("$var")
  fi
done

if [ ! -s "$tmp" ] || [ "${#missing[@]}" -gt 0 ]; then
  echo "render-env.sh: decrypted secrets are empty or incomplete (missing: ${missing[*]:-all}); .env left untouched" >&2
  exit 1
fi

mv "$tmp" .env
chmod 600 .env
echo "render-env.sh: .env rendered via sops ($sops_file)"
