#!/bin/bash
# Lints the Swift files with swift-format (.swift-format, `--strict`) and fails on any finding, which it prints, as it
# fails when the lint cannot run (no swift-format, a configuration it cannot read, a file it cannot parse). First, so a
# finding fails in seconds, not after the tests.
#
# Then it runs the PiKit package's tests (`swift test`, given arguments passed on, as `--filter`) and fails unless
# Swift Testing reported a run that passed. `swift test` alone can exit 0 with tests left unrun: a test process whose
# main run loop is stopped ends through the async main's exit(0) before its summary (seen with an alert window left on
# screen, review round 3); `xcodebuild test` reports that run as failed.
#
#   scripts/test-pikit.sh [swift test arguments]
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
paths=(PiKit App UITests AppTests scripts)
log="$(mktemp)"
lint="$(mktemp)"
trap 'rm -f "$log" "$lint"' EXIT
if ! xcrun swift-format lint --strict --recursive --configuration .swift-format "${paths[@]}" >"$lint" 2>&1; then
	cat "$lint" >&2
	echo "test-pikit: swift-format lint failed" >&2
	echo "test-pikit: \`xcrun swift-format format -i -r ${paths[*]}\` fixes the layout findings" >&2
	exit 1
fi
echo "test-pikit: swift-format lint: no findings"
(cd PiKit && swift test "$@") 2>&1 | tee "$log"
if ! grep -Eq 'Test run with [0-9]+ tests? .*passed after' "$log"; then
	echo "test-pikit: Swift Testing reported no run that passed" >&2
	exit 1
fi
