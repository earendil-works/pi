#!/bin/bash
# Makes the update channel's deltas for a new build before it is published (ERNDL-1384), as CI's deltas job runs it once
# the app is stapled, beside the DMG's notarization and verify: the slow part of a publish (a delta takes minutes on
# CI's runner, and Sparkle's generate_appcast makes them one after another) is then done when the publish job starts.
# That job's scripts/appcast.sh hands these deltas to generate_appcast, which makes no delta it finds made, and makes
# any one missing here itself. No key: it reads the channel's feed as it is now, without its lock or its signature.
#
#   1. the new app: its CFBundleVersion is a commit's UTC minute (scripts/build-version.sh), its SUFeedURL <feed URL>;
#   2. the channel's feed (none yet: no deltas): the 7 newest builds older than the new one, each a file of the channel
#      by a name dl takes and of a length of at most 150 MB (ERNDL-1375), downloaded and checked against that length;
#   3. a delta from each (scripts/delta.sh make), 2 at a time (CI's runner has 3 cores and 7 GB, and BinaryDelta takes
#      about 2 GB for Node's binary, measured), each applied to its old app and compared with the new app. A delta
#      that cannot be made (an old Sparkle, a bundle that breaks a rule of Sparkle's deltas) is left out, said: the
#      publish job's generate_appcast then makes or refuses it, and appcast.sh says why.
#
# Nothing here is trusted by the publish job but what it checks itself (scripts/appcast.sh): it uses a delta only when
# the old build's DMG it downloaded and checked against the channel's signed feed has the sha256 recorded here, the
# app of the DMG it publishes has the digest recorded here, and the delta its sha256.
#
# Writes <folder> (which must not exist) only once all of it succeeded: the deltas, `Pi-Roam<new>-<old>.delta` as
# appcast.sh renames generate_appcast's, and deltas.tsv, one line per delta, tab-separated:
#
#   <new version> <old version> <old DMG's sha256> <new app's digest (delta.sh digest)> <delta's name> <delta's sha256>
#
#   ./scripts/deltas.sh <Sparkle's bin> <Pi Roam.app> <feed URL> <folder>
set -euo pipefail
unset CDPATH
usage="usage: deltas.sh <Sparkle's bin> <Pi Roam.app> <feed URL> <folder>"
[ $# = 4 ] || {
	echo "$usage" >&2
	exit 1
}
fail() {
	echo "deltas: $*" >&2
	exit 1
}
bin="$(cd "$1" && pwd)"
new_app="$(cd "$2" && pwd)"
feed="$3"
[ -f "$new_app/Contents/Info.plist" ] || fail "$2 is no app"
[[ "$feed" =~ ^https?://[^/]+/.+/[A-Za-z0-9._-]+\.xml$ ]] || fail "$feed is no feed URL"
[ ! -e "$4" ] || fail "$4 exists"
parent="$(cd "$(dirname "$4")" && pwd)" || fail "$(dirname "$4") is no folder"
target="$parent/$(basename "$4")"
cd "$(dirname "$0")/.."
prefix="${feed%/*}/files/"
# As scripts/appcast.sh: the versions a feed keeps, and so the most deltas a build gets (owner, 2026-12-08); a DMG's
# most bytes (ERNDL-1375) and a feed's (dl's limit).
versions=7
dmg_bytes=150000000
feed_bytes=1048576
# Deltas made at once: three would take about 6 of the runner's 7 GB.
at_once=2

work="$(mktemp -d "$target.XXXXXX")"
trap 'rm -rf "$work"' EXIT
out="$work/out"
mkdir -p "$out" "$work/old"

# 1. The new app.
info="$new_app/Contents/Info.plist"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$info")" || fail "$2 has no version"
[[ "$version" =~ ^[0-9]{12}$ ]] || fail "the app's version $version is no commit minute (scripts/build-version.sh)"
app_feed="$(/usr/libexec/PlistBuddy -c 'Print :SUFeedURL' "$info" 2>/dev/null || true)"
[ "$app_feed" = "$feed" ] || fail "the app follows ${app_feed:-no feed}, not $feed"
digest="$(./scripts/delta.sh digest "$new_app")"

# 2. The channel's feed and its newest builds.
status="$(curl -sS --retry 3 --max-time 120 --max-filesize "$feed_bytes" -A 'pi-release/deltas' \
	-H 'Cache-Control: no-cache' -o "$work/feed.xml" -w '%{http_code}' "$feed")" || fail "cannot read $feed"
case "$status" in
	404)
		echo "deltas: $feed has no feed yet: no deltas"
		: >"$out/deltas.tsv"
		mv "$out" "$target"
		exit 0
		;;
	200) ;;
	*) fail "$feed answers $status" ;;
esac
/usr/bin/python3 -I scripts/appcast-feed.py "$work/feed.xml" >"$work/listed" || fail "$feed cannot be read"
# The newest older builds, as `<version>\t<url>\t<length>`.
awk -F '\t' -v v="$version" '$1 == "item" && $2 < v { print $2 "\t" $3 "\t" $4 }' "$work/listed" |
	sort -r | head -"$versions" >"$work/newest" || true
while IFS=$'\t' read -r old url length; do
	[[ "$old" =~ ^[0-9]{12}$ ]] || fail "the channel lists version $old, no commit minute"
	file="${url#"$prefix"}"
	[ "$prefix$file" = "$url" ] && [[ "$file" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.dmg$ ]] ||
		fail "$url is not a DMG of $prefix"
	[[ "$length" =~ ^[0-9]{1,9}$ ]] && [ "$length" -le "$dmg_bytes" ] ||
		fail "$file's length $length is no byte count up to $dmg_bytes"
	curl -sSf --retry 3 --max-time 600 --max-filesize "$dmg_bytes" -A 'pi-release/deltas' \
		-o "$work/old/$old.dmg" "$url" || fail "cannot download $url"
	[ "$(stat -f %z "$work/old/$old.dmg")" = "$length" ] || fail "$file is not the $length bytes its feed says"
done <"$work/newest"

# 3. The deltas, up to $at_once at a time; each one's outcome in $work/made-<old> or $work/failed-<old>.
make_one() {
	local old="$1" name="Pi-Roam$version-$1.delta" said
	if said="$(./scripts/delta.sh make "$bin" "$work/old/$old.dmg" "$new_app" "$out/$name" "$work/delta-$old" 2>&1)"; then
		echo "$name" >"$work/made-$old"
	else
		rm -f "$out/$name"
		echo "$said" >"$work/failed-$old"
	fi
}
running=0
while IFS=$'\t' read -r old _; do
	make_one "$old" &
	running=$((running + 1))
	if [ "$running" -ge "$at_once" ]; then
		wait
		running=0
	fi
done <"$work/newest"
wait

: >"$out/deltas.tsv"
while IFS=$'\t' read -r old _; do
	if [ -f "$work/made-$old" ]; then
		name="$(cat "$work/made-$old")"
		printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$version" "$old" \
			"$(shasum -a 256 "$work/old/$old.dmg" | cut -c1-64)" "$digest" "$name" \
			"$(shasum -a 256 "$out/$name" | cut -c1-64)" >>"$out/deltas.tsv"
		echo "deltas: $name ($(stat -f %z "$out/$name") bytes)"
	else
		echo "deltas: none from $old, left to the publish job: $(cat "$work/failed-$old" 2>/dev/null || echo unknown)"
	fi
done <"$work/newest"

mv "$out" "$target"
