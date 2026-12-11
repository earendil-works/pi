#!/usr/bin/env bash
# Runs the PiKit package's tests (`swift test`, given arguments passed on, as `--filter`) and fails unless Swift Testing
# reported a run that passed. `swift test` alone can exit 0 with tests left unrun: a test process whose main run loop
# is stopped ends through the async main's exit(0) before its summary (seen with an alert window left on screen, review
# round 3); `xcodebuild test` reports that run as failed.
#
# Then it lints the Swift files with swift-format (.swift-format) and says how many findings there are, without
# failing on them: the reformat that fixes them comes with the folders by feature (the plan's N3), which then makes
# the lint fail the run (`--strict`). The lint itself failing (no swift-format, a configuration it cannot read, a file
# it cannot parse) fails the run now.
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
if ! xcrun swift-format lint --recursive --configuration .swift-format PiKit App UITests scripts >"$lint" 2>&1; then
	cat "$lint" >&2
	echo "test-pikit: swift-format lint failed" >&2
	exit 1
fi
findings="$(grep -Ec ': warning: \[' "$lint" || true)"
echo "test-pikit: swift-format lint: $findings findings (not enforced yet; \`xcrun swift-format lint -r PiKit App UITests scripts\` lists them)"
