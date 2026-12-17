#!/bin/bash
# Makes the update channel's next appcast and deltas for a notarized Pi-Roam.dmg (ERNDL-1384), as CI's publish job runs
# it before scripts/publish.sh uploads them, with Sparkle's tools (scripts/sparkle-tools.sh) and the channel's EdDSA
# key:
#
#   1. the new app: its CFBundleVersion is a commit's UTC minute (scripts/build-version.sh), its SUFeedURL is
#      <feed URL>, so a build is only ever published to the channel it follows, and its minimum macOS
#      (LSMinimumSystemVersion);
#   2. the channel's feed, in the state <channel version> says the channel is in (scripts/channel.sh's answer, which the
#      publish job got holding the channel's lock): its newest item that version, or, for `none`, no feed yet (an HTTP
#      404: the channel's first build). The feed is at most 1 MiB and its signature verified; every line it lists is
#      then checked before anything is downloaded: a URL among the channel's files (<feed URL>'s folder, then files/),
#      each item's DMG `Pi-Roam-<version>.dmg` (`Pi-<version>.dmg` for a build from before the rename, which holds
#      `Pi.app` where the newer hold `Pi Roam.app`) of a version older than the new one, no version twice, of the new
#      app's minimum macOS (another one: below), a length of at most 150 MB (ERNDL-1375) and an EdDSA signature of
#      Sparkle's form. Then the DMGs of the 7 newest builds, which the deltas start from, each checked against its
#      length and signature;
#   3. Sparkle's generate_appcast on those DMGs and the new one, named Pi-Roam-<version>.dmg: the feed keeps the 7
#      newest versions, and the new item gets a delta from each of the 7 newest older builds. It signs the new DMG, the
#      deltas and the feed. It names a delta after the new app, `Pi Roam<new>-<old>.delta`, which dl refuses (a space,
#      earendil-pkg's src/dl/names.ts): each is renamed `Pi-Roam<new>-<old>.delta`, its URL in the feed with it, and
#      the feed signed again;
#   4. checks of what it made, apart from generate_appcast: the feed's signature; its newest item is the new version
#      with the new DMG, its length and a signature that verifies, which also shows that the key is the one the app
#      carries (generate_appcast signs no archive whose SUPublicEDKey is another key's); the other items exactly the 6
#      newest the channel listed, each as it listed them, deltas included (their files are on dl already); the new
#      item's deltas exactly one from each downloaded build (generate_appcast only warns when it makes none: a bundle
#      that breaks a rule of Sparkle's deltas, such as a plain file with a code signature, or a delta above 7/8 of the
#      DMG's size, is found the night it happens), each with its URL, its length and a signature that verifies, and
#      applied with BinaryDelta to the old build's app giving the new app, file for file with its modes.
#
# A build for another minimum macOS than the channel's builds is refused: Sparkle would keep the older macOS's builds
# as a branch of their own and make deltas for its newest one again, under the names of files dl has already. Raising
# the deployment target needs its own change here.
#
# The key is read from SPARKLE_PRIVATE_KEY (base64 of a 32-byte seed, or of 96 bytes in Sparkle's older format, as
# generate_keys -x exports it), which is taken out of the environment at once, so no program this runs inherits it.
# It reaches Sparkle's tools on their standard input only, never a file or an argument, and is tried first with all
# output dropped, as Sparkle prints a key it cannot decode. Nothing of the DMGs runs here: Sparkle's tools and hdiutil
# read them, each only after its sha256 or signature was checked (the new one by the job, before this runs).
# generate_appcast unpacks into a home of this run's own (CFFIXED_USER_HOME).
#
# Writes <folder> (which must not exist) only once all of it succeeded: archives/ (generate_appcast's folder: the
# feed, the DMGs, the deltas; old_updates/ for a build the feed no longer lists), upload (the files to upload, in
# order: the new DMG, its deltas, the feed last) and summary.md (the sizes).
#
#   SPARKLE_PRIVATE_KEY=<base64> ./scripts/appcast.sh <Sparkle's bin> <dmg> <feed URL> <channel version> <folder>
set -euo pipefail
unset CDPATH
usage="usage: SPARKLE_PRIVATE_KEY=<base64> appcast.sh <Sparkle's bin> <dmg> <feed URL> <channel version> <folder>"
[ $# = 5 ] || {
	echo "$usage" >&2
	exit 1
}
fail() {
	echo "appcast: $*" >&2
	exit 1
}
sparkle_key="${SPARKLE_PRIVATE_KEY:-}"
unset SPARKLE_PRIVATE_KEY
# An environment that had a variable of this name would hand the key to every program run here.
export -n sparkle_key
sparkle_key="${sparkle_key%$'\n'}"
bad_key="SPARKLE_PRIVATE_KEY is no Sparkle key (base64 of 32 or 96 bytes)"
[[ "$sparkle_key" =~ ^([A-Za-z0-9+/]{43}=|[A-Za-z0-9+/]{128})$ ]] || fail "$bad_key"
bin="$(cd "$1" && pwd)"
dmg="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
feed="$3"
current="$4"
[ -f "$dmg" ] || fail "$2 is missing"
[[ "$feed" =~ ^https?://[^/]+/.+/[A-Za-z0-9._-]+\.xml$ ]] || fail "$feed is no feed URL"
[[ "$current" =~ ^([0-9]{12}|none)$ ]] || fail "$current is no channel version"
[ ! -e "$5" ] || fail "$5 exists"
parent="$(cd "$(dirname "$5")" && pwd)" || fail "$(dirname "$5") is no folder"
target="$parent/$(basename "$5")"
cd "$(dirname "$0")/.."
feed_name="${feed##*/}"
prefix="${feed%/*}/files/"
# The versions a feed keeps, and so the most deltas a build gets (owner, 2026-12-08).
versions=7
# A DMG's most bytes (ERNDL-1375), and a feed's (dl's limit).
dmg_bytes=150000000
feed_bytes=1048576

# All of this run's files, beside <folder> (on its volume, so the last step is a rename of out/).
work="$(mktemp -d "$target.XXXXXX")"
mounts=()
cleanup() {
	for point in ${mounts[@]+"${mounts[@]}"}; do
		hdiutil detach -quiet "$point" || hdiutil detach -quiet -force "$point" || true
	done
	rm -rf "$work"
}
trap cleanup EXIT
out="$work/out"
archives="$out/archives"
mkdir -p "$archives"

# Sparkle's tool $1 with the key on its standard input (`--ed-key-file -`), then the other arguments.
keyed() {
	local tool="$1"
	shift
	printf '%s' "$sparkle_key" | "$bin/$tool" --ed-key-file - "$@"
}

printf 'probe' >"$work/probe"
keyed sign_update -p -- "$work/probe" >/dev/null 2>&1 || fail "$bad_key"

# Copies the app out of DMG $1 to $2 (`Pi Roam.app`, else `Pi.app`: a build from before the rename), through a mount of
# its own that is unmounted again; a copy that failed is made again, up to 3 times. The one place a DMG's app is read:
# on CI's runner a mount can go away while it is read (an unmount goes on after hdiutil reported it done,
# generate_appcast's and this script's own, and takes the device handed out again meanwhile: an empty mount point, or a
# tree gone in the middle of a read), so nothing here reads from a mount but this copy, which fails when that happens.
copy_app() {
	local attempt point name said=""
	for attempt in 1 2 3; do
		point="$(mktemp -d "$work/mount-XXXXXX")"
		mounts+=("$point")
		rm -rf "$2"
		name="Pi Roam.app"
		if said="$(hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$point" "$1" 2>&1)" &&
			{ [ -d "$point/$name" ] || name=Pi.app; } &&
			said="$(ditto "$point/$name" "$2" 2>&1)" && [ -f "$2/Contents/Info.plist" ]; then
			hdiutil detach -quiet "$point" || hdiutil detach -quiet -force "$point" || true
			return 0
		fi
		hdiutil detach -quiet -force "$point" 2>/dev/null || true
		./scripts/settle-images.sh "$work" 60 || true
	done
	fail "cannot copy the app out of $1 in $attempt tries: ${said:-no $name at its mount point}"
}

# Fails unless file $1 has length $2 and Sparkle's EdDSA signature $3 under the key.
check_signed() {
	[ "$(stat -f %z "$1")" = "$2" ] || fail "$(basename "$1") is $(stat -f %z "$1") bytes, its feed says $2"
	keyed sign_update --verify -- "$1" "$3" >/dev/null || fail "$(basename "$1")'s signature does not verify"
}

# Fails unless an enclosure's URL $1 is the channel's file $2, its length $3 a byte count up to $dmg_bytes and its
# signature $4 in Sparkle's form (base64 of 64 bytes).
check_enclosure() {
	[ "$1" = "$prefix$2" ] || fail "$1 is not $prefix$2"
	[[ "$3" =~ ^[0-9]{1,9}$ ]] && [ "$3" -le "$dmg_bytes" ] || fail "$2's length $3 is no byte count up to $dmg_bytes"
	[[ "$4" =~ ^[A-Za-z0-9+/]{86}==$ ]] || fail "$2's signature $4 is not in Sparkle's form"
}

# Fails unless an enclosure's URL $1 is a file of the channel, by a name dl takes.
check_url() {
	local name="${1#"$prefix"}"
	[ "$prefix$name" = "$1" ] && [[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || fail "$1 is not a file of $prefix"
}

# The type and mode of every file in folder $1, into file $2: diff compares contents and link targets, not modes (an
# executable that lost its bit).
modes() { (cd "$1" && find . -print0 | xargs -0 stat -f '%p %N' | LC_ALL=C sort) >"$2"; }

# The lines of feed $1 as scripts/appcast-feed.py reads them, into file $2.
read_feed() { /usr/bin/python3 -I scripts/appcast-feed.py "$1" >"$2" || fail "$1 cannot be read"; }

# 1. The new app.
new_app="$work/new/Pi Roam.app"
copy_app "$dmg" "$new_app"
info="$new_app/Contents/Info.plist"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$info")" || fail "$dmg holds no app with a version"
[[ "$version" =~ ^[0-9]{12}$ ]] || fail "the app's version $version is no commit minute (scripts/build-version.sh)"
app_feed="$(/usr/libexec/PlistBuddy -c 'Print :SUFeedURL' "$info" 2>/dev/null || true)"
[ "$app_feed" = "$feed" ] || fail "the app follows ${app_feed:-no feed}, not $feed"
macos="$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$info")" || fail "the app names no minimum macOS"
name="Pi-Roam-$version.dmg"

# 2. The channel's feed, in the state it should be; every line of it checked, then the newest builds downloaded.
status="$(curl -sS --retry 3 --max-time 120 --max-filesize "$feed_bytes" -A 'pi-release/appcast' \
	-H 'Cache-Control: no-cache' -o "$work/feed.xml" -w '%{http_code}' "$feed")" || fail "cannot read $feed"
: >"$work/listed"
case "$current $status" in
	"none 404") echo "appcast: $feed has no feed yet: the channel's first build" ;;
	"none "* | *" 404") fail "$feed answers $status, though the channel is at $current" ;;
	*" 200")
		keyed sign_update --verify -- "$work/feed.xml" || fail "the channel's feed $feed does not verify"
		cp "$work/feed.xml" "$archives/$feed_name"
		read_feed "$archives/$feed_name" "$work/listed"
		[ "$(grep '^item' "$work/listed" | cut -f2 | sort -r | head -1)" = "$current" ] ||
			fail "$feed's newest version is not $current, the channel's"
		;;
	*) fail "$feed answers $status" ;;
