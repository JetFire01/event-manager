#!/bin/bash
# Сборка приложения для scripts/deploy.sh и npm test.
# Собирается текущее рабочее дерево (включая незакоммиченное) в отдельной папке,
# поэтому .env не попадает в сборку, а dev-серверу ничего не мешает.
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="${TUSOVKA_BUILD_DIR:-$HOME/Library/Caches/tusovka-deploy}/src"
mkdir -p "$SRC"

echo "== Исходники"
LOCK_OLD="$(shasum "$SRC/package-lock.json" 2>/dev/null | cut -d' ' -f1 || true)"
find "$SRC" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
# Удалённые, но ещё не закоммиченные файлы git всё равно перечисляет — пропускаем их.
git ls-files -co --exclude-standard -z |
  while IFS= read -r -d '' f; do if [[ -e "$f" ]]; then printf '%s\0' "$f"; fi; done |
  rsync -a --from0 --files-from=- ./ "$SRC/"

echo "== Сборка"
(
  cd "$SRC"
  unset DATABASE_URL JWT_SECRET TELEGRAM_BOT_TOKEN GEMINI_API_KEY
  if [[ ! -d node_modules || "$LOCK_OLD" != "$(shasum package-lock.json | cut -d' ' -f1)" ]]; then
    npm ci --no-audit --no-fund
  fi
  npx prisma generate
  npm run build
)
