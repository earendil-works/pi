# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): test-scripts.sh sources it first
# scripts/notarize.sh submit's wait for the verdict. A stand-in `xcrun` plays the notary service from answer files, a
# stand-in `sleep` records its pauses and keeps them short. Not tested: the upload and `staple`, which need Apple.

# Stand-ins on $scratch/bin: `xcrun notarytool` answers each `wait`, `info` and `log` with the next line of
# $scratch/waits, $scratch/infos and $scratch/logs (the last one again once they run out), from the words of $1, the
# comma-separated $2 (`_` for a space) and the words of $3 (default `ok`): `ok` or a network error for a wait and a log,
# a status or `fail` for info; and lib.sh's `sleep`.
stand_ins() {
	stand_in_sleep
	printf '%s\n' "$1" | tr ' ' '\n' >"$scratch/waits"
	printf '%s\n' "$2" | tr '_' ' ' | tr ',' '\n' >"$scratch/infos"
	printf '%s\n' "${3:-ok}" | tr ' ' '\n' >"$scratch/logs"
	cat >"$scratch/bin/xcrun" <<-STANDIN
		#!/bin/bash
		# The next line of \$1 under $scratch; the last one stays.
		next() {
			local file="$scratch/\$1"
			head -n 1 "\$file"
			[ "\$(wc -l <"\$file")" -le 1 ] || sed -i '' 1d "\$file"
		}
		[ "\$1" = notarytool ] || exit 2
		case "\$2" in
			submit) echo '{"id":"sub-1","status":"In Progress","message":"uploaded"}' ;;
			wait)
				[ "\$(next waits)" = ok ] && exit 0
				echo 'Error: Error Domain=NSURLErrorDomain Code=-1001 "The request timed out."' >&2
				exit 1
				;;
			info)
				status="\$(next infos)"
				[ "\$status" != fail ] || { echo "Error: offline" >&2 && exit 1; }
				printf '{"id":"sub-1","status":"%s","message":"m"}\n' "\$status"
				;;
			log)
				[ "\$(next logs)" = ok ] || { echo "Error: offline" >&2 && exit 1; }
				echo '{"issues":null}' >"\${!#}"
				;;
			*) exit 2 ;;
		esac
	STANDIN
	chmod +x "$scratch/bin/xcrun"
	: >"$scratch/zip"
}

# Runs notarize.sh submit on the stand-ins.
submit() {
	PATH="$scratch/bin:$PATH" APPLE_NOTARY_KEY="$(echo secret | base64)" APPLE_NOTARY_KEY_ID=K APPLE_NOTARY_ISSUER=I \
		scripts/notarize.sh submit "$scratch/zip"
}

# Fails unless the pauses were $1 (space-separated, each followed by a space; empty: none).
slept() {
	[ "$(tr '\n' ' ' <"$scratch/slept" 2>/dev/null)" = "$1" ] || fail "slept: $(cat "$scratch/slept" 2>/dev/null)"
}

test_a_failed_wait_is_waited_on_again_until_the_verdict() {
	local said
	stand_ins "fail fail ok" "fail,In_Progress,Accepted"
	said="$(expect_success submit)"
	grep -qF 'waiting again for sub-1 (no status): Error: Error Domain=NSURLErrorDomain Code=-1001' <<<"$said" ||
		fail "no wait again without a status: $said"
	grep -qF 'waiting again for sub-1 (In Progress): Error' <<<"$said" || fail "no wait again in progress: $said"
	grep -qF 'submission sub-1 is Accepted' <<<"$said" || fail "not accepted: $said"
	! grep -qF "$(echo secret | base64)" <<<"$said" || fail "the key was printed"
	slept "30 30 "
}

test_the_verdict_is_kept_not_asked_again() {
	stand_ins "fail" "Accepted,fail"
	expect_success_saying "submission sub-1 is Accepted" submit
	slept ""
}

test_a_failed_status_after_the_wait_is_asked_again() {
	stand_ins "ok" "fail,Accepted"
	expect_success_saying "submission sub-1 is Accepted" submit
	slept "30 "
}

test_a_failed_log_request_is_tried_again() {
	stand_ins "ok" "Accepted" "fail ok"
	expect_success_saying "issues" submit
	slept "30 "
}

test_five_rounds_without_a_status_end_the_wait() {
	stand_ins "fail" "fail"
	expect_failure "no status for sub-1 in 5 rounds in a row" submit
	slept "30 30 30 30 "
}

test_an_invalid_submission_ends_the_wait_and_fails() {
	stand_ins "fail" "Invalid"
	expect_failure "submission sub-1 is Invalid, not Accepted" submit
	slept ""
}

test_a_submission_still_in_progress_at_the_deadline_fails_its_pauses_within_it() {
	local pause
	stand_ins "fail" "In_Progress"
	NOTARIZE_WAIT_SECONDS=2 expect_failure "sub-1 is still in progress" submit
	[ -s "$scratch/slept" ] || fail "never waited again"
	while read -r pause; do
		[ "$pause" -le 2 ] || fail "paused $pause s past the deadline"
	done <"$scratch/slept"
}
