#!/bin/bash
# The contents report of a signed Pi Roam.app (ERNDL-1089): what it holds, file by file, and what changed since the
# channel's current build. It describes; signing decides what ships (scripts/sign-app.sh). The baseline is the report of
# the run that published that build, which the channel names (`run` in its JSON); a channel with no build yet, or that
# run's report expired, gives a report without a diff.
#
#   files.tsv      every file and link of the bundle: path, size, mode, sha256 (a link: its target)
#   packages.tsv   every package of the payload's node_modules: folder, name, version
#   code.tsv       the code sign-app.sh signs: path, architectures, identifier, team, entitlements
#   summary.md     the totals and each part's, the DMG's size, the code, and the diff
#
#   GH_TOKEN=<token with actions: read> ./scripts/contents.sh <Pi Roam.app> <Pi-Roam.dmg> <channel URL> <out>
set -euo pipefail
unset CDPATH
[ $# = 4 ] || {
	echo "usage: contents.sh <Pi Roam.app> <Pi-Roam.dmg> <channel URL> <out>" >&2
	exit 1
}
app="$(cd "$1" && pwd -P)"
dmg_bytes="$(stat -f %z "$2")"
channel="$3"
[ ! -e "$4" ] || {
	echo "contents: $4 exists" >&2
	exit 1
}
mkdir -p "$4"
out="$(cd "$4" && pwd -P)"
cd "$(dirname "$0")/.."
runtime=Contents/Resources/runtime
modules="$runtime/pi-roam/node_modules"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
(cd "$app" && find . -type f -print0 | LC_ALL=C sort -z) >"$work/files"
(cd "$app" && xargs -0 stat -f '%N%t%z%t%Lp' <"$work/files") >"$work/stats"
(cd "$app" && xargs -0 shasum -a 256 <"$work/files" | cut -c1-64) >"$work/hashes"
{
	printf 'path\tsize\tmode\tsha256\n'
	{
		paste "$work/stats" "$work/hashes" | sed 's|^\./||'
		(cd "$app" && find . -type l | sed 's|^\./||') | while read -r path; do
			printf '%s\t0\tlink\t%s\n' "$path" "$(readlink "$app/$path")"
		done
	} | LC_ALL=C sort
} >"$out/files.tsv"

# A package's own package.json sits right in its folder: its last part, or its last two for a scoped name.
{
	printf 'folder\tname\tversion\n'
	(cd "$app/$modules" && find . -name package.json | sed 's|^\./||' |
		grep -E '^(.*/node_modules/)?(@[^/]+/)?[^/@][^/]*/package\.json$' | tr '\n' '\0' |
		xargs -0 jq -r '[input_filename, (.name // "-"), (.version // "-")] | @tsv') |
		sed $'s|/package.json\t|\t|' | LC_ALL=C sort
} >"$out/packages.tsv"

{
	printf 'path\tarchitectures\tidentifier\tteam\tentitlements\n'
	{
		echo .
		grep -v -e '^#' -e '^$' scripts/pins/sparkle-code.txt | sed 's|^|Contents/Frameworks/Sparkle.framework/|'
		grep -v -e '^#' -e '^$' scripts/pins/payload-code.txt | cut -f1 | sed "s|^|$runtime/|"
	} | while read -r path; do
		details="$(codesign -dv "$app/$path" 2>&1 || true)"
		entitlements="$(codesign -d --entitlements - --xml "$app/$path" 2>/dev/null |
			plutil -convert json -o - - 2>/dev/null | jq -r 'keys | join(",")' 2>/dev/null || true)"
		printf '%s\t%s\t%s\t%s\t%s\n' "$path" \
			"$(lipo -archs "$(sed -n 's/^Executable=//p' <<<"$details")" 2>/dev/null || echo -)" \
			"$(sed -n 's/^Identifier=//p' <<<"$details")" "$(sed -n 's/^TeamIdentifier=//p' <<<"$details")" \
			"${entitlements:--}"
	done
} >"$out/code.tsv"