esac
while IFS=$'\t' read -r kind old url length signature extra; do
	check_url "$url"
	[ "$kind" = item ] || continue
	[[ "$old" =~ ^[0-9]{12}$ ]] || fail "the channel lists version $old, no commit minute"
	[[ "$old" < "$version" ]] || fail "the channel already has $old, not older than $version"
	[ "$extra" = "$macos" ] || fail "the channel's $old is for macOS $extra, this build for $macos: see appcast.sh"
	# A build from before the rename is Pi-<version>.dmg.
	file="Pi-Roam-$old.dmg"
	[ "$url" != "${prefix}Pi-$old.dmg" ] || file="Pi-$old.dmg"
	check_enclosure "$url" "$file" "$length" "$signature"
done <"$work/listed"
[ -z "$(grep '^item' "$work/listed" | cut -f2 | sort | uniq -d)" ] || fail "the channel lists a version twice"
# The 7 newest, as `<version>\t<DMG's URL>\t<length>\t<signature>`: the builds the deltas start from.
grep '^item' "$work/listed" | cut -f2-5 | sort -r | head -"$versions" >"$work/old" || true
while IFS=$'\t' read -r old url length signature; do
	file="${url#"$prefix"}"
	curl -sSf --retry 3 --max-time 600 --max-filesize "$dmg_bytes" -A 'pi-release/appcast' \
		-o "$archives/$file" "$url" || fail "cannot download $url"
	check_signed "$archives/$file" "$length" "$signature"
