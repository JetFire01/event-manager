#!/bin/bash
# Сборка на Mac, тесты и выкладка на Pi: scripts/deploy.sh [--build-only]
# SKIP_TESTS=1 — выложить без тестов.
set -euo pipefail
cd "$(dirname "$0")/.."
PI="${PI:-rpi-zero-2w}"
CACHE="${TUSOVKA_BUILD_DIR:-$HOME/Library/Caches/tusovka-deploy}"
SRC="$CACHE/src"; REL="$CACHE/release"; MIG="$CACHE/migrate"
NAME="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$MIG"

scripts/build.sh
if [[ -z "${SKIP_TESTS:-}" ]]; then
  # Пока тесты не пройдены, на Pi ничего не уезжает.
  node tests/run.mjs --no-build || { echo "Тесты не прошли — выкладка отменена" >&2; exit 1; }
fi

echo "== Релиз под linux-arm64"
rm -rf "$REL"; mkdir -p "$REL"
rsync -a "$SRC/.next/standalone/" "$REL/"
rsync -a "$SRC/.next/static" "$REL/.next/"
rsync -a "$SRC/public" "$REL/"
# sharp нужен только для next/image, который в проекте не используется.
rm -rf "$REL/node_modules/@img" "$REL/node_modules/sharp" "$REL"/node_modules/@libsql/darwin-*
read -r LV LI < <(node -p "const p=require('$SRC/package-lock.json').packages['node_modules/@libsql/linux-arm64-gnu'];p.version+' '+p.integrity")
PK="$(mktemp -d)"; trap 'rm -rf "$PK"' EXIT
(cd "$PK" && npm pack --silent "@libsql/linux-arm64-gnu@$LV" >/dev/null)
TGZ="$(ls "$PK"/*.tgz)"
[[ "sha512-$(openssl dgst -sha512 -binary "$TGZ" | base64 | tr -d '\n')" == "$LI" ]] ||
  { echo "Контрольная сумма @libsql/linux-arm64-gnu не совпала" >&2; exit 1; }
mkdir -p "$REL/node_modules/@libsql/linux-arm64-gnu"
tar xzf "$TGZ" -C "$REL/node_modules/@libsql/linux-arm64-gnu" --strip-components=1

if [[ -n "$(find "$REL" -name '.env*' -o -name '*.db' -o -name '*.dylib' -o -name '*darwin*.node')" ]]; then
  echo "В релиз попали лишние файлы (.env, база или модули macOS)" >&2; exit 1
fi

echo "== Prisma CLI для миграций"
PV="$(node -p "require('$SRC/node_modules/prisma/package.json').version")"
if [[ "$(cat "$MIG/.version" 2>/dev/null || true)" != "$PV" ]]; then
  rm -rf "$MIG"; mkdir -p "$MIG"
  echo "{\"private\":true,\"dependencies\":{\"prisma\":\"$PV\",\"dotenv\":\"^17\"}}" > "$MIG/package.json"
  (cd "$MIG" && PRISMA_CLI_BINARY_TARGETS=linux-arm64-openssl-3.0.x \
    npm i --os=linux --cpu=arm64 --libc=glibc --no-audit --no-fund)
  ls "$MIG"/node_modules/@prisma/engines/schema-engine-linux-arm64* >/dev/null
  echo "$PV" > "$MIG/.version"
fi
rsync -a --delete "$SRC/prisma/" "$MIG/prisma/"
cp "$SRC/prisma.config.ts" "$MIG/"
if [[ "${1:-}" == "--build-only" ]]; then echo "Собрано: $REL"; exit 0; fi

echo "== Выкладка на $PI"
ssh "$PI" "test -x /usr/local/sbin/tusovka-release" ||
  { echo "Pi не настроен — сначала scripts/setup-pi.sh" >&2; exit 1; }
rsync -a --delete "$MIG/" "$PI:/opt/tusovka/migrate/"
rsync -a --link-dest=/opt/tusovka/current/ "$REL/" "$PI:/opt/tusovka/releases/$NAME/"
ssh "$PI" "chmod -R go+rX /opt/tusovka/releases/$NAME /opt/tusovka/migrate && sudo -n /usr/local/sbin/tusovka-release $NAME"
# Оставляем три последних релиза.
ssh "$PI" 'cd /opt/tusovka/releases && ls -1 | sort -r | tail -n +4 | xargs -r rm -rf'
