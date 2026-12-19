#!/bin/bash
# One delta of the update channel (ERNDL-1384): Sparkle's binary patch that turns an older build's app into the new
# app, for scripts/deltas.sh, which makes the deltas before publishing, and scripts/appcast.sh, which checks the ones
# Sparkle's generate_appcast made itself. Sparkle's tools are <Sparkle's bin> (scripts/sparkle-tools.sh); the old app is
# copied out of its DMG (scripts/dmg-app.sh) into <work>, which must not exist and is removed again.
#
#   make     writes <delta> (which must not exist) as generate_appcast makes it, BinaryDelta's major version 4 and its
#            default compression: the version generate_appcast takes for an old app whose Sparkle.framework is at
#            least 2041 (Sparkle 2.4); an older one fails, so generate_appcast makes that delta itself. Then checks it,
#            as `check` does;
#   check    applies <delta> to the old app and fails unless that gives the new app, file for file (contents and link
#            targets, by `diff -r`) with each file's type and mode (diff compares no modes: an executable that lost its
#            bit);
#   digest   prints a sha256 of <app>'s tree as `check` compares it (every path, type and mode, each file's sha256,
#            each link's target): deltas.sh records it for the new app, and appcast.sh compares it with the app of the
#            DMG it publishes, so a delta made from the stapled app is known to make the DMG's app.
#
#   ./scripts/delta.sh make <Sparkle's bin> <old dmg> <new app> <delta> <work>
#   ./scripts/delta.sh check <Sparkle's bin> <old dmg> <new app> <delta> <work>
#   ./scripts/delta.sh digest <app>
set -euo pipefail
unset CDPATH
usage="usage: delta.sh make|check <Sparkle's bin> <old dmg> <new app> <delta> <work> | digest <app>"
fail() {
	echo "delta: $*" >&2
	exit 1
}
scripts="$(cd "$(dirname "$0")" && pwd)"

# The type and mode of every file in folder $1, one line each, in byte order of the path.
modes() { (cd "$1" && find . -print0 | xargs -0 stat -f '%p %N' | LC_ALL=C sort); }

# The tree of app $1 as `check` compares it, one line per path: its type and mode, then its sha256 or its link target.
tree() {
	(cd "$1" && find . -print0 | LC_ALL=C sort -z | xargs -0 stat -f '%p%t%N%t%Y') >"$2.stat"
	(cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256) >"$2.sha"
	cat "$2.stat" "$2.sha"
}

case "${1:-} $#" in
	"digest 2")
		[ -d "$2/Contents" ] || fail "$2 is no app"
		listing="$(mktemp -d)"
		trap 'rm -rf "$listing"' EXIT
		tree "$2" "$listing/tree" | shasum -a 256 | cut -c1-64
		exit 0
		;;
	"make 6" | "check 6") ;;
	*)
		echo "$usage" >&2
		exit 1
		;;
esac
command="$1"
bin="$(cd "$2" && pwd)"
old_dmg="$3"
new_app="$4"
delta="$5"
work="$6"
[ -d "$new_app/Contents" ] || fail "$new_app is no app"
[ ! -e "$work" ] || fail "$work exists"
mkdir -p "$work"
trap 'rm -rf "$work"' EXIT
old_app="$work/before/Pi Roam.app"
"$scripts/dmg-app.sh" "$old_dmg" "$old_app"
name="$(basename "$delta")"

if [ "$command" = make ]; then
	[ ! -e "$delta" ] || fail "$delta exists"
	framework="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' \
		"$old_app/Contents/Frameworks/Sparkle.framework/Resources/Info.plist" 2>/dev/null || true)"
	[[ "$framework" =~ ^[0-9]+$ ]] && [ "$framework" -ge 2041 ] ||
		fail "$old_dmg's Sparkle.framework is ${framework:-not found}, not 2041 or newer: generate_appcast makes its delta"
	"$bin/BinaryDelta" create --version 4 "$old_app" "$new_app" "$delta" >/dev/null || fail "BinaryDelta made no $name"
fi

applied="$work/applied/Pi Roam.app"
mkdir -p "$(dirname "$applied")"
"$bin/BinaryDelta" apply "$old_app" "$applied" "$delta" >/dev/null || fail "$name does not apply to $old_dmg"
diff -r --no-dereference "$new_app" "$applied" >"$work/diff" ||
	fail "$name applied to $old_dmg is not the new app: $(head -5 "$work/diff")"
diff <(modes "$new_app") <(modes "$applied") >"$work/diff" ||
	fail "$name applied to $old_dmg gives other file modes: $(head -5 "$work/diff")"
