#!/bin/sh
# The p3 the UI tests show, started and stopped by the scheme's Test action (Pi.xcscheme: its pre-action runs
# `ui-test-pi.sh start`, its post-action `ui-test-pi.sh stop`), so ⌘U in Xcode and `xcodebuild test` both run them.
#
# Why outside the tests: macOS runs XCUITest's runner in a sandbox with a read-only file system, so the tests cannot
# start node or make a data directory. They get the p3's data directory from the scheme as `P3_DATA_DIR`, the path
# below. Until the app carries its own Node and p3 (ERNDL-1083), this p3 comes from this checkout and the Node on the
# PATH (Node 26.3.1 or newer; a pre-action runs without a login shell, so nvm's and Homebrew's are looked for too).
#
# A pre-action's failure does not stop the tests: they then fail saying the p3 did not start. Its log is in the data
# directory's `logs/`.
set -eu
data=/tmp/p3-mac-ui
bin="$(cd "$(dirname "$0")/../../p3" && pwd)/src/bin.ts"

node=$(command -v node || true)
if [ -z "$node" ] && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
	# shellcheck disable=SC1091
	. "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null && node=$(nvm which default 2>/dev/null || true)
fi
for candidate in /opt/homebrew/bin/node /usr/local/bin/node; do
	if [ -z "$node" ] && [ -x "$candidate" ]; then node=$candidate; fi
done
[ -n "$node" ] || { echo "ui-test-pi.sh: no node found" >&2; exit 1; }
p3() { "$node" --conditions=source --disable-warning=ExperimentalWarning "$bin" "$@"; }

case "${1:-}" in
start)
	# A p3 an interrupted run left behind is stopped first: every run starts from an empty Pi. One that does not stop
	# keeps its directory, and this run fails. `p3 start` waits until the server runs; it prints an owner link, which
	# nobody needs (the app asks for its own). Its providers ask for no catalogs, as p3's own tests' servers.
	p3 stop --dir "$data" >/dev/null
	rm -rf "$data"
	P3_CATALOG_URL=off p3 start --dir "$data" >/dev/null
	;;
stop)
	# The data directory stays for reading after a failure; the next start clears it.
	p3 stop --dir "$data" >/dev/null
	;;
*)
	echo "usage: ui-test-pi.sh start|stop" >&2
	exit 2
	;;
esac
