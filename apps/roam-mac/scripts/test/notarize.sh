# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): test-scripts.sh sources it first
# scripts/notarize.sh submit waits for the verdict through a failed status request: a wait that fails is followed by
# `notarytool info`, and waited on again while the submission is in progress or info fails; any other status ends the
# wait, and only Accepted passes. A stand-in `xcrun` plays the notary service from answer files, a stand-in `sleep`
# keeps the pauses short.

# Stand-ins on $scratch/bin: `xcrun notarytool` answers each `wait` and `info` with the next line of
# $scratch/waits and $scratch/infos (the last one again once they run out): `ok` or a network error for a wait, a
# status or `fail` for info. `sleep` records its argument and sleeps 0.1 s.
stand_ins() {
	mkdir -p "$scratch/bin"
	printf '%s\n' "$1" | tr ' ' '\n' >"$scratch/waits"
	printf '%s\n' "$2" | tr '_' ' ' | tr ',' '\n' >"$scratch/infos"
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
			log) echo '{"issues":null}' >"\${!#}" ;;
			*) exit 2 ;;
		esac
	STANDIN
	cat >"$scratch/bin/sleep" <<-STANDIN
		#!/bin/bash
		echo "\$1" >>"$scratch/slept"
		/bin/sleep 0.1
	STANDIN
	chmod +x "$scratch/bin/"*
	: >"$scratch/zip"
}

# Runs notarize.sh submit on the stand-ins.
submit() {
	PATH="$scratch/bin:$PATH" APPLE_NOTARY_KEY="$(echo secret | base64)" APPLE_NOTARY_KEY_ID=K APPLE_NOTARY_ISSUER=I \
		scripts/notarize.sh submit "$scratch/zip"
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
	[ "$(tr '\n' ' ' <"$scratch/slept")" = "30 30 " ] || fail "slept $(cat "$scratch/slept")"
}

test_an_invalid_submission_ends_the_wait_and_fails() {
	stand_ins "fail" "Invalid"
	expect_failure "submission sub-1 is Invalid, not Accepted" submit
	[ ! -e "$scratch/slept" ] || fail "waited again: $(cat "$scratch/slept")"
}

test_a_submission_still_in_progress_at_the_deadline_fails() {
	stand_ins "fail" "In_Progress"
	NOTARIZE_WAIT_SECONDS=2 expect_failure "sub-1 is still in progress" submit
	[ -s "$scratch/slept" ] || fail "never waited again"
}
