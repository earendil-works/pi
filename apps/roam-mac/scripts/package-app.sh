#!/bin/bash
# Builds Pi Roam.app as it ships, locally (ERNDL-1375): this commit's Pi Roam build (`npm run pieces:roam:local`, as
# CI's build-pi-roam job makes it, without its trial), the payload assembled from it, the unsigned app, its signature
# from the inside out and the smoke test, one script each, in the order CI's jobs run them (ERNDL-1089); then the app
# starting its own Pi end to end (the PackagedApp test plan, AppTests/LaunchTests.swift's start test, ERNDL-1198, and
# its start of a named Pi picked in the menu bar item, ERNDL-1220: it takes the screen briefly). scripts/dmg.sh packs
# the result. The build goes into a folder of this run's own in $TMPDIR, removed at the end; it needs what the README's
# "Package" names, pi-env's daemons in the checkout's packages/env/bin among it (scripts/nightly-daemons.sh puts the
# nightly's there), which the app carries and sign-app.sh checks the app's against.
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
unset CDPATH
[ $# = 0 ] || {
	echo "usage: package-app.sh (the identity: scripts/release-env.sh)" >&2
	exit 1
}
cd "$(dirname "$0")/.."
build="$(mktemp -d "${TMPDIR:-/tmp}/pi-roam-mac-build-XXXXXX")"
trap 'rm -rf "$build"' EXIT
(cd ../.. && npm run pieces:roam:local -- --out "$build")
./scripts/payload.sh "$build"
./scripts/build-app.sh
./scripts/sign-app.sh "build/Pi Roam.app" ../../packages/env
./scripts/smoke-app.sh "build/Pi Roam.app"
# Derived data of its own, with no Debug products, besides the test emptying the DYLD_ paths XCTest points at them
# (README, "Starting the Pi"). TEST_RUNNER_PI_APP names the app just built, also when the environment names another.
# A plan whose selection names no test passes with none run (Xcode 27.2), so its two tests must have run.
TEST_RUNNER_PI_APP="$PWD/build/Pi Roam.app" xcodebuild test -scheme Pi -testPlan PackagedApp \
	-destination 'platform=macOS,arch=arm64' -derivedDataPath build/apptests | tee build/apptests.log
grep -q "Executed 2 tests, with 0 failures" build/apptests.log || {
	echo "package-app.sh: the PackagedApp plan did not run exactly its two tests" >&2
	exit 1
}
du -sh "build/Pi Roam.app"
