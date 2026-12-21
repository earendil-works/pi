# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/contents.ts's report, its rules and its diff, and scripts/contents.sh with scripts/previous-contents.sh, on a
# small app: the app's executable and Node (copies of /usr/bin/true, Mach-O files the lists pin), build.json and one
# package, checked against a lock of its own (ERNDL-1089). A stand-in `gh` answers from JSON files
# through jq, as gh's --jq does, so previous-contents.sh's own filters run.

# Never the test job's own summary; a repository of the tests' own.
unset GITHUB_STEP_SUMMARY GITHUB_RUN_ID
export GITHUB_REPOSITORY=test/pi
modules=Contents/Resources/runtime/pi-roam/node_modules

# A Pi Roam.app at $1 that passes the report's rules, with package `a` 1.0.0, which the lock holds.
contents_app() {
	local runtime="$1/Contents/Resources/runtime"
	mkdir -p "$1/Contents/MacOS" "$runtime/node/bin" "$runtime/pi-roam/node_modules/a"
	cp /usr/bin/true "$1/Contents/MacOS/Pi Roam"
	cp /usr/bin/true "$runtime/node/bin/node"
	echo '{ "commit": "1111111111111111111111111111111111111111", "node": "v26.13.1" }' >"$runtime/build.json"
	package a 1.0.0 "$1"
	echo '{ "packages": { "node_modules/a": { "version": "1.0.0" } } }' >"$scratch/lock.json"
}

# Package $1 at version $2 in the app at $3 (default: the scratch app): its package.json and an index.js.
package() {
	local folder="${3:-$scratch/Pi Roam.app}/$modules/$1"
	mkdir -p "$folder"
	echo "{ \"name\": \"$(basename "$1")\", \"version\": \"$2\" }" >"$folder/package.json"
	echo 'export const value = 1;' >"$folder/index.js"
}

# What the report of the app at $1 into $2 says, with the scratch lock.
report() {
	node scripts/contents.ts report "$1" "$2" --lock "$scratch/lock.json"
}

# What the report of the fixture app says after `$@` changed it (run in the app's payload's node_modules).
report_after() {
	contents_app "$scratch/Pi Roam.app"
	(cd "$scratch/Pi Roam.app/$modules" && "$@")
	report "$scratch/Pi Roam.app" "$scratch/out"
}

test_an_app_within_its_rules_passes() {
	local said archs
	contents_app "$scratch/Pi Roam.app"
	said="$(expect_success report "$scratch/Pi Roam.app" "$scratch/out")"
	grep -q "0 failures" <<<"$said" || fail "$said"
	grep -q $'^a\ta\t1.0.0\tyes\t2\t' "$scratch/out/packages.tsv" || fail "$(cat "$scratch/out/packages.tsv")"
	grep -q $'^Contents/Resources/runtime/node/bin/node\tmach-o\tnode\t-\t' "$scratch/out/files.tsv" ||
		fail "files.tsv: $(head -5 "$scratch/out/files.tsv")"
	# Each slice by lipo's name for it, in its order.
	archs="$(awk -F'\t' '$1 == "Contents/MacOS/Pi Roam" { print $3 }' "$scratch/out/native.tsv" | tr '\n' ' ')"
	[ "$archs" = "$(lipo -archs /usr/bin/true) " ] || fail "the slices are $archs, lipo says $(lipo -archs /usr/bin/true)"
	for file in files.tsv packages.tsv native.tsv report.json summary.md; do
		[ -s "$scratch/out/$file" ] || fail "no $file"
	done
}

test_native_code_no_list_pins_fails() {
	expect_failure "node_modules/a/tool is native code (mach-o) that no list pins" report_after cp /usr/bin/true a/tool
}

test_an_elf_file_no_list_pins_fails() {
	expect_failure "node_modules/a/prebuilt.so is native code (elf) that no list pins" \
		report_after bash -c 'printf "\177ELF\2\1\1\0\0\0\0\0\0\0\0\0\3\0\267\0" >a/prebuilt.so'
}

test_a_pe_file_no_list_pins_fails() {
	expect_failure "node_modules/a/tool.exe is native code (pe) that no list pins" report_after bash -c \
		'{ printf "MZ"; head -c 58 /dev/zero; printf "\x40\0\0\0PE\0\0\x64\x86"; } >a/tool.exe'
}

