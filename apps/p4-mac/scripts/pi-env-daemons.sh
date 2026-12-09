#!/usr/bin/env bash
# Checks a pi-env package's daemons against scripts/pi-env-daemons.txt (ERNDL-1376): the package is the pinned version,
# and its bin/ holds exactly the listed files, each with its sha256. payload.sh checks the checkout's packages/env
# before it builds; sign-app.sh checks the payload's pi-env before the first signature.
#
#   ./scripts/pi-env-daemons.sh <pi-env package folder>
set -euo pipefail
list="$(cd "$(dirname "$0")" && pwd)/pi-env-daemons.txt"
cd "${1:?usage: pi-env-daemons.sh <pi-env package folder>}"
fail() { echo "pi-env-daemons: $*" >&2; exit 1; }

version="$(sed -n 's/^version //p' "$list")"
found="$(plutil -extract version raw -o - package.json)"
[ "$found" = "$version" ] || fail "$PWD is pi-env $found, not $version (scripts/pi-env-daemons.txt)"
sums="$(grep -E '^[0-9a-f]{64}  ' "$list")"
[ "$(find bin -type f | LC_ALL=C sort)" = "$(cut -c67- <<<"$sums" | LC_ALL=C sort)" ] &&
	shasum -a 256 -c --status <<<"$sums" ||
	fail "$PWD/bin is not pi-env $version's daemons as scripts/pi-env-daemons.txt pins them"
