#!/bin/bash
# Checks that a packaged Pi Roam.app runs its own Pi (ERNDL-1375): every p4 process runs in a bare environment (`env
# -i`: no Node, npm or tools of the builder on the PATH, a throwaway home); the checks of steps 0 and 1 run in the
# builder's. CI's verify job runs it on the signed (and stapled) app with the team it expects (ERNDL-1089), from
# DEVELOPMENT_TEAM (scripts/release-env.sh: the environment, else apps/p4-mac/.env). It needs `swiftc`, perl and the
# checkout of the app's own commit, installed and built (`npm ci --ignore-scripts`, `npm run hydrate:model-data`, `npm
# run build`): the probe, p4's socket client and the release test come from the checkout, so a checkout of another
# commit (by build.json) is refused, and for a release (a team) also one with changes, or an app built with them; the
# release test reaches pi-ai's built `dist/utils/` through Durable, which has no source export (the release build of
# p4's build, `pieces:p4:local`, leaves it behind locally, a fresh checkout lacks it).
#
#   0. the app's seal is valid and its bundle id is Config/App.xcconfig's; each file of the payload's code
#      (scripts/pins/payload-code.txt's, each there and of its one architecture) is valid, with sign-app.sh's identifier
#      and the app's Team ID, never the linker's signature alone; when the app has a team, it and every such file have
#      the hardened runtime; given a team (a release), that is the app's team and every signature is its Developer ID
#      Application certificate's with a secure timestamp (notarization's requirements, ERNDL-1326); the entitlements are
#      exactly App/Pi.entitlements for the app, node.entitlements for Node and none for the rest, so no get-task-allow
#      anywhere; Sparkle's code (ERNDL-1383) is signed as the payload's is, every architecture, with no entitlements;
#   1. the payload is copied out of the bundle by the app's own code (Runtime.swift's `copyRuntime`, compiled here), and
#      the copy is checked against every hash of its manifest;
#   2. the copy's Node starts the copy's p4 in the background on a throwaway data directory, twice (cold and warm):
#      `pi-roam status` says its server and its supervisor run on the copy's Node, the owner link p4 prints signs in,
#      the page answers, `pi-roam stop` stops it;
#   3. a session's worker of that p4 (p4's test probe, a plugin of the Pi's user root) runs the release's worker bundle
#      on the copy's Node, fits an image and runs a code-mode script;
#   4. p4's release test (apps/p4/test/release) runs against the copy's p4, on the copy's Node.
#
#   ./scripts/smoke-app.sh "build/Pi Roam.app"   DEVELOPMENT_TEAM: the Team ID a release must be signed by
#                                               (CI: 6R72WLY85S)
#
# Exit 0 when every check passed; otherwise non-zero, most failures with "smoke: …" on stderr (a tool's own status
# where it fails by itself), and 124 when a step ran past its scripts/bounded deadline.
set -euo pipefail
unset CDPATH
[ $# = 1 ] || {
	echo "usage: smoke-app.sh <Pi Roam.app> (the team: DEVELOPMENT_TEAM, scripts/release-env.sh)" >&2
	exit 1
}
app="$(cd "$1" && pwd -P)"
cd "$(dirname "$0")/.."
source scripts/release-env.sh
load_release_env || exit 1
expected_team="${DEVELOPMENT_TEAM:-}"
scripts="$PWD/scripts"
p4_dir="$(cd ../p4 && pwd)"
runtime="$app/Contents/Resources/runtime"
# The checkout is the app's own: a release (a team) was built from this commit with no changes and is tested from a
# checkout with none; a local build may carry changes (`-dirty`) of its commit.
built="$(plutil -extract commit raw -o - "$runtime/build.json")"
head="$(git rev-parse --verify HEAD)"
# Its own command, so a failed `git status` fails the test instead of reading as a clean checkout.
changes="$(git status --porcelain --untracked-files=normal)"
if [ -n "$expected_team" ]; then
	[ "$built" = "$head" ] && [ -z "$changes" ] ||
		{
			echo "smoke: a release is tested from a clean checkout of its commit: built $built, checkout $head" >&2
			exit 1
		}
