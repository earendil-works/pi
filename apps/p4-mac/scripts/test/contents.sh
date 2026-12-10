# scripts/contents.ts's report, its rules and its diff, and scripts/contents.sh with scripts/previous-contents.sh, on a
# small app: the app's executable and Node (copies of /usr/bin/true, Mach-O files the lists pin), build.json and one
# package, checked against a budget and a lock of their own (ERNDL-1089). A stand-in `gh` answers from JSON files
# through jq, as gh's --jq does, so previous-contents.sh's own filters run.

# Never the test job's own summary; a repository of the tests' own.
unset GITHUB_STEP_SUMMARY GITHUB_RUN_ID
export GITHUB_REPOSITORY=test/pi
modules=Contents/Resources/runtime/p4/node_modules

# A Pi.app at $1 that passes the report's rules, with package `a` 1.0.0, which the lock holds, and a doc quoting AWS's
# example key; budgets roomy for it.
contents_app() {
	local runtime="$1/Contents/Resources/runtime"
	mkdir -p "$1/Contents/MacOS" "$runtime/node/bin" "$runtime/p4/node_modules/a"
	cp /usr/bin/true "$1/Contents/MacOS/Pi"
	cp /usr/bin/true "$runtime/node/bin/node"
	echo '{ "commit": "1111111111111111111111111111111111111111", "node": "v26.13.1" }' >"$runtime/build.json"
	package a 1.0.0 "$1"
	echo 'Use a key like AKIAIOSFODNN7EXAMPLE.' >"$runtime/p4/node_modules/a/README.md"
	budget 100 1000
	echo '{ "packages": { "node_modules/a": { "version": "1.0.0" } } }' >"$scratch/lock.json"
}

# Package $1 at version $2 in the app at $3 (default: the scratch app): its package.json and an index.js.
package() {
	local folder="${3:-$scratch/Pi.app}/$modules/$1"
	mkdir -p "$folder"
	echo "{ \"name\": \"$(basename "$1")\", \"version\": \"$2\" }" >"$folder/package.json"
	echo 'export const value = 1;' >"$folder/index.js"
}

# A budget of $1 megabytes in $2 files for every component and the total.
budget() {
	local name
	: >"$scratch/budget.txt"
	for name in app sparkle runtime node daemons p4 earendil third-party total; do
		echo "$name $1 $2" >>"$scratch/budget.txt"
	done
}

# What the report of the app at $1 into $2 says, with the scratch budget and lock.
report() {
	node scripts/contents.ts report "$1" "$2" --budget "$scratch/budget.txt" --lock "$scratch/lock.json"
}

# What the report of the fixture app says after `$@` changed it (run in the app's payload's node_modules).
report_after() {
	contents_app "$scratch/Pi.app"
	(cd "$scratch/Pi.app/$modules" && "$@")
	report "$scratch/Pi.app" "$scratch/out"
}

# 48 random characters of a token's alphabet.
random_token() {
	head -c 256 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 48
}

