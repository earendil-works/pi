#!/bin/sh
# The p4 the UI tests show, started and stopped by the scheme's Test action (Pi.xcscheme: its pre-action runs
# `ui-test-pi.sh start`, its post-action `ui-test-pi.sh stop`), so `scripts/ui-tests` and ⌘U in Xcode both run them.
#
# Why outside the tests: macOS runs XCUITest's runner in a sandbox with a read-only file system, so the tests cannot
# start node or make a data directory. They get the p4's data directory from the scheme as `P4_DATA_DIR`, the path
# below. The tests run a Debug build, which carries no runtime and starts no Pi, so this p4 comes from this checkout and
# the Node on the PATH (Node 26.3.1 or newer; a pre-action runs without a login shell, so nvm's and Homebrew's are
# looked for too).
#
# A pre-action's failure does not stop the tests: they then fail saying the p4 did not start. Its log is in the data
# directory's `logs/`.
set -eu
data=/tmp/p4-mac-ui
bin="$(cd "$(dirname "$0")/../../p4" && pwd)/src/bin.ts"

# shellcheck source=node.sh
. "$(dirname "$0")/node.sh"
p4() { "$node" --conditions=source --disable-warning=ExperimentalWarning "$bin" "$@"; }

case "${1:-}" in
	start)
		# A p4 an interrupted run left behind is stopped first: every run starts from an empty Pi. One that does not stop
		# keeps its directory, and this run fails. `p4 start` waits until the server runs; it prints an owner link, which
		# nobody needs (the app asks for its own).
		p4 stop --dir "$data" >/dev/null
		rm -rf "$data"
		p4 start --dir "$data" >/dev/null
		;;
	stop)
		# The data directory stays for reading after a failure; the next start clears it.
		p4 stop --dir "$data" >/dev/null
		;;
	*)
		echo "usage: ui-test-pi.sh start|stop" >&2
		exit 2
		;;
esac
