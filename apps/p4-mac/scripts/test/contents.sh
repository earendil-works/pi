# scripts/contents.ts's report, its rules and its diff, and scripts/contents.sh with scripts/previous-contents.sh, on a
# small app: the app's executable and Node (copies of /usr/bin/true, Mach-O files the lists pin), build.json and one
# package, checked against a budget and a lock of their own (ERNDL-1089).

# A Pi.app at $1 that passes the report's rules, with package `a` 1.0.0 and a doc quoting AWS's example key.
contents_app() {
	local runtime="$1/Contents/Resources/runtime"
	mkdir -p "$1/Contents/MacOS" "$runtime/node/bin" "$runtime/p4/node_modules/a"
	cp /usr/bin/true "$1/Contents/MacOS/Pi"
	cp /usr/bin/true "$runtime/node/bin/node"
	echo '{ "commit": "1111111111111111111111111111111111111111", "node": "v26.13.1" }' >"$runtime/build.json"
	echo '{ "name": "a", "version": "1.0.0" }' >"$runtime/p4/node_modules/a/package.json"
	echo 'export const a = 1;' >"$runtime/p4/node_modules/a/index.js"
	echo 'Use a key like AKIAIOSFODNN7EXAMPLE.' >"$runtime/p4/node_modules/a/README.md"
	printf 'total 1 100\n' >"$scratch/budget.txt"
	echo '{ "packages": { "node_modules/a": { "version": "1.0.0" } } }' >"$scratch/lock.json"
}

# What the report of the app at $1 into $2 says, with the scratch budget and lock.
report() {
	node scripts/contents.ts report "$1" "$2" --budget "$scratch/budget.txt" --lock "$scratch/lock.json"
}

# What the report of the fixture app says after `$@` changed it (run in the app's payload's node_modules).
report_after() {
	contents_app "$scratch/Pi.app"
	(cd "$scratch/Pi.app/Contents/Resources/runtime/p4/node_modules" && "$@")
	report "$scratch/Pi.app" "$scratch/out"
}

test_an_app_within_its_rules_passes() {
	local said
	contents_app "$scratch/Pi.app"
	said="$(expect_success report "$scratch/Pi.app" "$scratch/out")"
	grep -q "0 failures, 0 warnings" <<<"$said" || fail "$said"
	grep -q $'^a\ta\t1.0.0\t3\t' "$scratch/out/packages.tsv" || fail "packages.tsv: $(cat "$scratch/out/packages.tsv")"
	grep -q $'^Contents/MacOS/Pi\tmach-o\tx86_64\t' "$scratch/out/native.tsv" || fail "native.tsv: $(cat "$scratch/out/native.tsv")"
	grep -q $'^Contents/Resources/runtime/node/bin/node\tmach-o\tnode\t-\t' "$scratch/out/files.tsv" ||
		fail "files.tsv: $(head -5 "$scratch/out/files.tsv")"
	for file in files.tsv packages.tsv native.tsv report.json summary.md; do
		[ -s "$scratch/out/$file" ] || fail "no $file"
	done
}

test_native_code_no_list_pins_fails() {
	expect_failure "node_modules/a/tool is native code (mach-o) that no list pins" report_after cp /usr/bin/true a/tool
}

test_an_elf_or_pe_file_no_list_pins_fails() {
	expect_failure "node_modules/a/prebuilt.so is native code (elf) that no list pins" \
		report_after bash -c 'printf "\177ELF\2\1\1\0\0\0\0\0\0\0\0\0\3\0\267\0" >a/prebuilt.so'
}

test_a_private_key_fails_without_printing_it() {
	local body said
	body="$(head -c 48 /dev/urandom | base64 | tr -d '\n')"
	said="$(report_after bash -c "printf -- '-----BEGIN PRIVATE KEY-----\n$body\n' >a/key.txt" 2>&1)" &&
		fail "succeeded: $said"
	grep -qF "node_modules/a/key.txt holds text shaped like a private key" <<<"$said" || fail "$said"
	! grep -qF "$body" <<<"$said" || fail "the key was printed"
	! grep -qF "$body" "$scratch/out/summary.md" "$scratch/out/report.json" || fail "the key was written"
}

test_a_token_fails() {
	expect_failure "node_modules/a/config.js holds text shaped like a GitHub token" \
		report_after bash -c 'echo "token = \"ghp_$(printf "%036d" 7)\"" >a/config.js'
}

test_a_credential_file_fails() {
	expect_failure "node_modules/a/.npmrc is named like a key or a credential" report_after touch a/.npmrc
}

test_a_component_over_its_budget_fails() {
	expect_failure "third-party is 0.00 MB in 3 files, over its budget of 1.00 MB in 2 files" \
		report_after bash -c "printf 'third-party 1 2\n' >'$scratch/budget.txt'"
}

test_a_version_the_lock_lacks_warns() {
	local said
	said="$(expect_success report_after bash -c "echo '{ \"packages\": {} }' >'$scratch/lock.json'")"
	grep -qF "1 third-party packages are at versions lock.json does not hold" <<<"$said" || fail "$said"
	grep -qF -- "- a 1.0.0" "$scratch/out/summary.md" || fail "summary.md lists no drift"
}

# Node signed again in between, as each release signs it: new bytes, the same code and identity, so nothing to look at.
test_the_diff_of_the_same_app_signed_again_says_nothing() {
	local node="$scratch/Pi.app/Contents/Resources/runtime/node/bin/node"
	contents_app "$scratch/Pi.app"
	codesign --force --sign - --identifier node "$node" 2>/dev/null
	report "$scratch/Pi.app" "$scratch/before" >/dev/null
	cp "$node" "$scratch/signed-once"
	codesign --force --sign - --identifier node -r='designated => identifier "node"' "$node" 2>/dev/null
	cmp -s "$scratch/signed-once" "$node" && fail "signing again left the same bytes"
	report "$scratch/Pi.app" "$scratch/after" >/dev/null
	expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after" | grep -q "0 warnings" || fail "warned"
	grep -q "Nothing to look at" "$scratch/after/diff.md" || fail "$(cat "$scratch/after/diff.md")"
	grep -q "0 changed (content or mode); 2 native files signed again with the same code" "$scratch/after/diff.md" ||
		fail "$(cat "$scratch/after/diff.md")"
}