test_an_app_within_its_rules_passes() {
	local said archs
	contents_app "$scratch/Pi.app"
	said="$(expect_success report "$scratch/Pi.app" "$scratch/out")"
	grep -q "0 failures" <<<"$said" || fail "$said"
	grep -q $'^a\ta\t1.0.0\tyes\t3\t' "$scratch/out/packages.tsv" || fail "packages.tsv: $(cat "$scratch/out/packages.tsv")"
	grep -q $'^Contents/Resources/runtime/node/bin/node\tmach-o\tnode\t-\t' "$scratch/out/files.tsv" ||
		fail "files.tsv: $(head -5 "$scratch/out/files.tsv")"
	# Each slice by lipo's name for it, in its order.
	archs="$(awk -F'\t' '$1 == "Contents/MacOS/Pi" { print $3 }' "$scratch/out/native.tsv" | tr '\n' ' ')"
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

test_native_code_that_cannot_be_parsed_fails_and_the_report_is_written() {
	local said
	said="$(report_after bash -c 'printf "\177ELF\2" >a/short.so
		{ printf "\xca\xfe\xba\xbe\0\0\0\1\1\0\0\x0c\0\0\0\0\0\0\0\x40\0\0\0\0\0\0\0\x0e"; head -c 64 /dev/zero; } >a/empty-slice' 2>&1)" &&
		fail "succeeded: $said"
	grep -qF "node_modules/a/short.so is native code (elf) that cannot be parsed" <<<"$said" || fail "$said"
	grep -qF "node_modules/a/empty-slice is native code (mach-o) that cannot be parsed" <<<"$said" || fail "$said"
	[ -s "$scratch/out/report.json" ] || fail "no report"
}

test_a_private_key_fails_without_printing_it() {
	local body said
	body="$(random_token)"
	said="$(report_after bash -c "printf -- '-----BEGIN PRIVATE KEY-----\n$body\n' >a/key.pem" 2>&1)" &&
		fail "succeeded: $said"
	grep -qF "node_modules/a/key.pem holds text shaped like a private key" <<<"$said" || fail "$said"
	! grep -qF "$body" <<<"$said" || fail "the key was printed"
	! grep -rqF "$body" "$scratch/out" || fail "the key was written"
}

test_a_private_key_in_json_or_pgp_fails() {
	local body
	body="$(random_token)"
	expect_failure "node_modules/a/service.json holds text shaped like a private key" \
		report_after bash -c "printf '{ \"private_key\": \"-----BEGIN PRIVATE KEY-----\\\\n$body\\\\n\" }' >a/service.json"
	rm -rf "$scratch/Pi.app" "$scratch/out"
	expect_failure "node_modules/a/key.asc holds text shaped like a private key" \
		report_after bash -c "printf -- '-----BEGIN PGP PRIVATE KEY BLOCK-----\n\n$body\n' >a/key.asc"
}

test_tokens_fail() {
	local token kind
	for token in "ghp_$(random_token)" "sk-ant-oat01-$(random_token)" "sk-ant-api03-$(random_token)$(random_token)"; do
		case "$token" in ghp_*) kind="a GitHub token" ;; *) kind="an Anthropic key or token" ;; esac
		rm -rf "$scratch/Pi.app" "$scratch/out"
		expect_failure "node_modules/a/config.js holds text shaped like $kind" \
			report_after bash -c "echo 'const token = \"$token\";' >a/config.js"
	done
}

test_a_certificate_a_placeholder_and_an_example_env_pass() {
	local said
	said="$(expect_success report_after bash -c "
		printf -- '-----BEGIN CERTIFICATE-----\n$(random_token)\n' >a/ca-bundle.pem
		echo 'export GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' >a/README.md
		echo 'TOKEN=' >a/.env.example
		printf 'slides' >a/presentation.key")"
	grep -q "0 failures" <<<"$said" || fail "$said"
}

test_a_credential_file_fails() {
	expect_failure "node_modules/a/.npmrc is named like a credential store" report_after touch a/.npmrc
}

test_a_component_over_its_budget_fails() {
	expect_failure "third-party is 0.00 MB in 3 files, over its budget of 1.00 MB in 2 files" \
		report_after bash -c "sed -i '' 's/^third-party .*/third-party 1 2/' '$scratch/budget.txt'"
}

test_a_budget_without_every_component_fails() {
	expect_failure "no budget for app, sparkle" report_after bash -c "echo 'total 1 100' >'$scratch/budget.txt'"
}

test_a_version_the_lock_lacks_is_noted() {
	local said
	said="$(expect_success report_after bash -c "echo '{ \"packages\": {} }' >'$scratch/lock.json'")"
	grep -qF "::notice title=Pi.app's contents::1 third-party packages are at versions lock.json does not hold" <<<"$said" ||
		fail "$said"
	grep -q $'^a\ta\t1.0.0\tno\t' "$scratch/out/packages.tsv" || fail "packages.tsv: $(cat "$scratch/out/packages.tsv")"
	grep -qF -- "- a 1.0.0" "$scratch/out/summary.md" || fail "summary.md lists no drift"
}

# build.json's other fields, a package.json's version and a link's target are the app's text: none reaches the report.
test_no_text_of_the_app_reaches_the_report() {
	local said runtime="$scratch/Pi.app/Contents/Resources/runtime"
	contents_app "$scratch/Pi.app"
	echo '{ "commit": "LEAKMARKER-commit", "node": "v26.13.1", "note": "LEAKMARKER-note" }' >"$runtime/build.json"
	mkdir -p "$runtime/p4/node_modules/b" "$runtime/p4/node_modules/c"
	echo '{ "name": "b", "version": "LEAKMARKER\t1" }' >"$runtime/p4/node_modules/b/package.json"
	printf '\xef\xbb\xbf{ "name": "c", "version": "2.0.0" }' >"$runtime/p4/node_modules/c/package.json"
	ln -s $'LEAKMARKER\nrow' "$runtime/p4/node_modules/a/link"
	said="$(report "$scratch/Pi.app" "$scratch/out" 2>&1)" && fail "succeeded: $said"
	grep -qF "node_modules/a/link is a link whose target holds a tab or a line break" <<<"$said" || fail "$said"
	! grep -rqF LEAKMARKER "$scratch/out" || fail "the app's text reached: $(grep -rlF LEAKMARKER "$scratch/out")"
	! grep -qF LEAKMARKER <<<"$said" || fail "the app's text was printed"
	grep -q '"commit": "-"' "$scratch/out/report.json" || fail "the commit was kept"
	grep -q $'^b\tb\t-\t' "$scratch/out/packages.tsv" || fail "b's version was kept"
	grep -q $'^c\tc\t2.0.0\t' "$scratch/out/packages.tsv" || fail "c's version after its byte order mark was lost"
}

