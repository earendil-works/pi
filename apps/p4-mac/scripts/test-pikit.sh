#!/usr/bin/env bash
# Runs the PiKit package's tests (`swift test`, given arguments passed on, as `--filter`) and fails unless Swift Testing
# reported a run that passed. `swift test` alone can exit 0 with tests left unrun: a test process whose main run loop
# is stopped ends through the async main's exit(0) before its summary (seen with an alert window left on screen, review
# round 3); `xcodebuild test` reports that run as failed.
#
#   scripts/test-pikit.sh [swift test arguments]
set -euo pipefail
cd "$(dirname "$0")/../PiKit"
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
swift test "$@" 2>&1 | tee "$log"
grep -Eq 'Test run with [0-9]+ tests? .*passed after' "$log" ||
	{ echo "test-pikit: Swift Testing reported no run that passed" >&2; exit 1; }
