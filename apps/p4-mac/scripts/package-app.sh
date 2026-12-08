#!/usr/bin/env bash
# Builds Pi.app as it ships, locally (ERNDL-1375): the payload, the unsigned app, its signature from the inside out and
# the smoke test, one script each, in the order CI's jobs run them (ERNDL-1089). scripts/dmg.sh packs the result.
#
#   ./scripts/package-app.sh [identity]   identity: "-" (default) for an ad-hoc build; a Developer ID for a release
#
# The smoke test runs without a team here, so a Developer ID build is not checked for its team and certificate: CI's
# verify job passes the team (scripts/smoke-app.sh <app> <team>).
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/payload.sh
./scripts/build-app.sh
./scripts/sign-app.sh build/Pi.app "${1:--}"
./scripts/smoke-app.sh build/Pi.app
du -sh build/Pi.app