# The parts the summary and the diff count apart, by path.
part_of() {
	awk -F '\t' -v runtime="$runtime/" -v modules="$modules/" 'NR > 1 {
		part = "app"
		if (index($1, "Contents/Frameworks/Sparkle.framework/") == 1) part = "sparkle"
		else if (index($1, runtime "node/") == 1) part = "node"
		else if (index($1, modules "@earendil-works/pi-env/bin/") == 1) part = "daemons"
		else if (index($1, modules "@earendil-works/") == 1) part = "earendil"
		else if (index($1, modules) == 1) part = "third-party"
		else if (index($1, runtime) == 1) part = "runtime"
		files[part]++; bytes[part] += $2; total += $2; count++
	} END {
		for (part in files) printf "%s\t%d\t%d\n", part, files[part], bytes[part]
		printf "total\t%d\t%d\n", count, total
	}' "$1" | LC_ALL=C sort
}
mb() { awk -v b="$1" 'BEGIN { printf "%.2f MB", b / 1e6 }'; }

{
	echo "## Pi Roam.app $(plutil -extract commit raw -o - "$app/$runtime/build.json")"
	echo
	echo "Pi-Roam.dmg: $(mb "$dmg_bytes")."
	echo
	echo "| Part | Files | Size |"
	echo "| -- | --: | --: |"
	part_of "$out/files.tsv" | while IFS=$'\t' read -r part files bytes; do echo "| $part | $files | $(mb "$bytes") |"; done
	echo
	echo "| Code | Architectures | Identifier | Team | Entitlements |"
	echo "| -- | -- | -- | -- | -- |"
	tail -n +2 "$out/code.tsv" | while IFS=$'\t' read -r path archs identifier team entitlements; do
		echo "| $path | $archs | $identifier | $team | $entitlements |"
	done
} >"$out/summary.md"

# The diff against the report of the run that published the channel's current build.
run="$(curl -fsS --max-time 30 "$channel" | jq -r '.run // empty' 2>/dev/null || true)"
# The lines only in the report before ($1 = 23) or only now (13), of fields $3 of table $2.
changes() {
	comm -"$1" <(tail -n +2 "$work/before/$2" | cut -f"$3" | LC_ALL=C sort) \
		<(tail -n +2 "$out/$2" | cut -f"$3" | LC_ALL=C sort)
}
{
	echo
	if [ -z "$run" ]; then
		echo "No diff: $channel has no build yet."
	elif ! gh run download "$run" --repo "${GITHUB_REPOSITORY:-earendil-works/pi}" --name Pi-contents \
		--dir "$work/before" >/dev/null 2>&1; then
		echo "No diff: run $run, which published $channel's build, keeps no report."
	elif ! cmp -s <(head -1 "$work/before/files.tsv") <(head -1 "$out/files.tsv") ||
		! cmp -s <(head -1 "$work/before/code.tsv" 2>/dev/null) <(head -1 "$out/code.tsv"); then
		echo "No diff: run $run's report has another format."
	else
		echo "### Changes since run $run"
		echo
		echo "| Part | Files before | Files now | Size before | Size now |"
		echo "| -- | --: | --: | --: | --: |"
		join -t $'\t' -a 1 -a 2 -e 0 -o 0,1.2,2.2,1.3,2.3 <(part_of "$work/before/files.tsv") \
			<(part_of "$out/files.tsv") | while IFS=$'\t' read -r part was now was_bytes bytes; do
				echo "| $part | $was | $now | $(mb "$was_bytes") | $(mb "$bytes") |"
			done
		echo
		echo "Packages before and now, where they differ:"
		changes 23 packages.tsv 1,3 | sed 's/^/- before: /'
		changes 13 packages.tsv 1,3 | sed 's/^/- now: /'
		echo
		echo "Code whose architectures, identifier, team or entitlements differ:"
		changes 13 code.tsv 1-5 | sed 's/^/- /'
		echo
		echo "Files added: $(changes 13 files.tsv 1 | wc -l | tr -d ' '), removed: $(changes 23 files.tsv 1 | wc -l |
			tr -d ' ')."
	fi
} >>"$out/summary.md"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat "$out/summary.md" >>"$GITHUB_STEP_SUMMARY"; fi
echo "contents: $(tail -1 < <(part_of "$out/files.tsv") | cut -f2) files in $out"
