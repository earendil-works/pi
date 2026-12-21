#!/bin/bash
# Notarizes with Apple's notary service and staples the ticket (ERNDL-1089), as Apple's "Customizing the notarization
# workflow" does it, in two commands so the API key is gone before anything parses what was notarized:
#
#   submit   uploads a zip of the app or the DMG with an App Store Connect API key and prints the submission's id at
#            once (a job cut off later still names it), waits for the verdict up to 45 minutes (a wait that fails, as
#            one status request that timed out, is waited on again while the submission is in progress), prints the
#            service's log (Apple asks to read it even when the submission is accepted) and fails unless it is
#            "Accepted";
#   staple   staples the ticket to what ships and validates it: a zip cannot be stapled, so for a zip of the app this is
#            the app unpacked from it; a DMG staples itself. Needs no key.
#
#   APPLE_NOTARY_KEY=<base64 of the .p8> APPLE_NOTARY_KEY_ID=<key id> APPLE_NOTARY_ISSUER=<issuer id> \
#     ./scripts/notarize.sh submit <zip or dmg>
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
		# Most submissions finish within 15 minutes (Apple); the service goes on after notarytool stops waiting. A wait
		# also ends when one of its status requests fails (a timeout, NSURLErrorDomain -1001): then the submission is
		# asked, and waited on again while it is in progress or cannot be asked.
		# NOTARIZE_WAIT_SECONDS: its tests' shorter deadline (scripts/test/notarize.sh).
		deadline=$((SECONDS + ${NOTARIZE_WAIT_SECONDS:-2700}))
		while [ "$SECONDS" -lt "$deadline" ]; do
			waited="$(xcrun notarytool wait "$id" "${key[@]}" --timeout "$((deadline - SECONDS))" 2>&1)" && break
			status="$(field status "$(xcrun notarytool info "$id" "${key[@]}" --output-format json 2>/dev/null)")"
			[ -z "$status" ] || [ "$status" = "In Progress" ] || break
			[ "$SECONDS" -lt "$deadline" ] || break
			echo "notarize: waiting again for $id (${status:-no status}): $(tail -n 1 <<<"$waited")"
			sleep 30
		done
		answer="$(xcrun notarytool info "$id" "${key[@]}" --output-format json)" || fail "no status for $id: $answer"
		status="$(field status "$answer")"
		echo "notarize: submission $id is $status ($(field message "$answer"))"
		if [ "$status" = "In Progress" ]; then
			fail "$id is still in progress; \`notarytool info $id\` gives its verdict later; a new run submits again"
		fi
		xcrun notarytool log "$id" "${key[@]}" "$private/log.json" >/dev/null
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