test_the_diff_warns_on_a_package_added() {
	local said modules="$scratch/Pi.app/Contents/Resources/runtime/p4/node_modules"
	contents_app "$scratch/Pi.app"
	report "$scratch/Pi.app" "$scratch/before" >/dev/null
	mkdir "$modules/b"
	echo '{ "name": "b", "version": "2.0.0" }' >"$modules/b/package.json"
	report "$scratch/Pi.app" "$scratch/after" >/dev/null
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -qF "package added: b 2.0.0" <<<"$said" || fail "$said"
	grep -qF -- "- added b 2.0.0" "$scratch/after/diff.md" || fail "$(cat "$scratch/after/diff.md")"
}

test_the_diff_warns_on_a_signature_of_another_identity() {
	local said node="$scratch/Pi.app/Contents/Resources/runtime/node/bin/node"
	contents_app "$scratch/Pi.app"
	codesign --force --sign - --identifier node "$node" 2>/dev/null
	report "$scratch/Pi.app" "$scratch/before" >/dev/null
	codesign --force --sign - --identifier other "$node" 2>/dev/null
	report "$scratch/Pi.app" "$scratch/after" >/dev/null
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -qF "runtime/node/bin/node (x86_64)'s signature changed: identifier node → other" <<<"$said" || fail "$said"
}

test_the_diff_warns_on_wasm_added() {
	local said
	contents_app "$scratch/Pi.app"
	report "$scratch/Pi.app" "$scratch/before" >/dev/null
	printf '\0asm\1\0\0\0' >"$scratch/Pi.app/Contents/Resources/runtime/p4/node_modules/a/engine.wasm"
	report "$scratch/Pi.app" "$scratch/after" >/dev/null
	said="$(expect_success node scripts/contents.ts diff "$scratch/before" "$scratch/after")"
	grep -qF "wasm added: node_modules/a/engine.wasm" <<<"$said" || fail "$said"
}

test_the_diff_refuses_a_report_of_another_format() {
	contents_app "$scratch/Pi.app"
	report "$scratch/Pi.app" "$scratch/before" >/dev/null
	report "$scratch/Pi.app" "$scratch/after" >/dev/null
	sed -i '' 's/"format": 1/"format": 0/' "$scratch/before/report.json"
	expect_failure "holds a report of format 0, not 1" node scripts/contents.ts diff "$scratch/before" "$scratch/after"
}

# A `gh` first on the PATH that lists runs 3, 2 and 1 of p4-mac.yml, run 2 without a contents report, and downloads run
# 1's (a report of the fixture app) or, with $1 = none, lists no run.
stand_in_gh() {
	mkdir -p "$scratch/bin"
	contents_app "$scratch/Pi.app"
	report "$scratch/Pi.app" "$scratch/nightly" >/dev/null
	cat >"$scratch/bin/gh" <<-GH
		#!/bin/bash
		case "\$*" in
			"api repos/earendil-works/pi/actions/workflows/p4-mac.yml/runs"*) [ "${1:-}" = none ] || printf '3\n2\n1\n' ;;
			"api repos/earendil-works/pi/actions/runs/2/artifacts"*) echo 0 ;;
			"api repos/earendil-works/pi/actions/runs/"*"/artifacts"*) echo 1 ;;
			"run download 1 "*) cp -R "$scratch/nightly" "\${@: -1}" ;;
			*) echo "gh: unexpected \$*" >&2; exit 1 ;;
		esac
	GH
	chmod +x "$scratch/bin/gh"
}

test_the_previous_report_is_the_newest_signed_run_but_this_one_with_one() {
	stand_in_gh
	[ "$(PATH="$scratch/bin:$PATH" GITHUB_RUN_ID=3 scripts/previous-contents.sh "$scratch/previous")" = 1 ] ||
		fail "did not pick run 1"
	[ -f "$scratch/previous/report.json" ] || fail "did not download run 1's report"
}

test_contents_sh_diffs_and_summarizes_even_when_a_rule_failed() {
	local said
	stand_in_gh
	cp /usr/bin/true "$scratch/Pi.app/Contents/Resources/runtime/p4/node_modules/a/tool"
	: >"$scratch/summary.md"
	said="$(PATH="$scratch/bin:$PATH" GITHUB_STEP_SUMMARY="$scratch/summary.md" GITHUB_RUN_ID=3 \
		scripts/contents.sh "$scratch/Pi.app" "$scratch/out" 2>&1)" && fail "succeeded: $said"
	grep -qF "that no list pins" "$scratch/summary.md" || fail "the summary lacks the report: $(cat "$scratch/summary.md")"
	grep -qF "Compared with the nightly of run 1." "$scratch/summary.md" || fail "the summary lacks the diff"
	grep -qF "native code added: node_modules/a/tool" <<<"$said" || fail "$said"
}

test_contents_sh_without_a_previous_report_says_so() {
	stand_in_gh none
	PATH="$scratch/bin:$PATH" scripts/contents.sh "$scratch/Pi.app" "$scratch/out" >/dev/null 2>&1 ||
		fail "a report within the rules failed"
	grep -qF "no earlier signed nightly has a contents report" "$scratch/out/diff.md" || fail "$(cat "$scratch/out/diff.md")"
}
