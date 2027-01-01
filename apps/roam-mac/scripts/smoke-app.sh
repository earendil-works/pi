#!/bin/bash
# Checks that a packaged app runs its own Pi (ERNDL-1375). Every Pi Roam process runs in a bare environment
# (`env -i`: no Node, npm or tools of the builder on the PATH, a throwaway home). It needs `swiftc`, perl and a checkout
# of the app's own commit, installed (`npm ci --ignore-scripts`; no build): the app's copy code (Runtime.swift), Pi
# Roam's test probe and its socket client run from source, so a checkout of another commit (by build.json) is refused.
#
#   1. the payload is copied out of the bundle by the app's own code (Runtime.swift's `copyRuntime`, compiled here), and
#      the copy is checked against every hash of its manifest; its npm runs on its Node;
#   2. the copy's Node starts the copy's Pi Roam in the background on a throwaway data directory, twice (cold and
#      warm): `pi-roam status` says its server and its supervisor run on the copy's Node, the owner link it prints
#      signs in, the page answers, `pi-roam stop` stops it;
#   3. a session's worker of that Pi (Pi Roam's test probe, a plugin of the Pi's user root) runs the release's worker
#      bundle on the copy's Node, fits an image and runs a code-mode script.
#
#   ./scripts/smoke-app.sh "build/Pi Roam Dev.app"
#
# Exit 0 when every check passed; otherwise non-zero, most failures with "smoke: …" on stderr (a tool's own status
# where it fails by itself), and 124 when a step ran past its scripts/bounded deadline.
set -euo pipefail
unset CDPATH
[ $# = 1 ] || {
	echo "usage: smoke-app.sh <app>" >&2
	exit 1
}
app="$(cd "$1" && pwd -P)"
cd "$(dirname "$0")/.."
scripts="$PWD/scripts"
roam_dir="$(cd ../roam && pwd)"
runtime="$app/Contents/Resources/runtime"
# A local build may carry changes (`-dirty`) of its commit.
built="$(plutil -extract commit raw -o - "$runtime/build.json")"
head="$(git rev-parse --verify HEAD)"
[ "${built%-dirty}" = "$head" ] || {
	echo "smoke: the app was built from $built, this checkout is $head" >&2
	exit 1
}
# Short paths: a Pi's socket paths must fit macOS's 103 bytes.
work="$(mktemp -d /tmp/pi-roam-smoke-XXXXXX)"
bare=(env -i HOME="$work/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin TMPDIR="$work/tmp")
mkdir -p "$work/home" "$work/tmp"
fail() {
	echo "smoke: $*" >&2
	exit 1
}
# What runs Pi Roam, its processes or the network has a hard deadline: a hang fails the test (scripts/bounded; curl's
# own --max-time). The copy's checks (shasum) have none.
bounded() { "$scripts/bounded" "$@"; }
# The copy's pi-roam command, in the bare environment, bounded.
pi_roam() { bounded 120 "${bare[@]}" "$node" "$pi_roam_js" "$@"; }
# The Pis this run started, stopped on every way out (`killed`: stopped by force, and gone). A Pi that does not stop
# keeps the work folder (its sockets and logs), so it can still be stopped and read.
node="" pi_roam_js="" started=()
cleanup() {
	local kept=""
	for dir in ${started[@]+"${started[@]}"}; do
		case "$(pi_roam stop --dir "$dir" 2>&1)" in
			stopped | killed | "not running") ;;
			*) kept=yes && echo "smoke: the Pi on $dir did not stop; $work is kept" >&2 ;;
		esac
	done
	[ -n "$kept" ] || rm -rf "$work"
}
trap cleanup EXIT
# Pi Roam asked on 127.0.0.1 only: no proxy and no curlrc of the builder's sees a token, and no answer is waited for
# long.
local_curl() { "${bare[@]}" curl -q --noproxy '*' --max-time 30 -sS "$@"; }