else
	[ "${built%-dirty}" = "$head" ] ||
		{
			echo "smoke: the app was built from $built, this checkout is $head" >&2
			exit 1
		}
fi
# Short paths: a Pi's socket paths must fit macOS's 103 bytes, and the release test makes data directories in $TMPDIR.
work="$(mktemp -d /tmp/p4s-XXXXXX)"
bare=(env -i HOME="$work/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin TMPDIR="$work/tmp")
mkdir -p "$work/home" "$work/tmp"
fail() {
	echo "smoke: $*" >&2
	exit 1
}
# What runs p4, its processes or the network has a hard deadline: a hang fails the test (scripts/bounded; curl's own
# --max-time). The local checks of steps 0 and 1 (codesign, shasum) have none.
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
# p4 asked on 127.0.0.1 only: no proxy and no curlrc of the builder's sees a token, and no answer is waited for long.
local_curl() { "${bare[@]}" curl -q --noproxy '*' --max-time 30 -sS "$@"; }

# 0. The signatures: the app's seal over every resource, its bundle id and, given one, its team; then each file of the
# payload's code (those of scripts/pins/payload-code.txt, every one there) valid, with the identifier sign-app.sh
# gives it, the app's Team ID, the hardened runtime when the app has a team, never the linker's signature alone; with a
# team, the Developer ID certificate and a secure timestamp on each; every entitlement as listed. Sparkle's code is
# checked the same way, every architecture, before the payload's (scripts/sparkle-signatures.sh: its own identifiers,
# and no entitlements).
codesign --verify --deep --strict "$app"
signature() { codesign -dv "$1" 2>&1; }
field() { sed -n "s/^$1=//p"; }
flags_of() { sed -n 's/^CodeDirectory .*flags=[^(]*(\([^)]*\)).*/\1/p'; }
app_signature="$(signature "$app")"
bundle_id="$(echo "$app_signature" | field Identifier)"
team="$(echo "$app_signature" | field TeamIdentifier)"
[ "$bundle_id" = "$(sed -n 's/^PRODUCT_BUNDLE_IDENTIFIER = //p' Config/App.xcconfig)" ] ||
	fail "the app is signed as $bundle_id, not as Config/App.xcconfig's bundle id"
# A release's signature, as notarization takes it: a Developer ID Application certificate of the team (a development
# certificate of the same team would pass every other check here) and a secure timestamp (`Timestamp=`; a signature
# without one shows `Signed Time=`: Apple's "Resolving common notarization issues").
# Read whole first: `grep -q` would stop reading at its match, and codesign, cut off, would fail the pipe.
release_signature() {
	local details
	details="$(codesign -dvv "$1" 2>&1)"
	grep -qx "Authority=Developer ID Application: .* ($expected_team)" <<<"$details" ||
		fail "$1 is not signed with the Developer ID Application certificate of $expected_team"
	grep -q '^Timestamp=' <<<"$details" || fail "$1 has no secure timestamp"
}
# The entitlements $1 is signed with are exactly those of the file $2, or none without $2. Both sides go through
# plutil's XML, which orders a dictionary's keys and keeps every value type; a signature whose entitlements cannot be
# read or converted fails, never counts as none.
entitled() {
	local signed found expected=""
	signed="$(codesign -d --entitlements - --xml "$1" 2>/dev/null)" || fail "$1's entitlements cannot be read"
	found=""
	if [ -n "$signed" ]; then
		found="$(plutil -convert xml1 -o - - <<<"$signed")" || fail "$1's entitlements are no property list"
	fi
	if [ $# = 2 ]; then expected="$(plutil -convert xml1 -o - "$2")"; fi
	[ "$found" = "$expected" ] || fail "$1's entitlements are not ${2:-none}: ${found:-none}"
}
if [ -n "$expected_team" ]; then
	[ "$team" = "$expected_team" ] || fail "the app is signed by team $team, not $expected_team"
	case ",$(echo "$app_signature" | flags_of)," in *,runtime,*) ;; *) fail "the app lacks the hardened runtime" ;; esac
	release_signature "$app"
