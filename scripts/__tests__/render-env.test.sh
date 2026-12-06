#!/usr/bin/env bash
# Tests for scripts/render-env.sh.
# Run: bash scripts/__tests__/render-env.test.sh
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$REPO_ROOT/scripts/render-env.sh"
failures=0

pass() { echo "ok - $1"; }
fail() { echo "not ok - $1"; failures=$((failures + 1)); }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/cleanbin"
for cmd in bash env mktemp sed grep mv chmod rm; do
  ln -sf "$(command -v "$cmd")" "$work/cleanbin/$cmd"
done

write_shim() { # $1=name $2=body
  printf '#!/usr/bin/env bash\n%s\n' "$2" > "$work/bin/$1"
  chmod +x "$work/bin/$1"
}

run() { (cd "$work" && PATH="$work/bin:$work/cleanbin" "$@"); }

REQUIRED_LINES='"POSTGRES_PASSWORD=x" "RUSTFS_ACCESS_KEY=rk" "RUSTFS_SECRET_KEY=rs" "APP_DOMAIN=app.example" "DBX_DOMAIN=dbx.example" "LOGS_DOMAIN=logs.example"'

# 1. renders .env from ./prod.enc.env by default
printf 'ENC=placeholder\n' > "$work/prod.enc.env"
write_shim sops "printf '%s\n' $REQUIRED_LINES \"ARGS=\$*\" 'FOO=bar'"
if run bash "$SCRIPT" >/dev/null 2>&1 \
  && grep -q '^FOO=bar$' "$work/.env" 2>/dev/null \
  && grep -q '^ARGS=decrypt --input-type dotenv --output-type dotenv \./prod\.enc\.env$' "$work/.env"; then
  pass "renders .env from ./prod.enc.env"
else
  fail "renders .env from ./prod.enc.env"
fi

# 2. .env is chmod 600
if [ "$(stat -c %a "$work/.env" 2>/dev/null)" = "600" ]; then
  pass ".env has mode 600"
else
  fail ".env has mode 600"
fi
rm -f "$work/prod.enc.env"

# 3. falls back to ./secrets/prod.enc.env when ./prod.enc.env is absent
mkdir -p "$work/secrets"
printf 'ENC=repo\n' > "$work/secrets/prod.enc.env"
if run bash "$SCRIPT" >/dev/null 2>&1 \
  && grep -q '^ARGS=decrypt --input-type dotenv --output-type dotenv \./secrets/prod\.enc\.env$' "$work/.env"; then
  pass "falls back to ./secrets/prod.enc.env"
else
  fail "falls back to ./secrets/prod.enc.env"
fi
rm -rf "$work/secrets"

# 4. respects SOPS_FILE and forwards SOPS_AGE_KEY_FILE
printf 'ENC=custom\n' > "$work/custom.enc.env"
write_shim sops "printf '%s\n' $REQUIRED_LINES \"ARGS=\$*\" \"KEY_FILE=\$SOPS_AGE_KEY_FILE\""
if run env SOPS_FILE="$work/custom.enc.env" SOPS_AGE_KEY_FILE="$work/keys.txt" bash "$SCRIPT" >/dev/null 2>&1 \
  && grep -q "^ARGS=decrypt --input-type dotenv --output-type dotenv $work/custom.enc.env$" "$work/.env" \
  && grep -q "^KEY_FILE=$work/keys.txt$" "$work/.env"; then
  pass "forwards SOPS_FILE and SOPS_AGE_KEY_FILE"
else
  fail "forwards SOPS_FILE and SOPS_AGE_KEY_FILE"
fi

# 5. falls back to $HOME/.local/bin/sops when sops is not on PATH
rm -f "$work/bin/sops"
mkdir -p "$work/fakehome/.local/bin"
cat > "$work/fakehome/.local/bin/sops" <<SHIM
#!/usr/bin/env bash
printf '%s\n' $REQUIRED_LINES 'FROM_LOCAL_BIN=1'
SHIM
chmod +x "$work/fakehome/.local/bin/sops"
if (cd "$work" && HOME="$work/fakehome" PATH="$work/cleanbin" SOPS_FILE="$work/custom.enc.env" bash "$SCRIPT") >/dev/null 2>&1 \
  && grep -q '^FROM_LOCAL_BIN=1$' "$work/.env"; then
  pass "falls back to \$HOME/.local/bin/sops"
else
  fail "falls back to \$HOME/.local/bin/sops"
fi

# 6. missing sops binary: exits non-zero, leaves .env untouched, no temp file
echo "KEEP=1" > "$work/.env"
if (cd "$work" && HOME="$work/emptyhome" PATH="$work/cleanbin" SOPS_FILE="$work/custom.enc.env" bash "$SCRIPT") >/dev/null 2>&1; then
  fail "missing sops binary exits non-zero"
else
  pass "missing sops binary exits non-zero"
  [ "$(cat "$work/.env")" = "KEEP=1" ] && pass "missing sops binary leaves .env untouched" || fail "missing sops binary leaves .env untouched"
  if compgen -G "$work/.env.tmp*" > /dev/null; then
    fail "missing sops binary leaves no temp file"
  else
    pass "missing sops binary leaves no temp file"
  fi
fi
rm -f "$work/custom.enc.env"