# 1. The copy, made by the app's code, then checked against every hash of the manifest.
bounded 600 swiftc -O scripts/copy-runtime.swift PiKit/Sources/Pi/Runtime.swift PiKit/Sources/Pi/Quarantine.swift \
	-o "$work/copy-runtime"
copied="$(bounded 300 "$work/copy-runtime" "$runtime" "$work/Runtime")"
copy="$(echo "$copied" | sed -n 2p)"
copy="${copy%/}"
# MANIFEST's lines are `<sha256> <size> <path>`; shasum reads `<sha256>  <path>`.
(cd "$copy" && awk '{ path = $0; sub(/^[^ ]+ [^ ]+ /, "", path); print $1 "  " path }' MANIFEST |
	shasum -a 256 -c --quiet -)
# Only a copy that passed every check runs, the cleanup's `pi-roam stop` included.
node="$copy/node/bin/node"
pi_roam_js="$copy/pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js"
echo "smoke: copied as the app copies in $(echo "$copied" | sed -n 3p) ms, every hash checked" \
	"($(echo "$copied" | head -1))"
# Its npm runs on its Node: plugin installs need both, and no other npm is on the bare PATH.
bounded 60 "${bare[@]}" "$node" "$copy/node/lib/node_modules/npm/bin/npm-cli.js" --version >/dev/null ||
	fail "the copy's npm does not run"

