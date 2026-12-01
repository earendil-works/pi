#!/usr/bin/env bash
# The payload's code (ERNDL-1375): prints `<path>\t<identifier suffix>` for each file of scripts/payload-code.txt the
# payload holds, and fails unless the payload's Mach-O files are exactly those: every required one there, each listed
# one there a Mach-O file of its one architecture, and no other Mach-O file. sign-app.sh signs by this list (CI's
# allowlist, ERNDL-1089); smoke-app.sh checks each signature on it.
#
#   ./scripts/payload-code.sh <runtime folder>
set -euo pipefail
list="$(cd "$(dirname "$0")" && pwd)/payload-code.txt"
cd "${1:?usage: payload-code.sh <runtime folder>}"
fail() { echo "payload-code: $*" >&2; exit 1; }

# A newline in a path would split the lines below (and the manifest's): no payload has one.
newline="$(find . -name $'*\n*' -print -quit)"
[ -z "$newline" ] || fail "a payload path holds a newline: $newline"
# The Mach-O files by content (`file`'s MIME type), thin or universal, whatever their mode. `file -0` ends a file's own
# name with a NUL, so no name is read by its characters (a tab, or one that looks like the `<path> (for architecture
# <arch>):` lines a universal file adds, which carry no NUL and are skipped).
found="$(find . -type f -print0 | xargs -0 file -N -0 --mime-type |
	perl -ne 'print "$1\n" if m{^\./([^\0]*)\0: .*x-mach-binary}' | LC_ALL=C sort)"

listed=""
while IFS=$'\t' read -r path suffix need architecture; do
	case "$path" in '#'* | '') continue ;; esac
	listed+="$path"$'\n'
	if [ ! -e "$path" ]; then
		[ "$need" = optional ] || fail "$path is missing"
		continue
	fi
	grep -qxF -- "$path" <<<"$found" || fail "$path is not a Mach-O file"
	# Its one architecture: a file for another system would not run where it goes, and `codesign -d` shows the native
	# slice only, so smoke-app.sh's identity checks would leave the other slices of a universal file unchecked.
	archs="$(lipo -archs "$path")"
	[ "$archs" = "$architecture" ] || fail "$path is $archs, not $architecture"
	printf '%s\t%s\n' "$path" "$suffix"
done <"$list"
unlisted="$(comm -23 <(echo "$found") <(printf '%s' "$listed" | LC_ALL=C sort))"
[ -z "$unlisted" ] || fail "Mach-O files the payload must not hold (not in payload-code.txt):"$'\n'"$unlisted"
