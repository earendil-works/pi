#!/usr/bin/env bash
# The packaged app starts its own Pi, end to end (ERNDL-1198, part A): scripts/start-test.swift, compiled with PiKit's
# Runtime.swift and Quarantine.swift, launches the app on a new data directory with no Pi and checks that it copies its
# runtime, starts p4 from the copy and shows the page, that the Pi outlives the app's quit, and that the next launch
# uses it. Takes the screen briefly: a window opens and closes twice.
#
# On every way out, also an interrupt or the run's deadline, `start-test clean` quits the instances the run launched,
# stops its Pi and, once it is stopped, removes the runtime's copy if the run made it; then the run's data directory and
# its WebKit data store go, unless the run or the cleanup failed: then they are kept (the Pi's log) and named.
#
#   ./scripts/start-test.sh build/Pi.app   (package-app.sh runs it after the smoke test)
set -euo pipefail
[ $# = 1 ] || {
	echo "usage: start-test.sh <Pi.app>" >&2
	exit 1
}
app="$(cd "$1" && pwd -P)"
cd "$(dirname "$0")/.."
. scripts/pi-store.sh
# Short paths: a Pi's socket paths must fit macOS's 103 bytes.
work="$(mktemp -d /tmp/p4st-XXXXXX)"
data="$work/pi"
state="$work/state"
mkdir "$state"
compiled=""
cleanup() {
	status=$?
	trap - INT TERM
	if [ -n "$compiled" ] && ! scripts/bounded 180 "$work/start-test" clean "$app" "$data" "$state"; then
		echo "start-test: the cleanup failed" >&2
		status=1
	fi
	if [ "$status" -eq 0 ]; then
		store="$(pi_store "$data" || true)"
		rm -rf ${store:+"$store"} "$work"
	else
		echo "start-test: kept $work (the Pi's log) and its WebKit data store" >&2
	fi
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
scripts/bounded 600 swiftc -O scripts/start-test.swift PiKit/Sources/Pi/Runtime.swift \
	PiKit/Sources/Pi/Quarantine.swift -o "$work/start-test"
compiled=yes
scripts/bounded 900 "$work/start-test" run "$app" "$data" "$state"
