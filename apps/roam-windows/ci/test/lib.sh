# shellcheck shell=bash
# What the publishing scripts' tests share (ci/test.sh sources it, from apps/roam-windows): a scratch folder that goes
# with the test, a stand-in of dl, and expectations on a script's outcome.

scratch="$(mktemp -d "${TMPDIR:-/tmp}/pi-roam-windows-ci-test.XXXXXX")"
stand_in=""
trap '[ -z "$stand_in" ] || kill "$stand_in" 2>/dev/null; rm -rf "$scratch"' EXIT
# A command that fails a test by `set -e` says which, where.
set -E
trap 'echo "failed ($?): $BASH_COMMAND, ${BASH_SOURCE[0]}:$LINENO" >&2' ERR

# The test fails, saying why.
fail() {
	echo "$*" >&2
	exit 1
}

# Runs the command after $1, which must fail, saying $1.
expect_failure() {
	local said message="$1"
	shift
	if said="$("$@" 2>&1)"; then fail "succeeded, expected to fail saying: $message"$'\n'"$said"; fi
	grep -qF -- "$message" <<<"$said" || fail "did not say: $message"$'\n'"$said"
}

# Runs the command given, which must succeed; prints what it said.
expect_success() {
	local said
	said="$("$@" 2>&1)" || fail "failed: $*"$'\n'"$said"
	echo "$said"
}

# A stand-in of dl.earendil.com and GitHub's token endpoint serving $scratch/dl (ci/test/stand-in-dl.py), ended with
# the test; its origin is then $dl.
stand_in_dl() {
	mkdir -p "$scratch/dl"
	python3 ci/test/stand-in-dl.py "$scratch/dl" "$scratch/dl.port" >/dev/null 2>&1 &
	stand_in=$!
	# Ended by the test's exit, quietly.
	disown
	local tries=0
	# A stand-in that never listens (no python3, a crash) fails the test within 10 s, not the job at its timeout.
	until [ -e "$scratch/dl.port" ]; do
		tries=$((tries + 1))
		[ "$tries" -le 100 ] || fail "the stand-in of dl never listened"
		sleep 0.1
	done
	# shellcheck disable=SC2034 # the tests' (ci/test/*.sh), which ci/test.sh sources after this file
	dl="http://127.0.0.1:$(cat "$scratch/dl.port")"
}