test_scoped_and_nested_packages_have_their_folders_and_components() {
	local packages="$scratch/out/packages.tsv" files="$scratch/out/files.tsv"
	contents_app "$scratch/Pi.app"
	package @s/b 1.0.0
	package @s/b/node_modules/c 2.0.0
	package @earendil-works/x 1.0.0
	echo 'stray' >"$scratch/Pi.app/$modules/@s/stray.js"
	expect_success report "$scratch/Pi.app" "$scratch/out" >/dev/null
	grep -q $'^@s/b\t@s/b\t1.0.0\tno\t2\t' "$packages" || fail "$(cat "$packages")"
	grep -q $'^@s/b/node_modules/c\tc\t2.0.0\tno\t2\t' "$packages" || fail "$(cat "$packages")"
	grep -q $'^@earendil-works/x\t@earendil-works/x\t1.0.0\tworkspace\t' "$packages" || fail "$(cat "$packages")"
	grep -q $'/@s/b/node_modules/c/index.js\tjs\tthird-party\t@s/b/node_modules/c\t' "$files" || fail "nested c's file"
	grep -q $'/@earendil-works/x/index.js\tjs\tearendil\t@earendil-works/x\t' "$files" || fail "x's file"
	grep -q $'/@s/stray.js\tjs\tthird-party\t-\t' "$files" || fail "a file in a scope's folder has a package"
}

# Reports of the fixture app before and after `$@` changed it (run in its node_modules) and their diff; prints what
# the diff printed.
diff_after() {
	contents_app "$scratch/Pi.app"
	report "$scratch/Pi.app" "$scratch/before" >/dev/null 2>&1 || true
	(cd "$scratch/Pi.app/$modules" && "$@")
	report "$scratch/Pi.app" "$scratch/after" >/dev/null 2>&1 || true
	expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after"
}

# Node signed again in between, as each release signs it: new bytes, the same code and identity, so nothing to look at.
test_the_diff_of_the_same_app_signed_again_says_nothing() {
	local said node="$scratch/Pi.app/Contents/Resources/runtime/node/bin/node"
	contents_app "$scratch/Pi.app"
	codesign --force --sign - --identifier node "$node" 2>/dev/null
	report "$scratch/Pi.app" "$scratch/before" >/dev/null
	cp "$node" "$scratch/signed-once"
	codesign --force --sign - --identifier node -r='designated => identifier "node"' "$node" 2>/dev/null
	cmp -s "$scratch/signed-once" "$node" && fail "signing again left the same bytes"
	report "$scratch/Pi.app" "$scratch/after" >/dev/null
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -q "0 warnings" <<<"$said" || fail "$said"
	grep -q "Nothing to look at" "$scratch/after/diff.md" || fail "$(cat "$scratch/after/diff.md")"
	grep -q "0 changed (content or mode); 1 native files only signed again" "$scratch/after/diff.md" ||
		fail "$(cat "$scratch/after/diff.md")"
}

