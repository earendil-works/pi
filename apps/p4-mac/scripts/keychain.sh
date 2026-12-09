#!/usr/bin/env bash
# The signing keychain of CI's jobs that sign (ERNDL-1089): a throwaway keychain holding the Developer ID Application
# certificate with its private key, imported non-extractable (`-x`) and usable by codesign alone without a prompt,
# placed first in the user's search list, where sign-app.sh and dmg.sh find the identity (scripts/release-env.sh).
# Its password is random and never leaves this script; the .p12 is written to a private temporary folder and removed
# right after the import. `delete` removes the keychain and with it its place in the search list.
#
#   MACOS_CERTIFICATE_P12=<base64 of the .p12> MACOS_CERTIFICATE_PASSWORD=<its password> \
#     ./scripts/keychain.sh create <keychain>       the keychain must not exist
#   ./scripts/keychain.sh delete <keychain>         nothing to do when it does not exist
set -euo pipefail
usage="usage: keychain.sh create|delete <keychain>"
[ $# = 2 ] || { echo "$usage" >&2; exit 1; }
keychain="$2"
fail() { echo "keychain: $*" >&2; exit 1; }

case "$1" in
	create)
		[ -n "${MACOS_CERTIFICATE_P12:-}" ] || fail "MACOS_CERTIFICATE_P12 is not set"
		[ -n "${MACOS_CERTIFICATE_PASSWORD:-}" ] || fail "MACOS_CERTIFICATE_PASSWORD is not set"
		[ ! -e "$keychain" ] || fail "$keychain exists"
		private="$(mktemp -d)"
		trap 'rm -rf "$private"' EXIT
		base64 --decode <<<"$MACOS_CERTIFICATE_P12" >"$private/certificate.p12" ||
			fail "MACOS_CERTIFICATE_P12 is no base64"
		password="$(openssl rand -hex 32)"
		security create-keychain -p "$password" "$keychain"
		# Locks itself after an hour or on sleep; the jobs delete it long before.
		security set-keychain-settings -l -u -t 3600 "$keychain"
		security unlock-keychain -p "$password" "$keychain"
		security import "$private/certificate.p12" -k "$keychain" -P "$MACOS_CERTIFICATE_PASSWORD" -x -T /usr/bin/codesign
		rm -f "$private/certificate.p12"
		# Apple's tools (codesign) use the key without asking: no one is there to click.
		security set-key-partition-list -S apple-tool:,apple: -s -k "$password" "$keychain" >/dev/null
		searched=()
		while IFS= read -r line; do
			line="${line#"${line%%[![:space:]]*}"}"
			searched+=("${line//\"/}")
		done < <(security list-keychains -d user)
		security list-keychains -d user -s "$keychain" ${searched[@]+"${searched[@]}"}
		security find-identity -v -p codesigning "$keychain"
		;;
	delete)
		if [ -e "$keychain" ]; then security delete-keychain "$keychain"; fi
		;;
	*) echo "$usage" >&2 && exit 1 ;;
esac
