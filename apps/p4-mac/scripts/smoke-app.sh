#!/usr/bin/env bash
# Checks that a packaged Pi.app runs its own Pi (ERNDL-1375), in a bare environment: no Node, npm or tools of the
# builder on the PATH, a throwaway home. CI's verify job runs it on the signed app (ERNDL-1089).
#
#   0. the app's seal is valid, and the payload's code (scripts/payload-code.txt, exactly) is signed by sign-app.sh, as
#      the app is: each file valid, with its identifier, the app's Team ID, the hardened runtime when the app has it,
#      never the linker's signature alone; Node with exactly node.entitlements;
#   1. the payload is copied out of the bundle by the app's own code (Runtime.swift's `copyRuntime`, compiled here), and
#      the copy is checked against every hash of its manifest;
#   2. the copy's Node starts the copy's p4 in the background on a throwaway data directory, twice (cold and warm):
#      `p4 status` says its server and its supervisor run on the copy's Node, the owner link signs in, the page
#      answers, `p4 stop` stops it;
#   3. p4's release test (apps/p4/test/release) runs against the copy's p4, on the copy's Node.
#
#   ./scripts/smoke-app.sh build/Pi.app
set -euo pipefail
app="$(cd "${1:?usage: smoke-app.sh <Pi.app>}" && pwd)"
cd "$(dirname "$0")/.."
p4_dir="$(cd ../p4 && pwd)"
runtime="$app/Contents/Resources/runtime"
# Short paths: a Pi's socket paths must fit macOS's 103 bytes, and the release test makes data directories in $TMPDIR.
work="$(mktemp -d /tmp/p4s-XXXXXX)"
data="$work/pi"
bare=(env -i HOME="$work/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin TMPDIR="$work/tmp")
mkdir -p "$work/home" "$work/tmp"
node="" p4js=""
cleanup() {
	if [ -n "$node" ]; then "${bare[@]}" "$node" "$p4js" stop --dir "$data" >/dev/null 2>&1 || true; fi
	rm -rf "$work"
}
trap cleanup EXIT

# 0. The signatures: the app's seal over every resource; then each file of the payload's code (exactly those of
# scripts/payload-code.txt, every one there) valid, with the identifier sign-app.sh gives it, the app's Team
# ID, the hardened runtime when the app has a team, never the linker's signature alone; Node with exactly its
# entitlements.
codesign --verify --deep --strict "$app"
signature() { codesign -dv "$1" 2>&1; }
field() { sed -n "s/^$1=//p"; }
app_signature="$(signature "$app")"
bundle_id="$(echo "$app_signature" | field Identifier)"
team="$(echo "$app_signature" | field TeamIdentifier)"
./scripts/payload-code.sh "$runtime" >"$work/code"
while IFS=$'\t' read -r file suffix; do
	codesign --verify --strict "$runtime/$file" || { echo "smoke: $file has no valid signature" >&2; exit 1; }
	found="$(signature "$runtime/$file")"
	flags="$(echo "$found" | sed -n 's/^CodeDirectory .*flags=[^(]*(\([^)]*\)).*/\1/p')"
	[ "$(echo "$found" | field Identifier)" = "$bundle_id.$suffix" ] ||
		{ echo "smoke: $file is signed as $(echo "$found" | field Identifier), not $bundle_id.$suffix" >&2; exit 1; }
	[ "$(echo "$found" | field TeamIdentifier)" = "$team" ] || { echo "smoke: $file has another Team ID" >&2; exit 1; }
	case ",$flags," in *,linker-signed,*) echo "smoke: $file has only its linker's signature" >&2; exit 1 ;; esac
	if [ "$team" != "not set" ]; then
		case ",$flags," in *,runtime,*) ;; *) echo "smoke: $file lacks the hardened runtime" >&2; exit 1 ;; esac
	fi
done <"$work/code"
entitlements="$(codesign -d --entitlements - --xml "$runtime/node/bin/node" 2>/dev/null |
	plutil -convert json -o - - 2>/dev/null || echo none)"
[ "$entitlements" = "$(plutil -convert json -o - scripts/node.entitlements)" ] ||
	{ echo "smoke: Node's entitlements are not scripts/node.entitlements: $entitlements" >&2; exit 1; }
echo "smoke: the payload's $(wc -l <"$work/code" | tr -d ' ') Mach-O files are signed as the app is"

