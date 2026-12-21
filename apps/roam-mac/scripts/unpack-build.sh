#!/bin/bash
# Unpacks a Pi Roam build's tar, `pi-roam-build.tar` (pi-roam-mac-release.yml's build-pi-roam: the folder
# `npm run pieces:roam:local` writes, `manifest.json` and `files/<piece>`), as a job unpacks another job's artifact. First
# its sha256, the one the building job gave; then that it is a tar (the ustar magic, which GNU tar and bsdtar both
# write) whose entries are exactly one regular `manifest.json`, one folder `files/` and one or more regular pieces in
# it, `<name>.tar.gz` in lowercase (no `/` and so no `..`, no name twice), with the modes `pieces:roam:local` writes them
# with (its umask is 022), which build-pi-roam packs as they are: 644, the folder 755 (a folder without its search
# bit would hide what is in it from the check below); then it unpacks into a fresh folder of its own and refuses a file
# with more than one link (bsdtar lists a hard link whose header carries a size as a regular file), so nothing lands
# elsewhere or names another file. Whoever takes a piece checks it against the manifest (payload.sh, publish-pieces.sh).
# Not bounded: the tar's size or its entries' count, as in app-zip.sh: a huge one fails the job (a full disk), which is
# a matter of availability, not of what lands where. build-pi-roam and publish-cli (Ubuntu) and build-app (macOS) run
# it: bash, tar and shasum of either system.
#
#   ./scripts/unpack-build.sh <tar> <sha256> <folder>   → prints <folder>; the folder must not exist
set -euo pipefail
# A guard: byte order and byte classes for the name checks, whatever the runner's locale.
export LC_ALL=C
[ $# = 3 ] || {
	echo "usage: unpack-build.sh <tar> <sha256> <folder>" >&2
	exit 1
}
tar="$1"
sha256="$2"
folder="$3"
fail() {
	echo "unpack-build: $*" >&2
	exit 1
}
[ ! -e "$folder" ] || fail "$folder exists"
[[ "$sha256" =~ ^[0-9a-f]{64}$ ]] || fail "$sha256 is no sha256"
echo "$sha256  $tar" | shasum -a 256 -c --status - || fail "$tar is not the tar with sha256 $sha256"
[ "$(head -c 262 "$tar" | tail -c 5)" = ustar ] || fail "$tar is no tar"
listing="$(tar -tvf "$tar")" || fail "$tar cannot be listed"
names="$(tar -tf "$tar")" || fail "$tar cannot be listed"
# Each entry as `<mode> <name>`, and how many lines match grep's arguments $@.
entries="$(paste -d' ' <(cut -c1-10 <<<"$listing") - <<<"$names")"
count() { grep -cx "$@" <<<"$entries" || true; }
pieces="$(count -E -- '-rw-r--r-- files/[a-z0-9._-]+\.tar\.gz')"
[ "$(count -F -- '-rw-r--r-- manifest.json')" = 1 ] && [ "$(count -F -- 'drwxr-xr-x files/')" = 1 ] &&
	[ "$pieces" -ge 1 ] && [ "$(count -E -- '.*')" = $((pieces + 2)) ] ||
	fail "$tar is not one manifest.json, one files/ and its pieces, files/*.tar.gz in lowercase, in the build's modes"
[ -z "$(sort <<<"$names" | uniq -d)" ] || fail "$tar holds a name twice"
mkdir -p "$(dirname "$folder")"
staging="$(mktemp -d "$(dirname "$folder")/.unpack-build.XXXXXX")"
trap 'rm -rf "$staging"' EXIT
mkdir "$staging/build"
tar -xf "$tar" -C "$staging/build"
# A guard behind the modes checked above: every folder searchable, so find sees all of it and the trap can remove it.
chmod -R u+rwX "$staging/build"
linked="$(find "$staging/build" -type f -links +1)"
[ -z "$linked" ] || fail "$tar holds a hard link: ${linked#"$staging/build/"}"
mv "$staging/build" "$folder"
echo "$folder"
