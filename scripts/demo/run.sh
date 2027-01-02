#!/bin/bash
# Asks for the database and owner, so that neither is saved in a file or in shell history.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  newer=$(ls -d "$HOME"/.nvm/versions/node/v24*/bin 2>/dev/null | tail -1)
  [ -n "$newer" ] || { echo "Node 24 is needed."; exit 1; }
  PATH="$newer:$PATH"
fi
[ -n "${DATABASE_URL:-}" ] || { read -rsp "Database URL (hidden): " DATABASE_URL; echo; }
case "$DATABASE_URL" in
  postgres://*|postgresql://*) ;;
  *)
    # A pasted block leaves its other lines waiting. Throw them away so the shell does not run them.
    while read -r -t 1 _; do :; done
    echo "That is not a database URL. It must start with postgresql:// (copy it from Neon, under Connect)."
    exit 1
    ;;
esac
[ -n "${OWNER_EMAIL:-}" ] || read -rp "Your login email on the site: " OWNER_EMAIL
export DATABASE_URL OWNER_EMAIL DATABASE_ADMIN_URL="${DATABASE_ADMIN_URL:-$DATABASE_URL}"
npx vitest run -c scripts/demo/vitest.config.ts