fi
entitled "$app" App/Pi.entitlements
sparkle_signed="$(./scripts/sparkle-signatures.sh "$app")"
echo "smoke: $sparkle_signed"
# The payload's code as scripts/pins/payload-code.txt lists it, each file there and a Mach-O file of its one
# architecture. No scan for other Mach-O files (scripts/payload-code.sh's, a minute and more): sign-app.sh refused any
# before its first signature, and the app's seal, checked above, covers every file since.
grep -v -e '^#' -e '^$' scripts/pins/payload-code.txt >"$work/listed"
while IFS=$'\t' read -r file suffix architecture; do
	[ -f "$runtime/$file" ] || fail "$file is missing"
	[ "$(lipo -archs "$runtime/$file" 2>/dev/null)" = "$architecture" ] ||
		fail "$file is no Mach-O file of $architecture alone"
	printf '%s\t%s\n' "$file" "$suffix"
done <"$work/listed" >"$work/code"
while IFS=$'\t' read -r file suffix; do
	codesign --verify --strict "$runtime/$file" || fail "$file has no valid signature"
	found="$(signature "$runtime/$file")"
	flags="$(echo "$found" | flags_of)"
	[ "$(echo "$found" | field Identifier)" = "$bundle_id.$suffix" ] ||
		fail "$file is signed as $(echo "$found" | field Identifier), not $bundle_id.$suffix"
	[ "$(echo "$found" | field TeamIdentifier)" = "$team" ] || fail "$file has another Team ID"
	case ",$flags," in *,linker-signed,*) fail "$file has only its linker's signature" ;; esac
	if [ "$team" != "not set" ]; then
		case ",$flags," in *,runtime,*) ;; *) fail "$file lacks the hardened runtime" ;; esac
	fi
	if [ -n "$expected_team" ]; then release_signature "$runtime/$file"; fi
	if [ "$file" = node/bin/node ]; then
		entitled "$runtime/$file" scripts/pins/node.entitlements
	else
		entitled "$runtime/$file"
	fi
done <"$work/code"
echo "smoke: the payload's $(wc -l <"$work/code" | tr -d ' ') Mach-O files are signed as the app is"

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
pi_roam_js="$copy/pi-roam/node_modules/@earendil-works/p4/dist/pi-roam.js"
echo "smoke: copied as the app copies in $(echo "$copied" | sed -n 3p) ms, every hash checked" \
	"($(echo "$copied" | head -1))"