test_the_diff_folds_packages_added_removed_and_at_another_major_version() {
	local said
	contents_app "$scratch/Pi.app"
	package d 1.0.0
	rm -rf "$scratch/before" "$scratch/after"
	report "$scratch/Pi.app" "$scratch/before" >/dev/null 2>&1 || true
	rm -rf "$scratch/Pi.app/$modules/d"
	package a 2.0.0
	package b 1.0.0
	package c 1.0.0
	report "$scratch/Pi.app" "$scratch/after" >/dev/null 2>&1 || true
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
	rm -rf "$scratch/Pi.app" "$scratch/before" "$scratch/after"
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
	contents_app "$scratch/Pi.app"
	cp /usr/bin/true "$scratch/Pi.app/$modules/a/tool"
	printf '\0asm\1\0\0\0' >"$scratch/Pi.app/$modules/a/engine.wasm"
	report "$scratch/Pi.app" "$scratch/before" >/dev/null 2>&1 || true
	cp /usr/bin/false "$scratch/Pi.app/$modules/a/tool"
	printf '\0asm\1\0\0\0\0' >"$scratch/Pi.app/$modules/a/engine.wasm"
	report "$scratch/Pi.app" "$scratch/after" >/dev/null 2>&1 || true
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
	local said node="$scratch/Pi.app/Contents/Resources/runtime/node/bin/node"
	plist() {
		printf '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><%s/></dict></plist>\n' "$1"
	}
	plist false >"$scratch/off.plist"
	plist true >"$scratch/on.plist"
	contents_app "$scratch/Pi.app"
	codesign --force --sign - --identifier node --entitlements "$scratch/off.plist" "$node" 2>/dev/null
	report "$scratch/Pi.app" "$scratch/before" >/dev/null
	codesign --force --sign - --identifier other --entitlements "$scratch/on.plist" "$node" 2>/dev/null
	report "$scratch/Pi.app" "$scratch/after" >/dev/null
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -qF "runtime/node/bin/node (x86_64)'s signature changed: identifier node → other;" <<<"$said" || fail "$said"
	grep -qF "entitlements com.apple.security.cs.allow-jit=false → com.apple.security.cs.allow-jit=true" <<<"$said" ||
		fail "$said"
}

test_the_diff_warns_on_new_drift_only() {
	local said
	said="$(diff_after bash -c "echo '{ \"packages\": {} }' >'$scratch/lock.json'")"
	grep -qF "1 packages newly at versions the lock does not hold: a 1.0.0" <<<"$said" || fail "$said"
	said="$(expect_success node scripts/contents.ts diff "$scratch/after" "$scratch/after")"
	grep -q "0 warnings" <<<"$said" || fail "drift already there warned: $said"
}

test_the_diff_refuses_reports_not_of_its_shape() {
	contents_app "$scratch/Pi.app"
	report "$scratch/Pi.app" "$scratch/before" >/dev/null
	report "$scratch/Pi.app" "$scratch/after" >/dev/null
	cp -R "$scratch/before" "$scratch/good"
	sed -i '' 's/"format": 1/"format": 0/' "$scratch/before/report.json"
	expect_failure "a report of format 0, not 1" node scripts/contents.ts diff "$scratch/before" "$scratch/after"
	rm -rf "$scratch/before" && cp -R "$scratch/good" "$scratch/before"
	sed -n 2p "$scratch/before/packages.tsv" | sed 's/$/\textra/' >>"$scratch/before/packages.tsv"
	expect_failure "packages.tsv: line 3 is not a row of it" node scripts/contents.ts diff "$scratch/before" "$scratch/after"
	rm -rf "$scratch/before" && cp -R "$scratch/good" "$scratch/before"
	tail -1 "$scratch/before/files.tsv" >>"$scratch/before/files.tsv"
	expect_failure "repeats a row" node scripts/contents.ts diff "$scratch/before" "$scratch/after"
}

# A `gh` first on the PATH that answers the API from $scratch/gh/<name>.json through jq, logs each call to
# $scratch/gh/calls, downloads run N's report from $scratch/gh/report-N, and fails every call when $scratch/gh/down
# exists. This run is 9, started 2026-12-10T10:00:00Z. Runs, as the API would list them for each event:
#   schedule:           8 (started after this run), 5 (with a report)
#   workflow_dispatch:  7 (a push, listed anyway), 4 (another branch), 6 (its report expired), 3 (with a report,
#                       newer than 5: the runs of both events are taken newest first)
stand_in_gh() {
	local data="$scratch/gh"
	mkdir -p "$scratch/bin" "$data"
	run() { echo "{ \"id\": $1, \"event\": \"$2\", \"head_branch\": \"$3\", \"conclusion\": \"success\", \"created_at\": \"$4\" }"; }
	echo '{ "created_at": "2026-12-10T10:00:00Z" }' >"$data/run-9.json"
	echo "{ \"workflow_runs\": [ $(run 8 schedule main 2026-12-10T11:00:00Z), $(run 5 schedule main 2026-12-08T03:30:00Z) ] }" \
		>"$data/runs-schedule.json"
	echo "{ \"workflow_runs\": [ $(run 7 push main 2026-12-09T20:00:00Z), $(run 6 workflow_dispatch main 2026-12-09T12:00:00Z),
		$(run 4 workflow_dispatch other 2026-12-09T13:00:00Z), $(run 3 workflow_dispatch main 2026-12-09T09:00:00Z) ] }" \
		>"$data/runs-workflow_dispatch.json"
	for id in 8 7 5 4 3; do echo '{ "artifacts": [ { "name": "Pi-contents", "expired": false } ] }' >"$data/artifacts-$id.json"; done
	echo '{ "artifacts": [ { "name": "Pi-contents", "expired": true } ] }' >"$data/artifacts-6.json"
	contents_app "$scratch/Pi.app"
	report "$scratch/Pi.app" "$data/report-3" >/dev/null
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
			*/workflows/p4-mac.yml/runs\?*event=schedule*) file=runs-schedule ;;
			*/workflows/p4-mac.yml/runs\?*event=workflow_dispatch*) file=runs-workflow_dispatch ;;
			*/actions/runs/*/artifacts*) id="\${url#*/actions/runs/}"; file="artifacts-\${id%%/*}" ;;
			*/actions/runs/*) file="run-\${url##*/}" ;;
			*) echo "gh: unexpected \$url" >&2; exit 1 ;;
		esac
		jq -r "\$expression" "\$data/\$file.json"
	GH
	chmod +x "$scratch/bin/gh"
}

