# shellcheck shell=bash
<<<<<<<< HEAD:apps/roam-mac/scripts/release-env.sh
# The release's signing settings (ERNDL-1326), sourced by sign-app.sh, smoke-app.sh and dmg.sh from apps/roam-mac: two
# settings with Xcode's names, as pi-roam-mac-release.yml sets them from its RELEASE_TEAM and RELEASE_IDENTITY
# (ERNDL-1089), else from an optional .env there, which git ignores:
|||||||| 8c9aa787aa:apps/roam-mac/scripts/release-env.sh
# The release's signing settings (ERNDL-1326), sourced by sign-app.sh, smoke-app.sh and dmg.sh from apps/roam-mac: two
# settings with Xcode's names, as pi-roam-mac-release.yml sets them from its RELEASE_TEAM and RELEASE_IDENTITY
# (ERNDL-1089), else from an optional .env there, which git ignores:
========
# The release's signing identity (ERNDL-1326), sourced by sign-app.sh and dmg.sh from apps/roam-mac: two settings with
# Xcode's names, as pi-roam-mac-release.yml sets them from its RELEASE_TEAM and RELEASE_IDENTITY (ERNDL-1089), else
# from an optional .env there, which git ignores:
>>>>>>>> origin/main:apps/roam-mac/scripts/signing-identity.sh
#
#   DEVELOPMENT_TEAM      the Team ID a release is signed by, e.g. 6R72WLY85S
#   CODE_SIGN_IDENTITY    the kind of certificate, as Xcode names it: "Developer ID Application" for a release
#
# A variable in the environment wins over the file, also when it is empty: both set empty sign ad hoc for one run. The
# file is read, never run: `KEY=value` lines of these two keys (the value may be in double quotes), blank lines and
# comment lines; anything else fails. Signing takes both or neither (neither: ad hoc).

# Loads the two settings from ./.env where the environment does not set them, and checks that a team is a Team ID
# (ten capital letters or digits): a trailing comment in .env would otherwise surface as "no identity of team … # …".
load_signing_settings() {
	if [ -f .env ]; then load_signing_file || return 1; fi
	# Classes, not ranges: a range like A-Z follows the locale's collation in bash 3.2 and lets lower case through.
	local team_id='^[[:upper:][:digit:]]{10}$'
	if [ -n "${DEVELOPMENT_TEAM:-}" ] && ! [[ $DEVELOPMENT_TEAM =~ $team_id ]]; then
		echo "signing-identity: DEVELOPMENT_TEAM is no Team ID: $DEVELOPMENT_TEAM" >&2
		return 1
	fi
}

# Reads ./.env's settings into the environment where it does not set them.
load_signing_file() {
	local line key value
	while IFS= read -r line || [ -n "$line" ]; do
		case "$line" in
			'' | '#'*) continue ;;
			DEVELOPMENT_TEAM=* | CODE_SIGN_IDENTITY=*) ;;
			*) echo "signing-identity: $PWD/.env: not a signing setting: $line" >&2 && return 1 ;;
		esac
		key="${line%%=*}"
		value="${line#*=}"
		case "$value" in
			\"*\") value="${value:1:${#value}-2}" ;;
			\"*) echo "signing-identity: $PWD/.env: a quoted value runs on past its quote: $line" >&2 && return 1 ;;
		esac
		if [ -z "${!key+set}" ]; then export "$key=$value"; fi
	done <.env
}

# Prints the signing identity the settings name, as `<SHA-1> <name>`, as Xcode picks it: `- -` (ad hoc) when neither is
# set, else the one valid code-signing identity in the keychain search list whose name starts with CODE_SIGN_IDENTITY
# and whose certificate's Team ID (its subject's OU) is DEVELOPMENT_TEAM. None or several fail: codesign given a name
# would pick by itself, perhaps another team's certificate of the same kind.
signing_identity() {
	if [ -z "${DEVELOPMENT_TEAM:-}" ] && [ -z "${CODE_SIGN_IDENTITY:-}" ]; then echo "- -" && return 0; fi
	if [ -z "${DEVELOPMENT_TEAM:-}" ] || [ -z "${CODE_SIGN_IDENTITY:-}" ]; then
		echo "signing-identity: set DEVELOPMENT_TEAM and CODE_SIGN_IDENTITY together, or neither for an ad-hoc build" >&2
		return 1
	fi
	local hash name found="" found_name="" certificates
	certificates="$(security find-certificate -a -Z -p)"
	while read -r hash name; do
		case "$name" in "\"$CODE_SIGN_IDENTITY"*) ;; *) continue ;; esac
		# macOS's LibreSSL prints `subject= C=…`, OpenSSL `subject=C=…`.
		awk -v hash="$hash" '/^SHA-1 hash:/ { on = ($3 == hash) } on && /BEGIN CERTIFICATE/ { p = 1 } p { print }
			/END CERTIFICATE/ { p = 0 }' <<<"$certificates" |
			/usr/bin/openssl x509 -noout -subject -nameopt RFC2253 2>/dev/null |
			grep -qE "(^subject= ?|,)OU=$DEVELOPMENT_TEAM(,|\$)" || continue
		# The same identity in two keychains is listed twice.
		[ "$found" != "$hash" ] || continue
		if [ -n "$found" ]; then
			echo "signing-identity: several identities $CODE_SIGN_IDENTITY of team $DEVELOPMENT_TEAM" >&2
			return 1
		fi
		found="$hash"
		found_name="${name:1:${#name}-2}"
	done < <(security find-identity -v -p codesigning | sed -n 's/^ *[0-9][0-9]*) \([0-9A-F]\{40\}\) \(".*"\)$/\1 \2/p')
	if [ -z "$found" ]; then
		# `-v` lists only identities whose certificate chain is complete: a .p12 imported without Apple's Developer ID
		# intermediate on the machine shows up as none.
		echo "signing-identity: no valid identity $CODE_SIGN_IDENTITY of team $DEVELOPMENT_TEAM (a valid one needs its" \
			"certificate chain, Apple's intermediate included, in the keychain search list)" >&2
		return 1
	fi
	echo "$found $found_name"
}
