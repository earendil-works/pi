#!/bin/bash
# The payload's code (ERNDL-1375): prints `<path>\t<identifier suffix>` for each file of scripts/pins/payload-code.txt,
# and fails unless the payload's Mach-O files are exactly those: each listed one there, a Mach-O file of its one
# architecture, and no other Mach-O file. A payload path with a newline or a backslash is refused too: the manifest's
# lines cannot hold it. sign-app.sh signs by this list (CI's allowlist, ERNDL-1089); smoke-app.sh checks each signature
# on it.
#
#   ./scripts/payload-code.sh <runtime folder>
set -euo pipefail
unset CDPATH
scripts="$(cd "$(dirname "$0")" && pwd)"
list="$scripts/pins/payload-code.txt"
cd "${1:?usage: payload-code.sh <runtime folder>}"
fail() {
	echo "payload-code: $*" >&2
	exit 1
}

# A newline in a path would split the lines below (and the manifest's), a backslash would be escaped by shasum: no
# payload has either. Checked here, before sign-app.sh signs anything.
odd="$(find . \( -name $'*\n*' -o -name '*\\*' \) -print -quit)"
[ -z "$odd" ] || fail "a payload path holds a newline or a backslash: $odd"
# The Mach-O files by content (scripts/mach-o-files.sh).
found="$("$scripts/mach-o-files.sh" .)"

listed=""
while IFS=$'\t' read -r path suffix architecture; do
	case "$path" in '#'* | '') continue ;; esac
	listed+="$path"$'\n'
	[ -e "$path" ] || fail "$path is missing"
	grep -qxF -- "$path" <<<"$found" || fail "$path is not a Mach-O file"
	# Its one architecture: a file for another system would not run where it goes, and `codesign -d` shows the native
	# slice only, so smoke-app.sh's identity checks would leave the other slices of a universal file unchecked.
	archs="$(lipo -archs "$path")"
	[ "$archs" = "$architecture" ] || fail "$path is $archs, not $architecture"
	printf '%s\t%s\n' "$path" "$suffix"
done <"$list"
unlisted="$(comm -23 <(echo "$found") <(printf '%s' "$listed" | LC_ALL=C sort))"
[ -z "$unlisted" ] || fail "Mach-O files the payload must not hold (not in payload-code.txt):"$'\n'"$unlisted"
