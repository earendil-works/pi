#!/usr/bin/env bash
# Builds Pi.app as it ships (ERNDL-1375): a Release build with the payload (scripts/payload.sh: Node and this commit's
# p3) in Contents/Resources/runtime, signed from the inside out (scripts/sign-app.sh), then checked by the smoke test
# (scripts/smoke-app.sh). Output: build/Pi.app. scripts/dmg.sh packs it.
#
#   ./scripts/package-app.sh [identity]   identity: "-" (default) for an ad-hoc build; a Developer ID for a release
#
# Environment (optional): SKIP_PAYLOAD=1 reuses build/runtime; SKIP_SMOKE=1 leaves the smoke test out (CI runs it in
# its verify job, on the signed app).
set -euo pipefail
cd "$(dirname "$0")/.."
identity="${1:--}"

[ "${SKIP_PAYLOAD:-}" = 1 ] || ./scripts/payload.sh
[ -d build/runtime ] || { echo "package-app: build/runtime is missing" >&2; exit 1; }

xcodebuild -quiet -scheme Pi -configuration Release -derivedDataPath build/dd build
app=build/Pi.app
rm -rf "$app"
ditto build/dd/Build/Products/Release/Pi.app "$app"
ditto build/runtime "$app/Contents/Resources/runtime"
./scripts/sign-app.sh "$app" "$identity"
[ "${SKIP_SMOKE:-}" = 1 ] || ./scripts/smoke-app.sh "$app"
du -sh "$app"