test_native_code_lipo_cannot_read_fails_and_the_report_is_written() {
	local said
	# A universal header whose one slice is empty.
	said="$(report_after bash -c '{ printf "\xca\xfe\xba\xbe\0\0\0\1\1\0\0\x0c\0\0\0\0\0\0\0\x40\0\0\0\0\0\0\0\x0e"
		head -c 64 /dev/zero; } >a/empty-slice' 2>&1)" && fail "succeeded: $said"
	grep -qF "node_modules/a/empty-slice is native code (mach-o) that lipo cannot read" <<<"$said" || fail "$said"
	[ -s "$scratch/out/report.json" ] || fail "no report"
}

# A Mach-O header with 2^32-1 load commands of size 0: the code hash falls back to the whole file at once, not after
# walking them all (minutes).
test_a_load_command_of_size_0_does_not_stall_the_code_hash() {
	local said
	contents_app "$scratch/Pi Roam.app"
	{
		printf '\xcf\xfa\xed\xfe\x0c\0\0\x01\0\0\0\0\x02\0\0\0\xff\xff\xff\xff\x50\0\0\0'
		head -c 88 /dev/zero
	} >"$scratch/Pi Roam.app/$modules/a/stall"
	said="$(scripts/bounded 20 node scripts/contents.ts report "$scratch/Pi Roam.app" "$scratch/out" \
		--lock "$scratch/lock.json" 2>&1)" && fail "succeeded: $said"
	grep -qF "node_modules/a/stall is native code (mach-o) that no list pins" <<<"$said" || fail "$said"
	grep -q $'/a/stall\tmach-o\t[^\t]*\t'"$(shasum -a 256 <"$scratch/Pi Roam.app/$modules/a/stall" | cut -c1-64)" \
		"$scratch/out/native.tsv" || fail "$(grep stall "$scratch/out/native.tsv")"
}

# A header of one command, a code signature too short for its fields: its offset would be read from the header's bytes
# after it. The code hash falls back to the whole file.
test_a_load_command_too_short_for_its_fields_is_hashed_whole() {
	contents_app "$scratch/Pi Roam.app"
	{
		printf '\xcf\xfa\xed\xfe\x0c\0\0\x01\0\0\0\0\x02\0\0\0\x01\0\0\0\x18\0\0\0\0\0\0\0\0\0\0\0'
		printf '\x1d\0\0\0\x08\0\0\0\x99\0\0\0\x10\0\0\0\0\0\0\0\0\0\0\0'
		head -c 144 /dev/zero
	} >"$scratch/Pi Roam.app/$modules/a/short"
	report "$scratch/Pi Roam.app" "$scratch/out" >/dev/null 2>&1 || true
	grep -q $'/a/short\tmach-o\t[^\t]*\t'"$(shasum -a 256 <"$scratch/Pi Roam.app/$modules/a/short" | cut -c1-64)" \
		"$scratch/out/native.tsv" || fail "$(grep short "$scratch/out/native.tsv")"
}

test_a_version_the_lock_lacks_is_noted() {
	local said
	said="$(expect_success report_after bash -c "echo '{ \"packages\": {} }' >'$scratch/lock.json'")"
	grep -qF "::notice title=Pi Roam.app's contents::1 third-party packages are at versions lock.json does not hold" \
		<<<"$said" || fail "$said"
	grep -q $'^a\ta\t1.0.0\tno\t' "$scratch/out/packages.tsv" || fail "$(cat "$scratch/out/packages.tsv")"
	grep -qF -- "- a 1.0.0" "$scratch/out/summary.md" || fail "summary.md lists no drift"
}

