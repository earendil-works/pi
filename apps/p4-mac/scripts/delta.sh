#!/bin/bash
# Makes or checks a delta for scripts/appcast.sh: Sparkle's patch from an older build's app, in <old dmg>, to the new
# app. <work> must not exist and is removed again.
#
#   make    writes <delta> as generate_appcast would: major version 4 and the default compression, its choice for an old
#           app with Sparkle 2041 or newer (an older one fails, and generate_appcast makes that delta), then checks it;
#   check   fails unless <delta> applied to the old app gives the new app, file for file with each file's mode.
#
#   ./scripts/delta.sh make|check <Sparkle's bin> <old dmg> <new app> <delta> <work>
set -euo pipefail
unset CDPATH
case "${1:-} $#" in
	"make 6" | "check 6") ;;
	*)
		echo "usage: delta.sh make|check <Sparkle's bin> <old dmg> <new app> <delta> <work>" >&2
		exit 1
		;;
esac
fail() {
	echo "delta: $*" >&2
	exit 1
}
scripts="$(cd "$(dirname "$0")" && pwd)"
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
name="$(basename "$delta")"
took() { echo "delta: $name: $1 after $SECONDS s"; }
old_app="$work/before/Pi Roam.app"
"$scripts/dmg-app.sh" "$old_dmg" "$old_app"
took "the old app copied"

if [ "$command" = make ]; then
	[ ! -e "$delta" ] || fail "$delta exists"
	framework="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' \
		"$old_app/Contents/Frameworks/Sparkle.framework/Resources/Info.plist" 2>/dev/null || true)"
	[[ "$framework" =~ ^[0-9]+$ ]] && [ "$framework" -ge 2041 ] ||
		fail "$old_dmg's Sparkle.framework is ${framework:-not found}, not 2041 or newer: generate_appcast makes its delta"
	"$bin/BinaryDelta" create --version 4 "$old_app" "$new_app" "$delta" >/dev/null || fail "BinaryDelta made no $name"
	took "made"
fi

# diff -r compares no modes.
modes() { (cd "$1" && find . -print0 | xargs -0 stat -f '%p %N' | LC_ALL=C sort); }

applied="$work/applied/Pi Roam.app"
mkdir -p "$(dirname "$applied")"
"$bin/BinaryDelta" apply "$old_app" "$applied" "$delta" >/dev/null || fail "$name does not apply to $old_dmg"
diff -r --no-dereference "$new_app" "$applied" >"$work/diff" ||
	fail "$name applied to $old_dmg is not the new app: $(head -5 "$work/diff")"
took "applied and compared"
diff <(modes "$new_app") <(modes "$applied") >"$work/diff" ||
	fail "$name applied to $old_dmg gives other file modes: $(head -5 "$work/diff")"
took "modes compared"
rm -rf "$work"
took "removed its copies"