done <"$work/old"
cp "$dmg" "$archives/$name"

# 3. The feed and the deltas, generate_appcast's cache in a home of this run's own.
mkdir "$work/home"
CFFIXED_USER_HOME="$work/home" keyed generate_appcast --download-url-prefix "$prefix" \
	--maximum-versions "$versions" --maximum-deltas "$versions" "$archives" || fail "generate_appcast failed"
# Its unmounts of the DMGs it mounted may still be running: the deltas' checks mount some of the same DMGs.
./scripts/settle-images.sh "$work"
# Its deltas are named after the new app, `Pi Roam<new>-<old>.delta`, their URLs with the space as %20: dl takes no
# space in a name. Renamed, their URLs with them, and the feed signed again.
for delta in "$archives/Pi Roam$version-"*.delta; do
	[ -e "$delta" ] || continue
	mv "$delta" "$archives/Pi-Roam${delta#"$archives/Pi Roam"}"
done
sed -i '' "s|/Pi%20Roam$version-|/Pi-Roam$version-|g" "$archives/$feed_name"
keyed sign_update -- "$archives/$feed_name" >/dev/null || fail "the feed cannot be signed again"

# 4. What it made.
made="$archives/$feed_name"
keyed sign_update --verify -- "$made" || fail "the new feed does not verify"
read_feed "$made" "$work/made"
IFS=$'\t' read -r kind top url length signature _ <"$work/made"
[ "$kind $top" = "item $version" ] || fail "the new feed's newest item is $top, not $version"
check_enclosure "$url" "$name" "$length" "$signature"
check_signed "$archives/$name" "$length" "$signature"
# The other items: the 6 newest listed, line for line as listed.
cut -f1 "$work/old" | head -$((versions - 1)) >"$work/kept"
awk -F '\t' -v v="$version" '$2 != v' "$work/made" >"$work/made-kept"
awk -F '\t' 'NR == FNR { kept[$1] = 1; next } kept[$2]' "$work/kept" "$work/listed" >"$work/listed-kept"
diff "$work/listed-kept" "$work/made-kept" >"$work/diff" ||
	fail "the new feed does not keep the channel's 6 newest builds as listed: $(head -5 "$work/diff")"
