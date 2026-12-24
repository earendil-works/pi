# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/contents.sh on a small app (build.json, the app's executable, two packages) against a stand-in of dl's channel
# and a stand-in `gh` that hands out the report of the run the channel names: the report lists files, packages and
# code; its diff says what changed since that run's report, or why there is none (no build on the channel, no report
# kept, a report of another format).

unset GITHUB_STEP_SUMMARY
modules=Contents/Resources/runtime/pi-roam/node_modules

# A Pi Roam Dev.app at $1 with package `a` at version $2 and package `@s/b` 1.0.0.
contents_app() {
	local runtime="$1/Contents/Resources/runtime"
	mkdir -p "$1/Contents/MacOS" "$runtime"
	cp /usr/bin/true "$1/Contents/MacOS/Pi Roam Dev"
	echo '{ "commit": "1111111111111111111111111111111111111111" }' >"$runtime/build.json"
	package "$1" a "$2"
	package "$1" @s/b 1.0.0
}

# Package $2 at version $3 in the app at $1: its package.json and an index.js.
package() {
	mkdir -p "$1/$modules/$2"
	echo "{ \"name\": \"$2\", \"version\": \"$3\" }" >"$1/$modules/$2/package.json"
	echo 'export const value = 1;' >"$1/$modules/$2/index.js"
}

# The channel answers run $1 (none: no build yet); `gh run download` hands out $scratch/reports/<run>, if there.
channel() {
	stand_in_dl
	mkdir -p "$scratch/dl/pi-roam-mac-dev"
	if [ -n "$1" ]; then echo "{ \"run\": $1 }" >"$scratch/dl/pi-roam-mac-dev/nightly"; fi
	mkdir -p "$scratch/bin"
	cat >"$scratch/bin/gh" <<-GH
		#!/bin/bash
		# gh run download <run> --repo <repository> --name Pi-contents --dir <folder>
		[ -d "$scratch/reports/\$3" ] || exit 1
		cp -R "$scratch/reports/\$3" "\$9"
	GH
	chmod +x "$scratch/bin/gh"
}

# contents.sh on the app at $1 into $2.
report() {
	PATH="$scratch/bin:$PATH" scripts/contents.sh "$1" /usr/bin/true "$dl/pi-roam-mac-dev/nightly" "$2"
}

test_a_report_lists_files_packages_and_code() {
	channel ""
	contents_app "$scratch/Pi Roam Dev.app" 1.0.0
	expect_success report "$scratch/Pi Roam Dev.app" "$scratch/out" >/dev/null
	grep -q $'^Contents/Resources/runtime/build.json\t[0-9]*\t644\t[0-9a-f]\\{64\\}$' "$scratch/out/files.tsv" ||
		fail "files.tsv: $(cat "$scratch/out/files.tsv")"
	[ "$(tail -n +2 "$scratch/out/packages.tsv")" = $'@s/b\t@s/b\t1.0.0\na\ta\t1.0.0' ] ||
		fail "packages.tsv: $(cat "$scratch/out/packages.tsv")"
	grep -q $'^\\.\t' "$scratch/out/code.tsv" || fail "code.tsv: $(cat "$scratch/out/code.tsv")"
	grep -qF "No diff: $dl/pi-roam-mac-dev/nightly has no build yet." "$scratch/out/summary.md" ||
		fail "summary.md: $(cat "$scratch/out/summary.md")"
}

test_the_diff_says_what_changed_since_the_run_that_published_the_channels_build() {
	channel 7
	contents_app "$scratch/before.app" 1.0.0
	expect_success report "$scratch/before.app" "$scratch/reports/7" >/dev/null
	contents_app "$scratch/Pi Roam Dev.app" 2.0.0
	echo new >"$scratch/Pi Roam Dev.app/Contents/Resources/new.txt"
	expect_success report "$scratch/Pi Roam Dev.app" "$scratch/out" >/dev/null
	for line in "### Changes since run 7" $'- before: a\t1.0.0' $'- now: a\t2.0.0' "Files added: 1, removed: 0."; do
		grep -qxF -- "$line" "$scratch/out/summary.md" || fail "not \"$line\": $(cat "$scratch/out/summary.md")"
	done
}

test_a_run_that_kept_no_report_gives_no_diff() {
	channel 8
	contents_app "$scratch/Pi Roam Dev.app" 1.0.0
	expect_success report "$scratch/Pi Roam Dev.app" "$scratch/out" >/dev/null
	grep -qF "No diff: run 8, which published" "$scratch/out/summary.md" || fail "$(cat "$scratch/out/summary.md")"
}

test_a_report_of_another_format_gives_no_diff() {
	channel 9
	mkdir -p "$scratch/reports/9"
	printf 'path\tkind\tsize\n' >"$scratch/reports/9/files.tsv"
	contents_app "$scratch/Pi Roam Dev.app" 1.0.0
	expect_success report "$scratch/Pi Roam Dev.app" "$scratch/out" >/dev/null
	grep -qF "No diff: run 9's report has another format." "$scratch/out/summary.md" ||
		fail "$(cat "$scratch/out/summary.md")"
}

# Refused before anything is read or asked: no app and no channel needed.
test_an_output_folder_that_exists_fails() {
	mkdir "$scratch/out"
	expect_failure "out exists" scripts/contents.sh "$scratch" /usr/bin/true http://127.0.0.1:1/x "$scratch/out"
}