test_the_previous_report_is_the_newest_signed_run_on_main_before_this_one_with_one() {
	stand_in_gh
	[ "$(PATH="$scratch/bin:$PATH" GITHUB_RUN_ID=9 scripts/previous-contents.sh "$scratch/previous")" = 3 ] ||
		fail "did not pick run 3: $(cat "$scratch/gh/calls")"
	[ -f "$scratch/previous/report.json" ] || fail "did not download run 3's report"
	grep -q "runs?branch=main&status=success&event=schedule&created=" "$scratch/gh/calls" || fail "$(cat "$scratch/gh/calls")"
	! grep -qE "runs/(8|7|4)/artifacts" "$scratch/gh/calls" || fail "asked a run it must skip: $(cat "$scratch/gh/calls")"
}

test_contents_sh_diffs_and_summarizes_even_when_a_rule_failed() {
	local said
	stand_in_gh
	cp /usr/bin/true "$scratch/Pi.app/$modules/a/tool"
	: >"$scratch/summary.md"
	said="$(PATH="$scratch/bin:$PATH" GITHUB_STEP_SUMMARY="$scratch/summary.md" GITHUB_RUN_ID=9 \
		scripts/contents.sh "$scratch/Pi.app" "$scratch/out" 2>&1)" && fail "succeeded: $said"
	grep -qF "that no list pins" "$scratch/summary.md" || fail "the summary lacks the report: $(cat "$scratch/summary.md")"
	grep -qF "Compared with the nightly of run 3." "$scratch/summary.md" || fail "the summary lacks the diff"
	grep -qF "native code added: node_modules/a/tool" <<<"$said" || fail "$said"
}

test_contents_sh_without_a_previous_report_says_so() {
	stand_in_gh
	rm "$scratch/gh/runs-"*.json
	echo '{ "workflow_runs": [] }' | tee "$scratch/gh/runs-schedule.json" >"$scratch/gh/runs-workflow_dispatch.json"
	PATH="$scratch/bin:$PATH" scripts/contents.sh "$scratch/Pi.app" "$scratch/out" >/dev/null 2>&1 ||
		fail "a report within the rules failed"
	grep -qF "no earlier signed nightly has a contents report" "$scratch/out/diff.md" || fail "$(cat "$scratch/out/diff.md")"
}

test_contents_sh_keeps_the_reports_status_when_the_fetch_fails() {
	local said
	stand_in_gh
	touch "$scratch/gh/down"
	said="$(PATH="$scratch/bin:$PATH" scripts/contents.sh "$scratch/Pi.app" "$scratch/out" 2>&1)" ||
		fail "a failed fetch failed the report: $said"
	grep -qF "the previous nightly's contents report could not be fetched" <<<"$said" || fail "$said"
	cp /usr/bin/true "$scratch/Pi.app/$modules/a/tool"
	PATH="$scratch/bin:$PATH" scripts/contents.sh "$scratch/Pi.app" "$scratch/out2" >/dev/null 2>&1 &&
		fail "a failed rule passed when the fetch failed"
	true
}

test_contents_sh_refuses_an_output_it_cannot_make() {
	contents_app "$scratch/Pi.app"
	expect_failure "$scratch/missing is not a folder" scripts/contents.sh "$scratch/Pi.app" "$scratch/missing/out"
	mkdir "$scratch/out"
	echo kept >"$scratch/out/diff.md"
	expect_failure "/out exists" scripts/contents.sh "$scratch/Pi.app" "$scratch/out"
	[ "$(cat "$scratch/out/diff.md")" = kept ] || fail "an existing output was written to"
}
