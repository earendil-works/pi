#!/bin/bash
# Runs the release scripts' tests (ERNDL-1383): every `test_*` function of every scripts/test/*.sh, each in a shell of
# its own under scripts/bounded 300, with scripts/test/lib.sh sourced first. Prints one line per test and fails unless
# all passed. Needs Sparkle's package artifact (`swift package resolve` in PiKit, which it runs).
#
#   scripts/test-scripts.sh [file name or test name to run only those]
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
(cd PiKit && swift package resolve >/dev/null)
only="${1:-}"
failed=0
passed=0
for file in scripts/test/*.sh; do
	[ "$(basename "$file")" != lib.sh ] || continue
	# A file that does not parse, or holds no test, fails as a whole: its tests would otherwise just not run.
	tests="$(/bin/bash -n "$file" && /bin/bash -c 'source "$1"; declare -F' _ "$file" |
		sed -n 's/^declare -f \(test_.*\)$/\1/p')" || true
	if [ -z "$tests" ]; then
		failed=$((failed + 1))
		echo "FAIL $(basename "$file" .sh): it does not parse, or holds no test_* function"
		continue
	fi
	for test in $tests; do
		case "$only" in '' | "$(basename "$file" .sh)" | "$test") ;; *) continue ;; esac
		if output="$(scripts/bounded 300 /bin/bash -c \
			'set -euo pipefail; source scripts/test/lib.sh; source "$1"; "$2"' _ "$file" "$test" 2>&1)"; then
			passed=$((passed + 1))
			echo "ok   $(basename "$file" .sh) $test"
		else
			failed=$((failed + 1))
			echo "FAIL $(basename "$file" .sh) $test"
			while IFS= read -r line; do printf '     %s\n' "$line"; done <<<"$output"
		fi
	done
done
echo "$passed passed, $failed failed"
[ "$failed" = 0 ] && [ "$passed" -gt 0 ]
