#!/bin/bash
# Notarizes with Apple's notary service and staples the ticket (ERNDL-1089), in two commands so the API key is gone
# before anything parses what was notarized:
#
#   submit   uploads a zip of the app or the DMG, prints the submission's id, waits for the verdict (a failed status
#            request does not end the wait), prints Apple's log and fails unless the verdict is Accepted;
#   staple   staples the ticket and validates it: to the app unpacked from the zip (a zip cannot be stapled), or the DMG.
#
#   APPLE_NOTARY_KEY=<base64 of the .p8> APPLE_NOTARY_KEY_ID=<key id> APPLE_NOTARY_ISSUER=<issuer id> \
#     [NOTARIZE_WAIT_SECONDS=<the wait's bound, default 2700>] ./scripts/notarize.sh submit <zip or dmg>
#   ./scripts/notarize.sh staple <app or dmg>
#
# Needs the network: the upload (Amazon S3), the service, and CloudKit for the ticket. Nothing submitted runs here.
set -euo pipefail
usage="usage: notarize.sh submit <zip or dmg> | staple <app or dmg>"
fail() {
	echo "notarize: $*" >&2
	exit 1
}
[ $# = 2 ] || {
	echo "$usage" >&2
	exit 1
}
[ -e "$2" ] || fail "$2 is missing"
bounded="$(dirname "$0")/bounded"

case "$1" in
	submit)
		for name in APPLE_NOTARY_KEY APPLE_NOTARY_KEY_ID APPLE_NOTARY_ISSUER; do
			[ -n "${!name:-}" ] || fail "$name is not set"
		done
		private="$(mktemp -d)"
		trap 'rm -rf "$private"' EXIT
		base64 --decode <<<"$APPLE_NOTARY_KEY" >"$private/key.p8" || fail "APPLE_NOTARY_KEY is no base64"
		key=(--key "$private/key.p8" --key-id "$APPLE_NOTARY_KEY_ID" --issuer "$APPLE_NOTARY_ISSUER")
		# A field of notarytool's JSON answer $2.
		field() { plutil -extract "$1" raw -o - - <<<"$2" 2>/dev/null || true; }

		echo "notarize: submitting $2 ($(stat -f %z "$2") bytes)"
		answer="$(xcrun notarytool submit "$2" "${key[@]}" --output-format json)" || fail "the upload failed: $answer"
		id="$(field id "$answer")"
		[ -n "$id" ] || fail "no submission id: $answer"
		echo "notarize: submission $id"
		# A round: notarytool's wait (which also ends at one failed status request), then the status. A verdict ends the
		# wait; 5 rounds in a row without a status end it too: the service is down or the key revoked.
		deadline=$((SECONDS + ${NOTARIZE_WAIT_SECONDS:-2700}))
		status="" answer="" silent=0
		while [ "$SECONDS" -lt "$deadline" ]; do
			left=$((deadline - SECONDS))
			waited="$("$bounded" $((left + 60)) xcrun notarytool wait "$id" "${key[@]}" --timeout "$left" 2>&1)" || true
			answer="$("$bounded" 120 xcrun notarytool info "$id" "${key[@]}" --output-format json 2>/dev/null)" || answer=""
			status="$(field status "$answer")"
			[ -z "$status" ] || [ "$status" = "In Progress" ] || break
			if [ -n "$status" ]; then silent=0; else silent=$((silent + 1)); fi
			[ "$silent" -lt 5 ] || fail "no status for $id in 5 rounds in a row: Apple's service or the key fails;" \
				"\`notarytool info $id\` gives its verdict later"
			pause=$((deadline - SECONDS < 30 ? deadline - SECONDS : 30))
			[ "$pause" -gt 0 ] || break
			echo "notarize: waiting again for $id (${status:-no status}): $(tail -n 1 <<<"$waited")"
			sleep "$pause"
		done
		[ -n "$status" ] || fail "no status for $id by the deadline; \`notarytool info $id\` gives its verdict later"
		echo "notarize: submission $id is $status ($(field message "$answer"))"
		if [ "$status" = "In Progress" ]; then
			fail "$id is still in progress; \`notarytool info $id\` gives its verdict later; a new run submits again"
		fi
		for attempt in 1 2 3; do
			"$bounded" 120 xcrun notarytool log "$id" "${key[@]}" "$private/log.json" >/dev/null 2>"$private/error" && break
			[ "$attempt" != 3 ] || fail "no log for $id: $(cat "$private/error")"
			sleep 30
		done
		plutil -p "$private/log.json"
		[ "$status" = Accepted ] || fail "submission $id is $status, not Accepted"
		;;
	staple)
		# The ticket reaches CloudKit a little after the verdict; stapler can miss it right then.
		for attempt in 1 2 3 4 5; do
			if xcrun stapler staple "$2"; then break; fi
			[ "$attempt" != 5 ] || fail "no ticket stapled to $2"
			sleep 30
		done
		xcrun stapler validate "$2"
		;;
	*) echo "$usage" >&2 && exit 1 ;;
esac