# 2. The copy's Pi Roam, started twice: the first start after the copy is the cold one.
milliseconds() { perl -MTime::HiRes=time -e 'printf "%d\n", time * 1000'; }
# The server and its supervisor (`pi-roam start` runs one) of the Pi on $1 each run on the copy's Node, never the
# bundle's or one on a PATH.
on_the_copy() {
	local status pid pids="" runs
	status="$(pi_roam status --dir "$1")"
	grep -q '^running' <<<"$status" || fail "pi-roam status: $status"
	for role in pid supervisor; do
		pid="$(echo "$status" | awk -v role="$role" '$1 == role { print $2 }')"
		case "$pid" in '' | *[!0-9]*) fail "pi-roam status names no $role: $status" ;; esac
		case " $pids " in *" $pid "*) fail "the server and its supervisor are one process: $status" ;; esac
		pids="$pids $pid"
		runs="$(realpath "$(ps -o comm= -p "$pid")")"
		[ "$runs" = "$(realpath "$node")" ] || fail "the $role ($pid) runs $runs"
	done
}
# The status of `/_pi-roam/signed-in`, where the app asks, on the port $port with the sign-in token $1.
signed_in() {
	local_curl -o /dev/null -w '%{http_code}' -H "authorization: Bearer $1" "http://127.0.0.1:$port/_pi-roam/signed-in"
}
data="$work/pi"
started+=("$data")
for start in cold warm; do
	begun="$(milliseconds)"
	out="$(pi_roam start --dir "$data")"
	took=$(($(milliseconds) - begun))
	port="$(echo "$out" | sed -n 's/.*port \([0-9][0-9]*\)\..*/\1/p' | head -1)"
	[ -n "$port" ] || fail "pi-roam start printed no port"
	on_the_copy "$data"
	# The owner link as Pi Roam printed it (the app asks the command channel for one like it): on this Pi's own origin,
	# its token in the fragment.
	link="$(echo "$out" | sed -n 's|.* Open \(http://[^[:space:]]*\)$|\1|p' | head -1)"
	page="${link%%#*}"
	token="${link#*#}"
	[ "$page" = "http://127.0.0.1:$port/_pi-roam/sign-in/owner/" ] && [ -n "$token" ] && [ "$token" != "$link" ] ||
		fail "pi-roam start printed no owner link on 127.0.0.1:$port"
	# It signs in as the app's web view does, in effect: the token is posted to the link's address and the answer holds
	# the sign-in token (the app posts it from a script in `/_pi-roam/signed-in`; here the link's page is fetched first
	# to check that it answers). The sign-in is live (`/_pi-roam/signed-in` answers 200 with it, 401 with a token nobody
	# issued), the page answers, and a sign-out ends it.
	local_curl -f -o /dev/null "$page"
	signin="$(local_curl -f -H 'content-type: application/json' -d "{\"token\":\"$token\"}" "$page" |
		sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
	[ -n "$signin" ] || fail "the owner link gave no sign-in"
	[ "$(signed_in "$signin")" = 200 ] || fail "the owner link's sign-in is not signed in"
	[ "$(signed_in "x$signin")" = 401 ] || fail "a token nobody issued is signed in"
	local_curl -f -o /dev/null "http://127.0.0.1:$port/"
	[ "$(local_curl -o /dev/null -w '%{http_code}' -X POST -H "authorization: Bearer $signin" \
		"http://127.0.0.1:$port/_pi-roam/sign-out")" = 204 ] || fail "the sign-out failed"
	[ "$(signed_in "$signin")" = 401 ] || fail "the sign-in outlived its sign-out"
	[ "$(pi_roam stop --dir "$data")" = stopped ] || fail "pi-roam stop did not stop it"
	echo "smoke: Pi Roam started ($start) in $took ms on port $port, on the copy's Node; signed in with its owner link; stopped"
done

# 3. A session's worker, through Pi Roam's test probe (apps/roam/test/plugins/probe) in a second Pi's user root, asked over
# the Pi's socket as `pi-roam` asks it: `probe.start` makes a session and holds its worker, which must run the release's
# worker bundle on the copy's Node; `probe.image` and `probe.script` have that worker fit an image (pi-images' wasm,
# found from the bundle) and run a code-mode script (quickjs-wasi's wasm, in a thread of the shipped
# `codemode-worker.js`), under the hardened runtime and Node's entitlements of a release.
probed="$work/pw"
mkdir -m 700 "$probed"
ditto "$roam_dir/test/plugins/probe" "$probed/plugins/probe"
started+=("$probed")
pi_roam start --dir "$probed" >/dev/null
on_the_copy "$probed"
# Asks the command $1 over the Pi's socket with Pi Roam's own client (`askServer`, the checkout's) and prints its
# answer's value; with $2, fails unless the value equals that JSON.
ask_script=$(
	cat <<'JS'
import { isDeepStrictEqual } from "node:util";
import { askServer } from "./src/local-socket.ts";
const [, dir, name, expected] = process.argv;
const reply = await askServer(dir, { kind: "command", name }, 120_000);
const value = reply.kind === "answered" && reply.answer.kind === "answer" ? reply.answer.value : undefined;
if (value === undefined || (expected !== undefined && !isDeepStrictEqual(value, JSON.parse(expected)))) {
	console.error(`smoke: ${name} answered ${JSON.stringify(reply)}`);
	process.exit(1);
}
console.log(JSON.stringify(value));
JS
)
ask() {
	(cd "$roam_dir" && bounded 180 "${bare[@]}" "$node" --conditions=source --disable-warning=ExperimentalWarning \
		--input-type=module -e "$ask_script" "$probed" "$@")
}
worker="$(ask probe.start | sed -n 's/.*"pid":\([0-9][0-9]*\).*/\1/p')"
[ -n "$worker" ] || fail "probe.start named no worker"
[ "$(realpath "$(ps -o comm= -p "$worker")")" = "$(realpath "$node")" ] || fail "the worker ($worker) runs another Node"
worker_args="$(ps -o args= -p "$worker")" || fail "the worker ($worker) is gone"
grep -qF -- "$copy/pi-roam/node_modules/@earendil-works/pi-roam/dist/worker.js" <<<"$worker_args" ||
	fail "the worker ($worker) runs no worker bundle of the copy: $worker_args"
ask probe.image '{"width":1,"height":1,"collected":true}' >/dev/null
ask probe.script '{"ok":true,"text":"2,4,6"}' >/dev/null
[ "$(pi_roam stop --dir "$probed")" = stopped ] || fail "pi-roam stop did not stop the probed Pi"
echo "smoke: a session's worker ran the copy's worker bundle on its Node, fitted an image and ran a script"
