#!/usr/bin/env bash
# Builds Pi.app as it ships, locally (ERNDL-1375): the payload, the unsigned app, its signature from the inside out and
# the smoke test, one script each, in the order CI's jobs run them (ERNDL-1089); then the app starting its own Pi end to
# end (the PackagedApp test plan, AppTests/LaunchTests.swift, ERNDL-1198: it takes the screen briefly). scripts/dmg.sh
# packs the result.
#
#   ./scripts/package-app.sh   signed by the identity scripts/release-env.sh names (the environment, else .env), ad hoc
#                              without one
#
# The smoke test reads the same settings: with DEVELOPMENT_TEAM set it checks the team's Developer ID signature and
# needs a clean checkout of the app's commit (scripts/smoke-app.sh), as CI's verify job does.
#
# Environment (optional): PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY, the update channel's appcast and EdDSA public key,
# which scripts/build-app.sh puts into the app (ERNDL-1383). Without them the app has no updater.
set -euo pipefail
[ $# = 0 ] || {
	echo "usage: package-app.sh (the identity: scripts/release-env.sh)" >&2
	exit 1
}
cd "$(dirname "$0")/.."
./scripts/payload.sh
./scripts/build-app.sh
./scripts/sign-app.sh build/Pi.app
./scripts/smoke-app.sh build/Pi.app
# Derived data of its own, with no Debug products, besides the test emptying the DYLD_ paths XCTest points at them
# (README, "Starting the Pi"). TEST_RUNNER_PI_APP names the app just built, also when the environment names another.
TEST_RUNNER_PI_APP="$PWD/build/Pi.app" xcodebuild test -scheme Pi -testPlan PackagedApp \
	-destination 'platform=macOS,arch=arm64' -derivedDataPath build/apptests
du -sh build/Pi.app