# The app's text in the report (a version, a link's target) stays on one line, and its JSON, whatever it holds, never
# stops the report.
test_the_apps_text_stays_on_one_line_and_its_json_never_stops_the_report() {
	local said runtime="$scratch/Pi Roam.app/Contents/Resources/runtime"
	contents_app "$scratch/Pi Roam.app"
	echo null >"$runtime/build.json"
	mkdir -p "$runtime/pi-roam/node_modules/b" "$runtime/pi-roam/node_modules/c" "$runtime/pi-roam/node_modules/d"
	printf '%s\n' '{ "name": "b", "version": "1.0.0\tinjected\nrow" }' >"$runtime/pi-roam/node_modules/b/package.json"
	printf '\xef\xbb\xbf{ "name": "c", "version": "2.0.0" }' >"$runtime/pi-roam/node_modules/c/package.json"
	echo '{ "version": ' >"$runtime/pi-roam/node_modules/d/package.json"
	ln -s $'target\n::warning::injected' "$runtime/pi-roam/node_modules/a/link"
	said="$(expect_success report "$scratch/Pi Roam.app" "$scratch/out")"
	! grep -q '^::warning::injected' <<<"$said" || fail "a line of the app's text was printed as a command"
	grep -q '"commit": "-"' "$scratch/out/report.json" || fail "build.json's null gave a commit"
	grep -q $'^b\tb\t1.0.0 injected row\tno\t' "$scratch/out/packages.tsv" || fail "$(cat "$scratch/out/packages.tsv")"
	grep -q $'^c\tc\t2.0.0\t' "$scratch/out/packages.tsv" || fail "c's version after its byte order mark was lost"
	grep -q $'^d\td\t-\t' "$scratch/out/packages.tsv" || fail "d's broken package.json gave a version"
	grep -q $'/a/link\tlink\tthird-party\t-\t0\t[0-7]*\ttarget ::warning::injected$' "$scratch/out/files.tsv" ||
		fail "$(grep link "$scratch/out/files.tsv")"
	[ "$(wc -l <"$scratch/out/packages.tsv")" -eq 5 ] || fail "rows of the app's text: $(cat "$scratch/out/packages.tsv")"
}

test_a_path_with_a_line_break_fails() {
	expect_failure 'a path holds a control character: "Contents/Resources/runtime/pi-roam/node_modules/a/bad\nname"' \
		report_after touch $'a/bad\nname'
	[ "$(grep -c bad "$scratch/out/files.tsv")" = 0 ] || fail "the path got a row"
}

test_scoped_and_nested_packages_have_their_folders_and_components() {
	local packages="$scratch/out/packages.tsv" files="$scratch/out/files.tsv"
	contents_app "$scratch/Pi Roam.app"
	package @s/b 1.0.0
	package @s/b/node_modules/c 2.0.0
	package @earendil-works/x 1.0.0
	echo 'stray' >"$scratch/Pi Roam.app/$modules/@s/stray.js"
	echo 'odd' >"$scratch/Pi Roam.app/$modules/a/node_modules"
	expect_success report "$scratch/Pi Roam.app" "$scratch/out" >/dev/null
	grep -q $'^@s/b\t@s/b\t1.0.0\tno\t2\t' "$packages" || fail "$(cat "$packages")"
	grep -q $'^@s/b/node_modules/c\tc\t2.0.0\tno\t2\t' "$packages" || fail "$(cat "$packages")"
	grep -q $'^@earendil-works/x\t@earendil-works/x\t1.0.0\tworkspace\t' "$packages" || fail "$(cat "$packages")"
	grep -q $'/@s/b/node_modules/c/index.js\tjs\tthird-party\t@s/b/node_modules/c\t' "$files" || fail "nested c's file"
	grep -q $'/@earendil-works/x/index.js\tjs\tearendil\t@earendil-works/x\t' "$files" || fail "x's file"
	grep -q $'/@s/stray.js\tjs\tthird-party\t-\t' "$files" || fail "a file in a scope's folder has a package"
	grep -q $'/a/node_modules\tother\tthird-party\ta\t' "$files" || fail "a file named node_modules is not its package's"
}

# Reports of the fixture app before and after `$@` changed it (run in its node_modules) and their diff; prints what
# the diff printed.
diff_after() {
	contents_app "$scratch/Pi Roam.app"
	report "$scratch/Pi Roam.app" "$scratch/before" >/dev/null 2>&1 || true
	(cd "$scratch/Pi Roam.app/$modules" && "$@")
	report "$scratch/Pi Roam.app" "$scratch/after" >/dev/null 2>&1 || true
	expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after"
}

