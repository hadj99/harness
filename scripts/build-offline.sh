#!/usr/bin/env bash
# Builds the offline client bundle (out/) that ships inside the Android APK.
# The /api routes and middleware are server-only, so they are set aside for the export.
set -euo pipefail
cd "$(dirname "$0")/.."

restore() {
  [ -d .api-backup ] && mv .api-backup src/app/api
  [ -f .middleware-backup ] && mv .middleware-backup src/middleware.ts
}
trap restore EXIT

mv src/app/api .api-backup
[ -f src/middleware.ts ] && mv src/middleware.ts .middleware-backup

STATIC_EXPORT=1 npx next build
echo "Offline bundle ready in out/"