# 2. The copy's p4, started twice: the first start after the copy is the cold one.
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
# The status of `/_p4/signed-in` (the app still asks under the old prefix, which Pi Roam serves too until step 3 of the
# rename) on the port $port with the sign-in token $1.
signed_in() {
	local_curl -o /dev/null -w '%{http_code}' -H "authorization: Bearer $1" "http://127.0.0.1:$port/_p4/signed-in"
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
	# The owner link as p4 printed it (the app asks the command channel for one like it): on this Pi's own origin, its
	# token in the fragment.
	link="$(echo "$out" | sed -n 's|.* Open \(http://[^[:space:]]*\)$|\1|p' | head -1)"
	page="${link%%#*}"
	token="${link#*#}"
	[ "$page" = "http://127.0.0.1:$port/_p4/sign-in/owner/" ] && [ -n "$token" ] && [ "$token" != "$link" ] ||
		fail "pi-roam start printed no owner link on 127.0.0.1:$port"
	# It signs in as the app's web view does, in effect: the token is posted to the link's address and the answer holds
	# the sign-in token (the app posts it from a script in `/_p4/signed-in`; here the link's page is fetched first to
	# check that it answers). The sign-in is live (`/_p4/signed-in` answers 200 with it, 401 with a token nobody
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
	echo "smoke: p4 started ($start) in $took ms on port $port, on the copy's Node; signed in with its owner link; stopped"
done

# 3. A session's worker, through p4's test probe (apps/p4/test/plugins/probe) in a second Pi's user root, asked over
# the Pi's socket as `pi-roam` asks it: `probe.start` makes a session and holds its worker, which must run the release's
# worker bundle on the copy's Node; `probe.image` and `probe.script` have that worker fit an image (pi-images' wasm,
# found from the bundle) and run a code-mode script (quickjs-wasi's wasm, in a thread of the shipped
# `codemode-worker.js`), under the hardened runtime and Node's entitlements of a release. The release test's own case
# for this is skipped below.
probed="$work/pw"
mkdir -m 700 "$probed"
ditto "$p4_dir/test/plugins/probe" "$probed/plugins/probe"
started+=("$probed")
pi_roam start --dir "$probed" >/dev/null
on_the_copy "$probed"
# Asks the command $1 over the Pi's socket with p4's own client (`askServer`, the checkout's) and prints its answer's
# value; with $2, fails unless the value equals that JSON.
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
	(cd "$p4_dir" && bounded 180 "${bare[@]}" "$node" --conditions=source --disable-warning=ExperimentalWarning \
		--input-type=module -e "$ask_script" "$probed" "$@")
}
worker="$(ask probe.start | sed -n 's/.*"pid":\([0-9][0-9]*\).*/\1/p')"
[ -n "$worker" ] || fail "probe.start named no worker"
[ "$(realpath "$(ps -o comm= -p "$worker")")" = "$(realpath "$node")" ] || fail "the worker ($worker) runs another Node"
worker_args="$(ps -o args= -p "$worker")" || fail "the worker ($worker) is gone"
grep -qF -- "$copy/pi-roam/node_modules/@earendil-works/p4/dist/worker.js" <<<"$worker_args" ||
	fail "the worker ($worker) runs no worker bundle of the copy: $worker_args"
ask probe.image '{"width":1,"height":1,"collected":true}' >/dev/null
ask probe.script '{"ok":true,"text":"2,4,6"}' >/dev/null
[ "$(pi_roam stop --dir "$probed")" = stopped ] || fail "pi-roam stop did not stop the probed Pi"
echo "smoke: a session's worker ran the copy's worker bundle on its Node, fitted an image and ran a script"

# 4. The release test, from the checkout (it reads the checkout's test support and tsc), against the copy, on its
# Node, with test:release's flags. Not through `node --run test:release -- …`: an option after its file names is no
# option to the test runner. Three cases are skipped:
# - "forks a session's worker" finds the server's children through /proc (`childrenOf`, apps/p4/test/support.ts),
#   which macOS lacks, until the test support finds them on macOS too (written up for Mario on ERNDL-1376). Step 3
#   checks what it checks.
# - "under a nested install too" installs the release again from its tarballs with npm: a test of npm's layouts, not
#   of this install. Neither is here: the tarballs are removed after the build (install-pieces.ts), and the bare PATH
#   has no npm.
# - "`pi-roam plugin new --p4`" makes a plugin against a local release's tarballs and installs it with npm: none here
#   either (`--p4` reads `install/package.json` of a `release:p4:local` folder).
(cd "$p4_dir" && bounded 1800 env -i HOME="$work/home" PATH="$(dirname "$node"):/usr/bin:/bin:/usr/sbin:/sbin" \
	TMPDIR="$work/tmp" P4_RELEASE="$copy/pi-roam" "$node" --conditions=source --disable-warning=ExperimentalWarning --test \
	--test-concurrency=1 --test-timeout=900000 --test-force-exit \
	--test-skip-pattern="forks a session's worker" --test-skip-pattern="under a nested install too" \
	--test-skip-pattern="own \`pi-roam plugin new --p4\`" \
	"test/release/release.test.ts")
echo "smoke: the release test passed against the copy"
