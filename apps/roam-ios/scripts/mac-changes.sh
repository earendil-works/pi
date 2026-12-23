#!/bin/bash
# Finds the Mac app's changes to the files that this app has copies of (SOURCES.tsv). It uses no network.
#
#   scripts/mac-changes.sh                       lists the open changes, and fails if there is one
#   scripts/mac-changes.sh --at origin/main      looks at that commit instead of HEAD
#   scripts/mac-changes.sh --record <copy>...    records that you compared these copies (paths as in SOURCES.tsv)
#   scripts/mac-changes.sh --record --all        records every copy
#
# A change is open when the Mac's file was committed, edited, moved, or deleted since its copy was compared, or when a
# copy marked identical differs.
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
sources=SOURCES.tsv
at=HEAD
record=
copies=()
while [ $# -gt 0 ]; do
	case $1 in
	--at) at=${2:?--at needs a commit}; shift ;;
	--record) record=1 ;;
	--all) while IFS=$'\t' read -r copy _; do copies+=("$copy"); done < <(grep -v '^#' "$sources") ;;
	-*) sed -n '2,/^set /p' "$0" | sed '$d' >&2; exit 2 ;;
	*) copies+=("$1") ;;
	esac
	shift
done
git rev-parse --quiet --verify "$at^{commit}" >/dev/null || { echo "no commit $at here" >&2; exit 2; }
root=$(git rev-parse --show-toplevel)
mac=apps/roam-mac

same() { git -C "$root" show "$at:$mac/$1" 2>/dev/null | cmp -s - "$2"; }

if [ -n "$record" ]; then
	[ ${#copies[@]} -gt 0 ] || { echo '--record needs the copies, or --all' >&2; exit 2; }
	new=$(mktemp "$sources.XXXXXX")
	trap 'rm -f "$new"' EXIT
	for copy in "${copies[@]}"; do
		grep -qF "$copy"$'\t' "$sources" || { echo "$sources has no $copy" >&2; exit 2; }
	done
	while IFS= read -r line; do
		IFS=$'\t' read -r copy file commit state why <<<"$line"
		if [[ $line != \#* ]] && printf '%s\n' "${copies[@]}" | grep -qxF "$copy"; then
			git -C "$root" cat-file -e "$at:$mac/$file" 2>/dev/null || { echo "$mac/$file is gone at $at" >&2; exit 1; }
			if [ "$state" = identical ] && ! same "$file" "$copy"; then
				echo "$copy is not the Mac's file at $at: copy it, or name it adapted and say why" >&2
				exit 1
			fi
			commit=$(git -C "$root" log -1 --format=%H "$at" -- "$mac/$file")
			line="$copy"$'\t'"$file"$'\t'"$commit"$'\t'"$state"${why:+$'\t'"$why"}
		fi
		printf '%s\n' "$line"
	done <"$sources" >"$new"
	cat "$new" >"$sources"
	exit
fi
[ ${#copies[@]} -eq 0 ] || { echo 'only --record takes copies' >&2; exit 2; }

open=0
while IFS=$'\t' read -r copy file commit state _; do
	found= commits=
	if [ ! -f "$copy" ]; then
		found="  the copy is missing"$'\n'
	elif [ "$state" != identical ] && [ "$state" != adapted ]; then
		found="  neither identical nor adapted: $state"$'\n'
	fi
	if ! git -C "$root" cat-file -e "$commit^{commit}" 2>/dev/null; then
		found+="  compared with a commit this checkout does not have: $commit"$'\n'
	else
		commits=$(git -C "$root" log --format='  %h %cs %s' "$commit..$at" -- "$mac/$file")
		[ -z "$commits" ] || found+="$commits"$'\n'"  see it: git diff ${commit:0:10} $at -- $mac/$file"$'\n'
	fi
	if ! git -C "$root" cat-file -e "$at:$mac/$file" 2>/dev/null; then
		found+="  the Mac's file is moved or deleted"$'\n'
	elif [ -z "$commits" ] && [ "$state" = identical ] && [ -f "$copy" ] && ! same "$file" "$copy"; then
		found+="  named identical, and it is not"$'\n'
	fi
	if [ "$at" = HEAD ] && [ -n "$(git -C "$root" status --porcelain -- "$mac/$file")" ]; then
		found+="  the Mac's file has changes not committed"$'\n'
	fi
	[ -n "$found" ] || continue
	open=$((open + 1))
	printf '%s (%s, %s)\n%s' "$copy" "$state" "$mac/$file" "$found"
done < <(grep -v '^#' "$sources")
if [ $open -gt 0 ]; then
	echo "$open copies to compare. Review each change; then scripts/mac-changes.sh --record <copy>."
	exit 1
fi
echo "No open change of the Mac's files ($(grep -vc '^#' "$sources") copies, up to $(git rev-parse --short "$at"))."
