#!/usr/bin/env bash
# Checks that a packaged Pi.app runs its own Pi (ERNDL-1375), in a bare environment: no Node, npm or tools of the
# builder on the PATH, a throwaway home.
#
#   0. every Mach-O file of the payload is signed, Node with its entitlements;
#   1. the payload is copied out of the bundle as the app copies it (an APFS clone) and checked against its manifest:
#      every file listed, none more;
#   2. the copy's Node starts the copy's p3 in the background on a throwaway data directory; `p3 status` says it runs,
#      the page answers on loopback, `p3 stop` stops it;
#   3. p3's release test (apps/p3/test/release) runs against the copy's p3, on the copy's Node.
#
#   ./scripts/smoke-app.sh build/Pi.app
set -euo pipefail
cd "$(dirname "$0")/.."
app="$(cd "${1:?usage: smoke-app.sh <Pi.app>}" && pwd)"
p3_dir="$(cd ../p3 && pwd)"
# Short paths: a Pi's socket paths must fit macOS's 103 bytes, and the release test makes data directories in $TMPDIR.
work="$(mktemp -d /tmp/p3s-XXXXXX)"
copy="$work/runtime"
node="$copy/node/bin/node"
p3js="$copy/p3/node_modules/@earendil-works/p3/dist/p3.js"
data="$work/pi"
bare=(env -i HOME="$work/home" PATH=/usr/bin:/bin:/usr/sbin:/sbin TMPDIR="$work/tmp" P3_CATALOG_URL=off)
mkdir -p "$work/home" "$work/tmp"
cleanup() {
	"${bare[@]}" "$node" "$p3js" stop --dir "$data" >/dev/null 2>&1 || true
	rm -rf "$work"
}
trap cleanup EXIT

# Every Mach-O file of the payload carries its own signature, Node with the JIT entitlements V8 needs under the
# hardened runtime: the app's signature seals them as resources, which `codesign --verify --deep` accepts unsigned.
runtime="$app/Contents/Resources/runtime"
find "$runtime" -type f -print0 | while IFS= read -r -d '' file; do
	file -b "$file" | grep -q '^Mach-O' || continue
	codesign --verify --strict "$file" 2>/dev/null || { echo "smoke: $file is not signed" >&2; exit 1; }
done
codesign -d --entitlements - --xml "$runtime/node/bin/node" 2>/dev/null | grep -q com.apple.security.cs.allow-jit ||
	{ echo "smoke: Node lacks its entitlements (scripts/node.entitlements)" >&2; exit 1; }

started=$(date +%s)
cp -c -R "$app/Contents/Resources/runtime" "$copy"
# MANIFEST's lines are `<sha256> <size> <path>`; shasum reads `<sha256>  <path>`.
(cd "$copy" && awk '{ path = $0; sub(/^[^ ]+ [^ ]+ /, "", path); print $1 "  " path }' MANIFEST |
	shasum -a 256 -c --quiet -)
listed=$(wc -l <"$copy/MANIFEST" | tr -d ' ')
present=$(cd "$copy" && find . -type f ! -name MANIFEST | wc -l | tr -d ' ')
[ "$listed" = "$present" ] || { echo "smoke: the manifest lists $listed files, the payload has $present" >&2; exit 1; }
echo "smoke: payload copied and checked ($present files, $(($(date +%s) - started)) s)"

out=$("${bare[@]}" "$node" "$p3js" start --dir "$data")
port=$(echo "$out" | sed -n 's/.*port \([0-9][0-9]*\).*/\1/p' | head -1)
token=$(echo "$out" | sed -n 's|.*/_p3/owner#\([^[:space:]]*\).*|\1|p' | head -1)
[ -n "$port" ] && [ -n "$token" ] || { echo "smoke: p3 start printed no owner link: $out" >&2; exit 1; }
"${bare[@]}" "$node" "$p3js" status --dir "$data" | grep -q running
# Signed in with the owner link, as the app's web view is, the page answers.
cookie=$(curl -fsS -D - -o /dev/null -H 'content-type: application/json' -d "{\"token\":\"$token\"}" \
	"http://127.0.0.1:$port/_p3/owner" | sed -n 's/^[Ss]et-[Cc]ookie: \([^;]*\).*/\1/p' | head -1)
[ -n "$cookie" ] || { echo "smoke: the owner link gave no sign-in" >&2; exit 1; }
curl -fsS -o /dev/null -H "cookie: $cookie" "http://127.0.0.1:$port/"
[ "$("${bare[@]}" "$node" "$p3js" stop --dir "$data")" = stopped ]
echo "smoke: the bundle's p3 started on port $port, answered and stopped"

# The release test, from the checkout (it reads the checkout's test support and tsc), against the copy, on its Node.
# Its case "forks a session's worker" finds the server's children through /proc (`childrenOf`, test/support.ts), which
# macOS lacks: skipped here until the test support finds children on macOS too (listed for Mario on ERNDL-1375).
(cd "$p3_dir" && env -i HOME="$work/home" PATH="$(dirname "$node"):/usr/bin:/bin:/usr/sbin:/sbin" TMPDIR="$work/tmp" \
	P3_RELEASE="$copy/p3" "$node" --conditions=source --disable-warning=ExperimentalWarning --test \
	--test-concurrency=1 --test-timeout=900000 --test-force-exit \
	--test-skip-pattern="forks a session's worker" "test/release/release.test.ts")
echo "smoke: the release test passed against the bundle"
