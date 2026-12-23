#!/bin/bash
# Checks that the project file holds no build setting (they are in Config/*.xcconfig) and lints the Swift files with
# swift-format (.swift-format, `--strict`): both first, so a finding fails in seconds, not after the tests.
#
# Then it runs the RoamKit package's tests (`swift test`, given arguments passed on, as `--filter`), which need no
# simulator, and fails unless Swift Testing reported a run that passed: `swift test` alone can exit 0 with tests left
# unrun (apps/roam-mac/scripts/test-pikit.sh).
#
#   scripts/test-roamkit.sh [swift test arguments]
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
if grep 'buildSettings =' Pi.xcodeproj/project.pbxproj | grep -vF 'buildSettings = {};'; then
	echo "test-roamkit: the project file holds build settings; they belong in Config/*.xcconfig" >&2
	exit 1
fi
paths=(App Extensions UITests Packages/*/Package.swift Packages/*/Sources Packages/*/Tests)
if ! xcrun swift-format lint --strict --recursive --configuration .swift-format "${paths[@]}"; then
	echo "test-roamkit: swift-format lint failed" >&2
	echo "test-roamkit: \`xcrun swift-format format -i -r ${paths[*]}\` fixes the layout findings" >&2
	exit 1
fi
echo "test-roamkit: swift-format lint: no findings"
(cd Packages/RoamKit && swift test "$@") 2>&1 | tee "$log"
if ! grep -Eq 'Test run with [0-9]+ tests? .*passed after' "$log"; then
	echo "test-roamkit: Swift Testing reported no run that passed" >&2
	exit 1
fi
