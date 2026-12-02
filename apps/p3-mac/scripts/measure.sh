#!/bin/sh
# Measures the app's memory and its time to the page on screen, as ERNDL-1084 decided ("How it is measured"): builds
# the Release app, starts the two Pis it is measured on (a blank page from scripts/stand-in-pi.mjs, and p3 from this
# checkout with a fresh data directory), runs scripts/measure.swift and stops them again; once it succeeded, removes
# them and their data stores in the app's WebKit data. Takes the screen for a few minutes: windows open and close; the
# Mac should be otherwise idle.
#
#   scripts/measure.sh [runs]        (default 5 launches per page)
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/node.sh"
bin="$(cd "$here/../../p3" && pwd)/src/bin.ts"
p3() { "$node" --conditions=source --disable-warning=ExperimentalWarning "$bin" "$@"; }

work=$(mktemp -d /tmp/pi-measure-XXXXXX)
blank="$work/blank"
pi="$work/p3"
standin=""
# The app's WebKit data store of the Pi in directory $1: its identifier as PiDataStore.swift makes it (the first 16
# bytes of SHA-256 of `p3:` and the resolved path, as a UUID).
store() {
	digest=$(printf 'p3:%s' "$(cd "$1" && pwd -P)" | shasum -a 256 | cut -c1-32)
	echo "$HOME/Library/WebKit/com.earendil.pi.dev/WebsiteDataStore/$(echo "$digest" | sed -E 's/^(.{8})(.{4})(.{4})(.{4})(.{12})$/\1-\2-\3-\4-\5/')"
}
cleanup() {
	status=$?
	if [ -n "$standin" ]; then
		kill "$standin" 2>/dev/null || true
		wait "$standin" 2>/dev/null || true
	fi
	if [ -d "$pi" ] && ! p3 stop --dir "$pi" >/dev/null 2>&1; then
		echo "measure.sh: p3 on $pi did not stop" >&2
		status=1
	fi
	# The run's own Pis and their stores in the app's data, once the app quit (measure.swift waits for it) and the
	# Pis stopped; no other store (Astra, review round 22: each run left two). Kept after a failure, for its logs.
	if [ "$status" -eq 0 ]; then
		for directory in "$blank" "$pi"; do
			if [ -d "$directory" ]; then rm -rf "$(store "$directory")"; fi
		done
		rm -rf "$work"
	else
		echo "measure.sh: kept $work (the Pis' logs) and the Pis' stores in the app's WebKit data" >&2
	fi
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

xcodebuild -project "$here/../Pi.xcodeproj" -scheme Pi -configuration Release -derivedDataPath "$here/../build/dd" build -quiet
"$node" "$here/stand-in-pi.mjs" "$blank" >"$work/stand-in.log" 2>&1 &
standin=$!
# The providers ask for no catalogs, as p3's own tests' servers.
P3_CATALOG_URL=off p3 start --dir "$pi" >/dev/null
tries=0
until [ -S "$blank/server.sock" ]; do
	kill -0 "$standin" 2>/dev/null || { echo "measure.sh: the stand-in Pi ended; its log: $work/stand-in.log" >&2; exit 1; }
	tries=$((tries + 1))
	[ "$tries" -le 100 ] || { echo "measure.sh: the stand-in Pi did not listen within 10 s" >&2; exit 1; }
	sleep 0.1
done
swift "$here/measure.swift" "$here/../build/dd/Build/Products/Release/Pi.app" "$blank" "$pi" "${1:-5}"