# Node signed again in between, as each release signs it: new bytes, the same code and identity, so nothing to look at.
test_the_diff_of_the_same_app_signed_again_says_nothing() {
	local said node="$scratch/Pi Roam.app/Contents/Resources/runtime/node/bin/node"
	contents_app "$scratch/Pi Roam.app"
	codesign --force --sign - --identifier node "$node" 2>/dev/null
	report "$scratch/Pi Roam.app" "$scratch/before" >/dev/null
	cp "$node" "$scratch/signed-once"
	codesign --force --sign - --identifier node -r='designated => identifier "node"' "$node" 2>/dev/null
	cmp -s "$scratch/signed-once" "$node" && fail "signing again left the same bytes"
	report "$scratch/Pi Roam.app" "$scratch/after" >/dev/null
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -q "0 warnings" <<<"$said" || fail "$said"
	grep -q "Nothing to look at" "$scratch/after/diff.md" || fail "$(cat "$scratch/after/diff.md")"
	grep -q "0 changed (content or mode); 1 native files only signed again" "$scratch/after/diff.md" ||
		fail "$(cat "$scratch/after/diff.md")"
}

test_the_diff_folds_packages_added_removed_and_at_another_major_version() {
	local said
	contents_app "$scratch/Pi Roam.app"
	package d 1.0.0
	report "$scratch/Pi Roam.app" "$scratch/before" >/dev/null 2>&1 || true
	rm -rf "$scratch/Pi Roam.app/$modules/d"
	package a 2.0.0
	package b 1.0.0
	package c 1.0.0
	report "$scratch/Pi Roam.app" "$scratch/after" >/dev/null 2>&1 || true
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -qF "2 packages added: b 1.0.0, c 1.0.0" <<<"$said" || fail "$said"
	grep -qF "1 packages removed: d 1.0.0" <<<"$said" || fail "$said"
	grep -qF "1 packages at another major version: a 1.0.0 → 2.0.0" <<<"$said" || fail "$said"
}

test_the_diff_warns_on_a_component_past_its_thresholds_only() {
	local said
	# An existing file grows: the fixture's few files would move the file count past its 5 % otherwise.
	said="$(diff_after bash -c 'head -c 500000 /dev/urandom >a/index.js')"
	grep -q "0 warnings" <<<"$said" || fail "warned on 0.5 MB: $said"
	rm -rf "$scratch/Pi Roam.app" "$scratch/before" "$scratch/after"
	said="$(diff_after bash -c 'head -c 2000000 /dev/urandom >a/index.js')"
	grep -qF "third-party changed by +2.00 MB and +0 files" <<<"$said" || fail "$said"
}

test_the_diff_puts_native_code_first() {
	local said
	said="$(diff_after bash -c 'head -c 2000000 /dev/urandom >a/two.bin; cp /usr/bin/true a/tool
		mkdir b; echo "{ \"version\": \"1.0.0\" }" >b/package.json')"
	[[ "$(grep -m1 '^::warning' <<<"$said")" == *"native code added: node_modules/a/tool"* ]] || fail "$said"
}

test_the_diff_warns_on_new_native_code_or_wasm_at_the_same_version() {
	local said
	contents_app "$scratch/Pi Roam.app"
	cp /usr/bin/true "$scratch/Pi Roam.app/$modules/a/tool"
	printf '\0asm\1\0\0\0' >"$scratch/Pi Roam.app/$modules/a/engine.wasm"
	report "$scratch/Pi Roam.app" "$scratch/before" >/dev/null 2>&1 || true
	cp /usr/bin/false "$scratch/Pi Roam.app/$modules/a/tool"
	printf '\0asm\1\0\0\0\0' >"$scratch/Pi Roam.app/$modules/a/engine.wasm"
	report "$scratch/Pi Roam.app" "$scratch/after" >/dev/null 2>&1 || true
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -qF "native code changed in a package at the same version: node_modules/a/tool" <<<"$said" || fail "$said"
	grep -qF "wasm changed in a package at the same version: node_modules/a/engine.wasm" <<<"$said" || fail "$said"
}

test_the_diff_warns_on_wasm_added() {
	local said
	said="$(diff_after bash -c "printf '\\0asm\\1\\0\\0\\0' >a/engine.wasm")"
	grep -qF "wasm added: node_modules/a/engine.wasm" <<<"$said" || fail "$said"
}

