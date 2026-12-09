#!/usr/bin/env bash
# The packaged app starts its own Pi, end to end (ERNDL-1198, part A): scripts/start-test.swift, compiled with PiKit's
# Runtime.swift, launches the app on a new data directory with no Pi and checks that it copies its runtime, starts p4
# from the copy and shows the page, that the Pi outlives the app's quit, and that the next launch uses it. Takes the
# screen briefly: a window opens and closes twice. Removes its Pi, its WebKit data store and the runtime's copy if it
# made it; a failed run keeps its data directory (the Pi's log) and says where.
#
#   ./scripts/start-test.sh build/Pi.app   (package-app.sh runs it after the smoke test)
set -euo pipefail
[ $# = 1 ] || { echo "usage: start-test.sh <Pi.app>" >&2; exit 1; }
app="$(cd "$1" && pwd -P)"
cd "$(dirname "$0")/.."
. scripts/pi-store.sh
# Short paths: a Pi's socket paths must fit macOS's 103 bytes.
work="$(mktemp -d /tmp/p4st-XXXXXX)"
data="$work/pi"
cleanup() {
	status=$?
	if [ "$status" -eq 0 ]; then
		store="$(pi_store "$data" || true)"
		rm -rf ${store:+"$store"} "$work"
	else
		echo "start-test: kept $work (the Pi's log) and its WebKit data store" >&2
	fi
	exit "$status"
}
trap cleanup EXIT
scripts/bounded 600 swiftc -O scripts/start-test.swift PiKit/Sources/PiKit/Runtime.swift -o "$work/start-test"
scripts/bounded 900 "$work/start-test" "$app" "$data"
