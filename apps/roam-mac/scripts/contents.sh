#!/bin/bash
# CI's contents report of a packaged Pi Roam.app (ERNDL-1089): scripts/contents.ts's report into <out>, then its diff
# against the newest earlier signed build's report of the same name (scripts/previous-contents.sh), both added to the
# job's summary when GitHub gives one. <name> is the artifact the job uploads <out> as: `Pi-contents-build` for the
# unsigned app, `Pi-contents` for the signed one. <out> must not exist; its folder must.
#
# The diff runs whether the report's rules passed or not, so a failed run still says what changed; the exit status is
# the report's (1 when a rule failed). A previous report that cannot be fetched or read leaves a warning, not a
# failure: the rules of the report stand on their own.
#
#   ./scripts/contents.sh <Pi Roam.app> <out> <name> [<Pi-Roam.dmg>] [<Pi-Roam.zip>]
#
# GH_TOKEN: a token with actions: read, for the diff.
#
# Needs Node 26 (CI's setup-node; the type-stripping it runs contents.ts with), the checkout of the app's commit (its
# package-lock.json and the lists of pinned code), codesign and gh.
set -uo pipefail
unset CDPATH
[ $# -ge 3 ] && [ $# -le 5 ] || {
	echo "usage: contents.sh <Pi Roam.app> <out> <name> [<Pi-Roam.dmg>] [<Pi-Roam.zip>]" >&2
	exit 2
}
fail() {
	echo "contents: $*" >&2
	exit 1
}
# Absolute, before the cd below; a folder that is not there fails here, never as a path from /.
absolute() {
	local parent
	parent="$(cd "$(dirname "$1")" 2>/dev/null && pwd)" || fail "$(dirname "$1") is not a folder"
	echo "$parent/$(basename "$1")"
}
app="$(absolute "$1")" || exit 1
out="$(absolute "$2")" || exit 1
name="$3"
[ ! -e "$out" ] || fail "$out exists"
options=()
if [ -n "${4:-}" ]; then
	dmg="$(absolute "$4")" || exit 1
	options+=(--dmg "$dmg")
fi
if [ -n "${5:-}" ]; then
	zip="$(absolute "$5")" || exit 1
	options+=(--zip "$zip")
fi
cd "$(dirname "$0")/.." || exit 1
node scripts/contents.ts report "$app" "$out" ${options[@]+"${options[@]}"}
status=$?
[ -f "$out/report.json" ] || exit 1

previous="$(mktemp -d)"
trap 'rm -rf "$previous"' EXIT
if ! run="$(./scripts/previous-contents.sh "$name" "$previous/report")"; then
	echo "::warning title=Pi Roam.app's contents::the last signed build's contents report could not be fetched: no diff"
	echo "No diff: the last signed build's contents report could not be fetched." >"$out/diff.md"
elif [ -z "$run" ]; then
	echo "No diff: no earlier signed build, of any channel, has a contents report." >"$out/diff.md"
elif ! node scripts/contents.ts diff "$previous/report" "$out"; then
	echo "::warning title=Pi Roam.app's contents::the contents report of run $run could not be compared: no diff"
	echo "No diff: the contents report of run $run could not be compared." >"$out/diff.md"
else
	echo "Compared with the signed build of run $run." >>"$out/diff.md"
fi

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat "$out/diff.md" "$out/summary.md" >>"$GITHUB_STEP_SUMMARY"; fi
exit "$status"