test_the_diff_warns_on_a_signature_of_another_identity_or_entitlement() {
	local said arch node="$scratch/Pi Roam.app/Contents/Resources/runtime/node/bin/node"
	arch="$(lipo -archs /usr/bin/true | cut -d' ' -f1)"
	# Entitlements allowing V8's JIT, or not: the value $1.
	plist() {
		cat <<-PLIST
			<?xml version="1.0" encoding="UTF-8"?>
			<plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><$1/></dict></plist>
		PLIST
	}
	plist false >"$scratch/off.plist"
	plist true >"$scratch/on.plist"
	contents_app "$scratch/Pi Roam.app"
	codesign --force --sign - --identifier node --entitlements "$scratch/off.plist" "$node" 2>/dev/null
	report "$scratch/Pi Roam.app" "$scratch/before" >/dev/null
	codesign --force --sign - --identifier other --entitlements "$scratch/on.plist" "$node" 2>/dev/null
	report "$scratch/Pi Roam.app" "$scratch/after" >/dev/null
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -qF "runtime/node/bin/node ($arch)'s signature changed: identifier node → other;" <<<"$said" || fail "$said"
	grep -qF "entitlements com.apple.security.cs.allow-jit=false → com.apple.security.cs.allow-jit=true" \
		<<<"$said" || fail "$said"
}

test_the_diff_warns_on_new_drift_only() {
	local said
	said="$(diff_after bash -c "echo '{ \"packages\": {} }' >'$scratch/lock.json'")"
	grep -qF "1 packages newly at versions the lock does not hold: a 1.0.0" <<<"$said" || fail "$said"
	said="$(expect_success node scripts/contents.ts diff "$scratch/after" "$scratch/after")"
	grep -q "0 warnings" <<<"$said" || fail "drift already there warned: $said"
}

test_the_diff_refuses_reports_not_of_its_shape() {
	local row
	contents_app "$scratch/Pi Roam.app"
	report "$scratch/Pi Roam.app" "$scratch/before" >/dev/null
	report "$scratch/Pi Roam.app" "$scratch/after" >/dev/null
	cp -R "$scratch/before" "$scratch/good"
	sed -i '' 's/"format": 2/"format": 1/' "$scratch/before/report.json"
	expect_failure "report.json is not a report of format 2" \
		node scripts/contents.ts diff "$scratch/before" "$scratch/after"
	rm -rf "$scratch/before" && cp -R "$scratch/good" "$scratch/before"
	row="$(sed -n 2p "$scratch/before/packages.tsv")"
	printf '%s\textra\n' "$row" >>"$scratch/before/packages.tsv"
	expect_failure "packages.tsv: line 3 is not a row of it" \
		node scripts/contents.ts diff "$scratch/before" "$scratch/after"
	rm -rf "$scratch/before" && cp -R "$scratch/good" "$scratch/before"
	row="$(tail -1 "$scratch/before/files.tsv")"
	printf '%s\n' "$row" >>"$scratch/before/files.tsv"
	expect_failure "repeats a row" node scripts/contents.ts diff "$scratch/before" "$scratch/after"
}

