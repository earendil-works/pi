#!/usr/bin/env bash
# The zip Pi.app travels in between CI's jobs (ERNDL-1089) and to the notary service: `ditto -c -k --keepParent`, as
# Apple's "Customizing the notarization workflow" makes it, which keeps file modes (GitHub's own artifact zips do not),
# and with `--norsrc`: no extended attributes, so nothing but files and their modes travels (a signature is never one:
# sign-app.sh signs Mach-O files and the bundle only).
#
# Packing prints the zip's sha256, which the next job checks before it unpacks. Unpacking checks that hash, then every
# entry before anything is written: the job that holds the keys unpacks another job's artifact, so an entry outside
# Pi.app/, with `.`, `..` or an empty component in its path, that is a link, an AppleDouble file (`._*`, which ditto
# would turn into extended attributes) or a second entry for a path (names compared without case, as APFS does) fails
# it. Such an entry could land over a script the job runs next, write through the link, or add attributes to signed
# files. Not bounded: the zip's size or its entries' count. A build job that made a huge one makes the release job fail
# (a full disk), and no key is exposed by that.
#
#   ./scripts/app-zip.sh pack <Pi.app> <zip>                 → prints the zip's sha256; the zip must not exist
#   ./scripts/app-zip.sh unpack <zip> <sha256> <folder>      → prints <folder>/Pi.app; the folder must not exist
set -euo pipefail
usage="usage: app-zip.sh pack <Pi.app> <zip> | unpack <zip> <sha256> <folder>"
fail() { echo "app-zip: $*" >&2; exit 1; }

case "${1:-} $#" in
	"pack 3")
		app="$2"
		zip="$3"
		[ "$(basename "$app")" = Pi.app ] || fail "$app is not a Pi.app"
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
		# Info-ZIP's listing: one name per line (a name holding a newline yields parts that are checked on their own),
		# and each entry's Unix mode, whose first character is `l` for a link.
		names="$(zipinfo -1 "$zip")" || fail "$zip is no zip"
		listing="$(zipinfo "$zip")" || fail "$zip is no zip"
		# Fails, naming them, when `grep` with the arguments after $1 selects any name.
		check() {
			local what="$1" found
			shift
			found="$(grep "$@" <<<"$names" || true)"
			[ -z "$found" ] || fail "$what: $(head -3 <<<"$found")"
		}
		check "entries outside Pi.app/" -v '^Pi\.app/'
		check "entries with . or .. in their path" -E '(^|/)\.\.?(/|$)'
		check "entries with an empty path component" -E '//'
		check "AppleDouble entries" -E '(^|/)\._'
		# Two entries for one path (APFS compares names without case): the second would replace the first.
		twice="$(LC_ALL=C sort -f <<<"$names" | uniq -di)"
		[ -z "$twice" ] || fail "entries for one path: $(head -3 <<<"$twice")"
		links="$(grep '^l' <<<"$listing" || true)"
		[ -z "$links" ] || fail "links: $(head -3 <<<"$links")"
		mkdir -p "$folder"
		ditto -x -k "$zip" "$folder"
		[ "$(ls -A "$folder")" = Pi.app ] || fail "$zip unpacked to more than Pi.app"
		echo "$folder/Pi.app"
		;;
	*) echo "$usage" >&2 && exit 1 ;;
esac