# The new item's deltas: the lines after its own, up to the next item; one from each downloaded build.
awk -F '\t' 'NR > 1 && $1 == "item" { exit } NR > 1' "$work/made" >"$work/deltas"
[ "$(cut -f6 "$work/deltas" | sort)" = "$(cut -f1 "$work/old" | sort)" ] ||
	fail "the new item's deltas start from $(cut -f6 "$work/deltas" | tr '\n' ' ')not from each of" \
		"$(cut -f1 "$work/old" | tr '\n' ' ')(generate_appcast's output above says why)"

echo "$name" >"$out/upload"
{
	echo "| $feed | bytes |"
	echo "| -- | -- |"
	echo "| $name | $(stat -f %z "$archives/$name") |"
} >"$out/summary.md"
modes "$new_app" "$work/new-modes"
while IFS=$'\t' read -r _ _ url length signature from; do
	file="Pi-Roam$version-$from.delta"
	check_enclosure "$url" "$file" "$length" "$signature"
	check_signed "$archives/$file" "$length" "$signature"
	old_dmg="$(awk -F '\t' -v from="$from" '$1 == from { print $2 }' "$work/old")"
	copy_app "$archives/${old_dmg#"$prefix"}" "$work/before-$from/Pi Roam.app"
	mkdir "$work/applied-$from"
	applied="$work/applied-$from/Pi Roam.app"
	"$bin/BinaryDelta" apply "$work/before-$from/Pi Roam.app" "$applied" "$archives/$file" >/dev/null ||
		fail "$file does not apply to $from"
	rm -rf "$work/before-$from"
	diff -r --no-dereference "$new_app" "$applied" >"$work/diff" ||
		fail "$file applied to $from is not the new app: $(head -5 "$work/diff")"
	modes "$applied" "$work/applied-modes"
	diff "$work/new-modes" "$work/applied-modes" >"$work/diff" ||
		fail "$file applied to $from gives other file modes: $(head -5 "$work/diff")"
	rm -rf "$work/applied-$from"
	echo "$file" >>"$out/upload"
	echo "| $file | $(stat -f %z "$archives/$file") |" >>"$out/summary.md"
done <"$work/deltas"
echo "$feed_name" >>"$out/upload"

mv "$out" "$target"
cat "$target/summary.md"
