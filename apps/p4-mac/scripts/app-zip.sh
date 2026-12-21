#!/bin/bash
# The zip Pi Roam.app travels in between CI's jobs (ERNDL-1089) and to the notary service: `ditto -c -k --keepParent`,
# as Apple's "Customizing the notarization workflow" makes it, which keeps file modes (GitHub's own artifact zips do
# not), and with `--norsrc`: no extended attributes, so nothing but files and their modes travels (a signature is never
# one: sign-app.sh signs Mach-O files and the bundle only).
#
# Packing prints the zip's sha256, which the next job checks before it unpacks: the job that holds the keys unpacks
# another job's artifact. Unpacking checks that hash and that every name stays inside Pi Roam.app/ (relative, no `..`
# component), then unpacks into a fresh folder of its own and moves Pi Roam.app into place, so nothing lands elsewhere.
# Links travel (Sparkle's framework needs its own, ERNDL-1383): sign-app.sh allows only relative ones that stay inside
# their folder, and no special file. Not bounded: the zip's size or its entries' count. A build-app
# job that made a huge one makes the sign job fail (a full disk), and no key is exposed by that.
#
#   ./scripts/app-zip.sh pack <Pi Roam.app> <zip>            → prints the zip's sha256; the zip must not exist
#   ./scripts/app-zip.sh unpack <zip> <sha256> <folder>      → prints <folder>/Pi Roam.app; the folder must not exist
set -euo pipefail
usage="usage: app-zip.sh pack <Pi Roam.app> <zip> | unpack <zip> <sha256> <folder>"
fail() {
	echo "app-zip: $*" >&2
	exit 1
}

case "${1:-} $#" in
	"pack 3")
		app="$2"
		zip="$3"
		[ "$(basename "$app")" = "Pi Roam.app" ] || fail "$app is not a Pi Roam.app"
		[ ! -e "$zip" ] || fail "$zip exists"
		mkdir -p "$(dirname "$zip")"
		ditto -c -k --norsrc --keepParent "$app" "$zip"
		shasum -a 256 "$zip" | cut -c1-64
		;;
	"unpack 4")
		zip="$2"
		sha256="$3"
		folder="$4"
		[ ! -e "$folder" ] || fail "$folder exists"
		[[ "$sha256" =~ ^[0-9a-f]{64}$ ]] || fail "$sha256 is no sha256"
		echo "$sha256  $zip" | shasum -a 256 -c --status - || fail "$zip is not the zip with sha256 $sha256"
		names="$(zipinfo -1 "$zip")" || fail "$zip is no zip"
		outside="$(
			grep -Ev '^Pi Roam\.app/' <<<"$names"
			grep -E '(^|/)\.\.(/|$)' <<<"$names"
		)" || true
		[ -z "$outside" ] || fail "entries outside Pi Roam.app/: $(head -3 <<<"$outside")"
		mkdir -p "$(dirname "$folder")"
		staging="$(mktemp -d "$(dirname "$folder")/.app-zip.XXXXXX")"
		trap 'rm -rf "$staging"' EXIT
		ditto -x -k "$zip" "$staging"
		mkdir "$folder"
		mv "$staging/Pi Roam.app" "$folder/Pi Roam.app"
		echo "$folder/Pi Roam.app"
		;;
	*) echo "$usage" >&2 && exit 1 ;;
esac