# 1. The copy, made by the app's code, then checked against every hash of the manifest.
swiftc -O scripts/copy-runtime.swift PiKit/Sources/PiKit/Runtime.swift -o "$work/copy-runtime"
copied="$("$work/copy-runtime" "$runtime" "$work/Runtime")"
copy="$(echo "$copied" | sed -n 2p)"
copy="${copy%/}"
node="$copy/node/bin/node"
p4js="$copy/p4/node_modules/@earendil-works/p4/dist/p4.js"
# MANIFEST's lines are `<sha256> <size> <path>`; shasum reads `<sha256>  <path>`.
(cd "$copy" && awk '{ path = $0; sub(/^[^ ]+ [^ ]+ /, "", path); print $1 "  " path }' MANIFEST |
	shasum -a 256 -c --quiet -)
echo "smoke: copied as the app copies in $(echo "$copied" | sed -n 3p) ms, every hash checked" \
	"($(echo "$copied" | head -1))"

# 2. The copy's p4, started twice: the first start after the copy is the cold one.
milliseconds() { perl -MTime::HiRes=time -e 'printf "%d\n", time * 1000'; }
for start in cold warm; do
	begun="$(milliseconds)"
	out="$("${bare[@]}" "$node" "$p4js" start --dir "$data")"
	took=$(($(milliseconds) - begun))
	port="$(echo "$out" | sed -n 's/.*port \([0-9][0-9]*\).*/\1/p' | head -1)"
	link="$(echo "$out" | sed -n 's|.*/_p4/sign-in/owner/#\([^[:space:]]*\).*|\1|p' | head -1)"
	[ -n "$port" ] && [ -n "$link" ] || { echo "smoke: p4 start printed no owner link: $out" >&2; exit 1; }
	status="$("${bare[@]}" "$node" "$p4js" status --dir "$data")"
	echo "$status" | grep -q '^running' || { echo "smoke: p4 status: $status" >&2; exit 1; }
	# The server and its supervisor (`p4 start` runs one) each run on the copy's Node, never the bundle's or one on a
	# PATH.
	pids=""
	for role in pid supervisor; do
		pid="$(echo "$status" | awk -v role="$role" '$1 == role { print $2 }')"
		case "$pid" in '' | *[!0-9]*) echo "smoke: p4 status names no $role: $status" >&2; exit 1 ;; esac
		case " $pids " in *" $pid "*) echo "smoke: the server and its supervisor are one process: $status" >&2; exit 1 ;; esac
		pids="$pids $pid"
		runs="$(realpath "$(ps -o comm= -p "$pid")")"
		[ "$runs" = "$(realpath "$node")" ] || { echo "smoke: the $role ($pid) runs $runs" >&2; exit 1; }
	done
	# The owner link signs in, as the app's web view does: its page posts the link's token and keeps the sign-in token
	# it answers. The page answers; the sign-in is a live one: signing it out (the one HTTP route a sign-in token
	# opens) answers 204, where an unknown token gets 401.
	signin="$(curl -fsS -H 'content-type: application/json' -d "{\"token\":\"$link\"}" \
		"http://127.0.0.1:$port/_p4/sign-in/owner/" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
	[ -n "$signin" ] || { echo "smoke: the owner link gave no sign-in" >&2; exit 1; }
	curl -fsS -o /dev/null "http://127.0.0.1:$port/"
	ended="$(curl -sS -o /dev/null -w '%{http_code}' -X POST -H "authorization: Bearer $signin" \
		"http://127.0.0.1:$port/_p4/sign-out")"
	[ "$ended" = 204 ] || { echo "smoke: the owner link's sign-in was not live (sign-out: $ended)" >&2; exit 1; }
	[ "$("${bare[@]}" "$node" "$p4js" stop --dir "$data")" = stopped ]
	echo "smoke: p4 started ($start) in $took ms on port $port, on the copy's Node; the page answered; stopped"
done

# 3. The release test, from the checkout (it reads the checkout's test support and tsc), against the copy, on its
# Node, with test:release's flags. Not through `node --run test:release -- …`: an option after its file names is no
# option to the test runner. Two cases are skipped:
# - "forks a session's worker" finds the server's children through /proc (`childrenOf`, apps/p4/test/support.ts),
#   which macOS lacks, until the test support finds them on macOS too (written up for Mario on ERNDL-1376). Step 2
#   checks the server's own Node instead.
# - "under a nested install too" installs the release's tarballs again with npm: a test of npm's layouts, not of this
#   install, and the tarballs stay with the build (payload.sh).
(cd "$p4_dir" && env -i HOME="$work/home" PATH="$(dirname "$node"):/usr/bin:/bin:/usr/sbin:/sbin" TMPDIR="$work/tmp" \
	P4_RELEASE="$copy/p4" "$node" --conditions=source --disable-warning=ExperimentalWarning --test \
	--test-concurrency=1 --test-timeout=900000 --test-force-exit \
	--test-skip-pattern="forks a session's worker" --test-skip-pattern="under a nested install too" \
	"test/release/release.test.ts")
echo "smoke: the release test passed against the copy"