# A `gh` first on the PATH that answers the API from $scratch/gh/<name>.json through jq, logs each call to
# $scratch/gh/calls and downloads run N's report from $scratch/gh/report-N. Every call fails while $scratch/gh/down
# exists, a call answered from <name>.json while $scratch/gh/down-<name> does. This run is 9, started at
# 2026-12-10T10:00:00Z. The runs, as the API lists them for each workflow file and event:
#   pi-roam-mac-release.yml, schedule:           8 (started after this run), 5 (with a report of each name)
#   pi-roam-mac-release.yml, workflow_dispatch:  7 (a push, listed anyway), 2 (signed nothing: a `Pi-contents-build`
#                                                report alone), 4 (another branch), 6 (its report expired)
#   p4-mac-release.yml (the file's former name), schedule: none
#   p4-mac-release.yml, workflow_dispatch:       3 (with a `Pi-contents` report, newer than 5: the runs of both files
#                                                and events are taken newest first)
stand_in_gh() {
	local data="$scratch/gh"
	mkdir -p "$scratch/bin" "$data"
	# The runs listed for $1, the event or `former-<event>` for the former file name: each run's id, event, branch and
	# start, four values a run.
	runs() {
		local event="$1" listed=()
		shift
		while [ $# -gt 0 ]; do
			listed+=("$(printf '{ "id": %s, "event": "%s", "head_branch": "%s", "conclusion": "success", "created_at": "%s" }' \
				"$1" "$2" "$3" "$4")")
			shift 4
		done
		(
			IFS=,
			echo "{ \"workflow_runs\": [ ${listed[*]} ] }"
		) >"$data/runs-$event.json"
	}
	runs schedule 8 schedule main 2026-12-10T11:00:00Z 5 schedule main 2026-12-08T03:30:00Z
	runs workflow_dispatch 7 push main 2026-12-09T20:00:00Z 2 workflow_dispatch main 2026-12-09T19:00:00Z \
		4 workflow_dispatch other 2026-12-09T13:00:00Z 6 workflow_dispatch main 2026-12-09T12:00:00Z
	echo '{ "workflow_runs": [] }' >"$data/runs-former-schedule.json"
	runs former-workflow_dispatch 3 workflow_dispatch main 2026-12-09T09:00:00Z
	echo '{ "created_at": "2026-12-10T10:00:00Z" }' >"$data/run-9.json"
	for id in 8 7 4 3; do
		echo '{ "artifacts": [ { "name": "Pi-contents", "expired": false } ] }' >"$data/artifacts-$id.json"
	done
	echo '{ "artifacts": [ { "name": "Pi-contents", "expired": false },
		{ "name": "Pi-contents-build", "expired": false } ] }' >"$data/artifacts-5.json"
	echo '{ "artifacts": [ { "name": "Pi-contents", "expired": true } ] }' >"$data/artifacts-6.json"
	echo '{ "artifacts": [ { "name": "Pi-contents-build", "expired": false } ] }' >"$data/artifacts-2.json"
	contents_app "$scratch/Pi Roam.app"
	report "$scratch/Pi Roam.app" "$data/report-3" >/dev/null
	cp -R "$data/report-3" "$data/report-5"
	cat >"$scratch/bin/gh" <<-GH
		#!/bin/bash
		set -euo pipefail
		data="$data"
		echo "\$*" >>"\$data/calls"
		[ ! -e "\$data/down" ] || { echo "gh: down" >&2; exit 1; }
		if [ "\$1 \$2" = "run download" ]; then cp -R "\$data/report-\$3" "\${@: -1}"; exit 0; fi
		url="" expression="."
		while [ \$# -gt 0 ]; do
			case "\$1" in
				api | --paginate) ;;
				--jq) expression="\$2"; shift ;;
				*) url="\$1" ;;
			esac
			shift
		done
		case "\$url" in
			*/workflows/pi-roam-mac-release.yml/runs\?*event=schedule*) file=runs-schedule ;;
			*/workflows/pi-roam-mac-release.yml/runs\?*event=workflow_dispatch*) file=runs-workflow_dispatch ;;
			*/workflows/p4-mac-release.yml/runs\?*event=schedule*) file=runs-former-schedule ;;
			*/workflows/p4-mac-release.yml/runs\?*event=workflow_dispatch*) file=runs-former-workflow_dispatch ;;
			*/actions/runs/*/artifacts*) id="\${url#*/actions/runs/}"; file="artifacts-\${id%%/*}" ;;
			*/actions/runs/*) file="run-\${url##*/}" ;;
			*) echo "gh: unexpected \$url" >&2; exit 1 ;;
		esac
		[ ! -e "\$data/down-\$file" ] || { echo "gh: down" >&2; exit 1; }
		jq -r "\$expression" "\$data/\$file.json"
	GH
	chmod +x "$scratch/bin/gh"
}

test_the_previous_report_is_the_newest_signed_run_on_main_before_this_one_with_one() {
	stand_in_gh
	[ "$(PATH="$scratch/bin:$PATH" GITHUB_RUN_ID=9 scripts/previous-contents.sh Pi-contents "$scratch/previous")" = 3 ] ||
		fail "did not pick run 3: $(cat "$scratch/gh/calls")"
	[ -f "$scratch/previous/report.json" ] || fail "did not download run 3's report"
	grep -q "runs?branch=main&status=success&event=schedule&created=" "$scratch/gh/calls" ||
		fail "$(cat "$scratch/gh/calls")"
	! grep -qE "runs/(8|7|4)/artifacts" "$scratch/gh/calls" || fail "asked a run it must skip: $(cat "$scratch/gh/calls")"
}

