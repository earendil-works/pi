#!/bin/bash
# Runs the release scripts' tests (ERNDL-1383): every `test_*` function of every scripts/test/*.sh, each in a shell of
# its own under scripts/bounded 600 (the longest makes eight disk images: minutes on a busy runner), with
# scripts/test/lib.sh sourced first, as many at a time as the Mac has cores.
# Prints one line per test in file order once all ended, and fails unless all passed. Needs Sparkle's package artifact
# (`swift package resolve` in PiKit, which it runs).
#
#   scripts/test-scripts.sh [file name or test name to run only those]
set -euo pipefail
unset CDPATH
cd "$(dirname "$0")/.."
(cd PiKit && swift package resolve >/dev/null)
only="${1:-}"
results="$(mktemp -d)"
trap 'rm -rf "$results"' EXIT

# Each test as `<number> <file> <test>`; a file that does not parse, or holds no test, as `<number> <file> -`: its
# tests would otherwise just not run.
count=0
for file in scripts/test/*.sh; do
	[ "$(basename "$file")" != lib.sh ] || continue
	tests="$(/bin/bash -n "$file" && /bin/bash -c 'source "$1"; declare -F' _ "$file" |
		sed -n 's/^declare -f \(test_.*\)$/\1/p')" || true
	for test in ${tests:--}; do
		case "$only" in '' | "$(basename "$file" .sh)" | "$test" | -) ;; *) continue ;; esac
		count=$((count + 1))
		echo "$count $file $test"
	done
done >"$results/list"

# Runs test $3 of file $2, writing what it said to $results/$1.ok or $results/$1.fail.
run() {
	local name output line
	name="$(basename "$2" .sh)"
	if [ "$3" = - ]; then
		echo "FAIL $name: it does not parse, or holds no test_* function" >"$results/$1.fail"
	elif output="$(scripts/bounded 600 /bin/bash -c \
		'set -euo pipefail; source scripts/test/lib.sh; source "$1"; "$2"' _ "$2" "$3" 2>&1)"; then
		echo "ok   $name $3" >"$results/$1.ok"
	else
		{
			echo "FAIL $name $3"
			while IFS= read -r line; do printf '     %s\n' "$line"; done <<<"$output"
		} >"$results/$1.fail"
	fi
}
export -f run
export results
xargs -P "$(sysctl -n hw.ncpu)" -L 1 /bin/bash -c 'run "$@"' _ <"$results/list"

passed=0
failed=0
for ((number = 1; number <= count; number++)); do
	if [ -e "$results/$number.ok" ]; then
		passed=$((passed + 1))
		cat "$results/$number.ok"
	else
		failed=$((failed + 1))
		cat "$results/$number.fail"
	fi
done
echo "$passed passed, $failed failed"
[ "$failed" = 0 ] && [ "$passed" -gt 0 ]
