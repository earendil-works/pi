#!/usr/bin/env bash
# Runs the PiKit package's tests (`swift test`, given arguments passed on, as `--filter`) and fails unless Swift Testing
# reported a run that passed. `swift test` alone can exit 0 with tests left unrun: a test process whose main run loop
# is stopped ends through the async main's exit(0) before its summary (seen with an alert window left on screen, review
# round 3); `xcodebuild test` reports that run as failed.
#
# Then it lints the Swift files with swift-format (.swift-format, `--strict`) and fails on any finding, which it
# prints, as it fails when the lint cannot run (no swift-format, a configuration it cannot read, a file it cannot parse).
#
#   scripts/test-pikit.sh [swift test arguments]
set -euo pipefail
cd "$(dirname "$0")/.."
log="$(mktemp)"
lint="$(mktemp)"
trap 'rm -f "$log" "$lint"' EXIT
(cd PiKit && swift test "$@") 2>&1 | tee "$log"
if ! grep -Eq 'Test run with [0-9]+ tests? .*passed after' "$log"; then
	echo "test-pikit: Swift Testing reported no run that passed" >&2
	exit 1
fi
if ! xcrun swift-format lint --strict --recursive --configuration .swift-format PiKit App UITests scripts >"$lint" 2>&1; then
	cat "$lint" >&2
	echo "test-pikit: swift-format lint failed (\`xcrun swift-format format -i -r PiKit App UITests scripts\` fixes the layout findings)" >&2
	exit 1
fi
echo "test-pikit: swift-format lint: no findings"
