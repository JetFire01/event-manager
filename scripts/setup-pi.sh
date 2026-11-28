#!/bin/bash
# Первичная настройка Pi (один раз), запускать на Mac в обычном терминале:
#   scripts/setup-pi.sh                 — чистая база
#   scripts/setup-pi.sh --with-dev-db   — перенести dev.db с Mac
set -euo pipefail
cd "$(dirname "$0")/.."
PI="${PI:-rpi-zero-2w}"

TMP="$(mktemp -d)"
REMOTE=""
cleanup() {
  rm -rf "$TMP"
  if [[ -n "$REMOTE" ]]; then ssh "$PI" "rm -rf '$REMOTE'"; fi
}
trap cleanup EXIT
cp scripts/pi/* "$TMP/"

# С Mac уезжают только эти переменные; JWT_SECRET создаётся на Pi.
(umask 077; grep -E '^(TELEGRAM_BOT_TOKEN|TELEGRAM_BOT_USERNAME|ADMIN_TELEGRAM_IDS|GEMINI_API_KEY|GEMINI_MODEL)=.' .env > "$TMP/secrets.env")

if [[ "${1:-}" == "--with-dev-db" ]]; then
  sqlite3 "file:$PWD/dev.db?mode=ro" ".backup $TMP/import.db"
  export DATABASE_URL="file:$TMP/import.db"
  npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code >/dev/null ||
    { echo "Схема dev.db не совпадает с schema.prisma — импорт отменён" >&2; exit 1; }
  # dev.db создавалась через db push: отмечаем существующие миграции применёнными.
  for d in prisma/migrations/*/; do
    m="$(basename "$d")"
    [[ -n "$(sqlite3 "$TMP/import.db" "select 1 from _prisma_migrations where migration_name='$m' and finished_at is not null")" ]] ||
      npx prisma migrate resolve --applied "$m"
  done
  npx prisma migrate status
elif [[ $# -gt 0 ]]; then
  echo "Неизвестный параметр: $1" >&2; exit 1
fi

REMOTE="$(ssh "$PI" 'mktemp -d')"
scp -q "$TMP"/* "$PI:$REMOTE/"
ssh -t "$PI" "sudo bash '$REMOTE/bootstrap.sh' \"\$(id -un)\""
