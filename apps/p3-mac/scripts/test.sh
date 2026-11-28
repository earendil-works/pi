#!/bin/sh
# Runs the app's tests from the command line, the gate for the app: against a p3 this script starts from the checkout
# on a data directory of its own, the UI tests and the package's tests through the Xcode project (`xcodebuild test`).
# The UI tests' runner is sandboxed and cannot start a p3 itself: it gets the data directory as `P3_DATA_DIR`
# (xcodebuild passes `TEST_RUNNER_P3_DATA_DIR` on). They take the screen while they run and need an unlocked Mac in
# automation mode (`sudo automationmodetool enable-automationmode-without-authentication`, once). Node 26.3.1 or newer
# on the PATH. Arguments go to xcodebuild, e.g. `-only-testing:PiUITests/PiUITests/testTheEditMenuIsThere`. When the
# tests fail, the p3's data directory and its log stay for reading.
set -eu
cd "$(dirname "$0")/.."
bin="$(pwd)/../p3/src/bin.ts"
p3() { node --conditions=source --disable-warning=ExperimentalWarning "$bin" "$@"; }

# Under /tmp: p3 refuses a data directory too long for its sockets. The log inside it: it holds the owner link p3
# prints.
data=$(mktemp -d /tmp/p3-mac-ui-XXXXXX)
# Node itself in the background (not the function): `$!` is then the server's pid, which `stop` ends.
node --conditions=source --disable-warning=ExperimentalWarning "$bin" server --dir "$data" >"$data/test.log" 2>&1 &
server=$!
stopped=false
stop() {
	if $stopped; then return; fi
	stopped=true
	kill "$server" 2>/dev/null || true
	wait "$server" 2>/dev/null || true
}
trap stop EXIT
# An interrupted run fails: never the success path.
trap 'stop; exit 130' INT TERM
tries=0
until p3 status --dir "$data" 2>/dev/null | head -n 1 | grep -qx running; do
	tries=$((tries + 1))
	if [ "$tries" -gt 600 ] || ! kill -0 "$server" 2>/dev/null; then
		echo "test.sh: p3 did not start; its log: $data/test.log" >&2
		exit 1
	fi
	sleep 0.1
done
if TEST_RUNNER_P3_DATA_DIR="$data" xcodebuild test -scheme Pi -derivedDataPath build/dd "$@"; then
	stop
	rm -rf "$data"
else
	echo "test.sh: the tests failed; the p3's data directory and log: $data" >&2
	exit 1
fi