# build-app's report is compared with build-app's of a signed run: run 3 has only verify's, run 2 signed nothing.
test_the_previous_report_is_one_of_the_same_name_of_a_signed_run() {
	stand_in_gh
	local found
	found="$(PATH="$scratch/bin:$PATH" GITHUB_RUN_ID=9 scripts/previous-contents.sh Pi-contents-build "$scratch/previous")"
	[ "$found" = 5 ] || fail "did not pick run 5: $(cat "$scratch/gh/calls")"
}

test_a_failed_query_for_one_file_or_event_fails_the_lookup() {
	local query
	for query in runs-schedule runs-former-workflow_dispatch; do
		stand_in_gh
		touch "$scratch/gh/down-$query"
		PATH="$scratch/bin:$PATH" GITHUB_RUN_ID=9 scripts/previous-contents.sh Pi-contents "$scratch/previous" \
			>/dev/null 2>&1 && fail "the lookup went on without $query"
		rm -rf "$scratch/gh" "$scratch/previous"
	done
	true
}

test_contents_sh_diffs_and_summarizes_even_when_a_rule_failed() {
	local said
	stand_in_gh
	cp /usr/bin/true "$scratch/Pi Roam.app/$modules/a/tool"
	: >"$scratch/summary.md"
	said="$(PATH="$scratch/bin:$PATH" GITHUB_STEP_SUMMARY="$scratch/summary.md" GITHUB_RUN_ID=9 \
		scripts/contents.sh "$scratch/Pi Roam.app" "$scratch/out" Pi-contents 2>&1)" && fail "succeeded: $said"
	grep -qF "that no list pins" "$scratch/summary.md" || fail "the summary lacks the report"
	grep -qF "Compared with the signed build of run 3." "$scratch/summary.md" || fail "the summary lacks the diff"
	grep -qF "native code added: node_modules/a/tool" <<<"$said" || fail "$said"
}

test_contents_sh_without_a_previous_report_says_so() {
	stand_in_gh
	local file
	for file in "$scratch/gh/runs-"*.json; do echo '{ "workflow_runs": [] }' >"$file"; done
	PATH="$scratch/bin:$PATH" scripts/contents.sh "$scratch/Pi Roam.app" "$scratch/out" Pi-contents >/dev/null 2>&1 ||
		fail "a report within the rules failed"
	grep -qF "no earlier signed build, of any channel, has a contents report" "$scratch/out/diff.md" ||
		fail "$(cat "$scratch/out/diff.md")"
}

test_contents_sh_keeps_the_reports_status_when_the_fetch_fails() {
	local said
	stand_in_gh
	touch "$scratch/gh/down"
	said="$(PATH="$scratch/bin:$PATH" scripts/contents.sh "$scratch/Pi Roam.app" "$scratch/out" Pi-contents 2>&1)" ||
		fail "a failed fetch failed the report: $said"
	grep -qF "the last signed build's contents report could not be fetched" <<<"$said" || fail "$said"
	cp /usr/bin/true "$scratch/Pi Roam.app/$modules/a/tool"
	PATH="$scratch/bin:$PATH" scripts/contents.sh "$scratch/Pi Roam.app" "$scratch/out2" Pi-contents >/dev/null 2>&1 &&
		fail "a failed rule passed when the fetch failed"
	true
}

test_contents_sh_refuses_an_output_it_cannot_make() {
	contents_app "$scratch/Pi Roam.app"
	expect_failure "$scratch/missing is not a folder" \
		scripts/contents.sh "$scratch/Pi Roam.app" "$scratch/missing/out" Pi-contents
	mkdir "$scratch/out"
	echo kept >"$scratch/out/diff.md"
	expect_failure "/out exists" scripts/contents.sh "$scratch/Pi Roam.app" "$scratch/out" Pi-contents
	[ "$(cat "$scratch/out/diff.md")" = kept ] || fail "an existing output was written to"
}