# 7. missing encrypted file: exits non-zero, leaves .env untouched, no temp file
write_shim sops "printf '%s\n' $REQUIRED_LINES"
echo "KEEP=2" > "$work/.env"
if run bash "$SCRIPT" >/dev/null 2>&1; then
  fail "missing sops file exits non-zero"
else
  pass "missing sops file exits non-zero"
  [ "$(cat "$work/.env")" = "KEEP=2" ] && pass "missing sops file leaves .env untouched" || fail "missing sops file leaves .env untouched"
  if compgen -G "$work/.env.tmp*" > /dev/null; then
    fail "missing sops file leaves no temp file"
  else
    pass "missing sops file leaves no temp file"
  fi
fi

# 8. sops failure: exits non-zero, leaves .env untouched, no temp file
printf 'ENC=broken\n' > "$work/prod.enc.env"
write_shim sops 'exit 3'
echo "KEEP=3" > "$work/.env"
if run bash "$SCRIPT" >/dev/null 2>&1; then
  fail "sops failure exits non-zero"
else
  pass "sops failure exits non-zero"
  [ "$(cat "$work/.env")" = "KEEP=3" ] && pass "sops failure leaves .env untouched" || fail "sops failure leaves .env untouched"
  if compgen -G "$work/.env.tmp*" > /dev/null; then
    fail "sops failure leaves no temp file"
  else
    pass "sops failure leaves no temp file"
  fi
fi

# 9. empty decrypted output: refuses to wipe .env
write_shim sops 'true'
echo "KEEP=4" > "$work/.env"
if run bash "$SCRIPT" >/dev/null 2>&1; then
  fail "empty sops output exits non-zero"
else
  pass "empty sops output exits non-zero"
  [ "$(cat "$work/.env")" = "KEEP=4" ] && pass "empty sops output leaves .env untouched" || fail "empty sops output leaves .env untouched"
fi

# 10. decrypted output without required compose keys: refuses (wrong file / partial render)
write_shim sops 'printf "%s\n" "POSTGRES_PASSWORD=x" "SOME_OTHER_CONFIG=1"'
echo "KEEP=5" > "$work/.env"
if run bash "$SCRIPT" >/dev/null 2>&1; then
  fail "incomplete sops output exits non-zero"
else
  pass "incomplete sops output exits non-zero"
  [ "$(cat "$work/.env")" = "KEEP=5" ] && pass "incomplete sops output leaves .env untouched" || fail "incomplete sops output leaves .env untouched"
fi

# 11. temp file uses a unique mktemp name (no fixed .env.tmp collisions)
cat > "$work/bin/sops" <<SHIM
#!/usr/bin/env bash
ls ./.env.tmp* | sed 's#^\\./##' > "\$SEEN_FILE"
printf '%s\n' $REQUIRED_LINES 'FOO=bar'
SHIM
chmod +x "$work/bin/sops"
if (cd "$work" && PATH="$work/bin:/usr/bin:/bin" SEEN_FILE="$work/seen.txt" bash "$SCRIPT") >/dev/null 2>&1 \
  && grep -qE '^\.env\.tmp\.[A-Za-z0-9]{6,}$' "$work/seen.txt" \
  && ! grep -qx '\.env\.tmp' "$work/seen.txt"; then
  pass "temp file uses a unique mktemp name"
else
  fail "temp file uses a unique mktemp name"
fi

# 12. decrypted dotenv output is preserved verbatim
cat > "$work/sops-sample.env" <<'FIXTURE'
POSTGRES_PASSWORD=s3cret
RUSTFS_ACCESS_KEY=rustfs-key
RUSTFS_SECRET_KEY=rustfs-secret
APP_DOMAIN=app.example
DBX_DOMAIN=dbx.example
LOGS_DOMAIN=logs.example
DATASOURCE_URL=postgresql://user:s3cret@postgres:5432/lists
CORS_ORIGINS=http://localhost:3000,https://app.example
JWT_SECRET="secret with spaces"
FIXTURE
cat > "$work/bin/sops" <<'SHIM'
#!/usr/bin/env bash
cat "$SAMPLE"
SHIM
chmod +x "$work/bin/sops"
if (cd "$work" && PATH="$work/bin:/usr/bin:/bin" SAMPLE="$work/sops-sample.env" bash "$SCRIPT") >/dev/null 2>&1 \
  && diff -q "$work/sops-sample.env" "$work/.env" > /dev/null; then
  pass "decrypted dotenv output is preserved verbatim"
else
  fail "decrypted dotenv output is preserved verbatim"
fi

# 13. host-hijacking vars (DOCKER_CONFIG) are filtered out of .env
write_shim sops "printf '%s\n' $REQUIRED_LINES 'FOO=bar' 'DOCKER_CONFIG=/root/.docker'"
if run bash "$SCRIPT" >/dev/null 2>&1 \
  && ! grep -q '^DOCKER_CONFIG=' "$work/.env" \
  && grep -q '^FOO=bar$' "$work/.env"; then
  pass "host-hijacking DOCKER_CONFIG is filtered"
else
  fail "host-hijacking DOCKER_CONFIG is filtered"
fi

if [ "$failures" -eq 0 ]; then
  echo "all tests passed"
else
  echo "$failures test(s) failed"
  exit 1
fi
