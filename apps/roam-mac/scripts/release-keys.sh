#!/bin/bash
# Uploads the release's keys as secrets of the GitHub environment that pi-roam-mac-release.yml's `sign` and
# `publish-app` jobs run in: the Developer ID Application certificate with its private key (codesign), the App Store
# Connect API key (notarytool), and the channels' Sparkle key (the appcast and the DMG's update signature). Each key is
# checked against what the workflow trusts before anything is uploaded: the certificate against its RELEASE_TEAM and
# RELEASE_IDENTITY and Apple's Developer ID G2 intermediate, the Sparkle key against its RELEASE_SPARKLE_PUBLIC_KEY, the
# notary key by notarytool itself.
#
# Run it yourself in a terminal, never through an agent: no key reaches stdout. Keys go from files and keychain items
# straight into `gh secret set`, which encrypts them on this machine before the upload; the files it makes on the way
# are in a private temporary folder, removed when it ends (the pending signing key alone waits in your home). Run it
# from any folder: file arguments are read from where you are.
#
#   ./scripts/release-keys.sh create-environment       create the GitHub environment (deployments from main only)
#   ./scripts/release-keys.sh request-certificate      make a signing key and its CSR, to upload to Apple
#   ./scripts/release-keys.sh upload-certificate <file.cer>
#                                                      check Apple's certificate for that key, upload both to GitHub
#   ./scripts/release-keys.sh upload-notary-key <AuthKey_ID.p8> <issuer ID>
#                                                      check an App Store Connect API key with Apple, upload it
#   ./scripts/release-keys.sh upload-sparkle-key       upload the Sparkle key in your login keychain (never makes one)
#   ./scripts/release-keys.sh status                   list which secrets are uploaded and when (never their values)
#
# upload-certificate also imports the identity into your login keychain (your backup, and local release signing
# through apps/roam-mac/.env), warns unless local signing then finds exactly that one identity, and deletes the pending
# key.
#
# Needs `gh`, signed in with admin rights on the repository; REPO names another repository (default earendil-works/pi).
set -euo pipefail
unset CDPATH
usage="usage: release-keys.sh create-environment | request-certificate | upload-certificate <file.cer>
       | upload-notary-key <AuthKey_ID.p8> <issuer ID> | upload-sparkle-key | status"
fail() {
	echo "release-keys: $*" >&2
	exit 1
}

# apps/roam-mac, absolute: the script never changes folder, so the person's file arguments stay theirs.
app="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/signing-identity.sh
source "$app/scripts/signing-identity.sh"
REPO="${REPO:-earendil-works/pi}"
# p2-mac's name: dl.earendil.com takes uploads only from a run in this environment (earendil-pkg's src/dl/config.ts),
# so it changes there and in the workflow together.
ENVIRONMENT=p2-mac-release
WORKFLOW="$(cd "$app/../.." && pwd)/.github/workflows/pi-roam-mac-release.yml"
# Between request-certificate and upload-certificate the private key waits here, readable by you only.
PENDING="$HOME/.pi-roam-certificate-request"
# The login keychain's account of the Sparkle key, p2-mac's: the nightly reuses its key pair.
SPARKLE_ACCOUNT=pi-mac
GENERATE_KEYS="$app/PiKit/.build/artifacts/sparkle/Sparkle/bin/generate_keys"
# macOS's LibreSSL: its pkcs12 writes the formats `security import` reads (below).
OPENSSL=/usr/bin/openssl

# Stores stdin as the environment's secret $1.
secret() {
	gh secret set "$1" --env "$ENVIRONMENT" --repo "$REPO" >/dev/null
	echo "  secret $1 set"
}

# Prints the workflow's setting $1 (a top-level `env:` entry), which signing and verify check against.
workflow_setting() {
	local value
	value="$(sed -n "s/^  $1: //p" "$WORKFLOW")"
	[ -n "$value" ] || fail "pi-roam-mac-release.yml sets no $1"
	echo "$value"
}

# A private folder for this run's intermediate files, $work, removed on exit.
scratch() {
	work="$(mktemp -d)"
	chmod 700 "$work"
	trap 'rm -rf "$work"' EXIT
}

create_environment() {
	local branches
	echo "Creating $ENVIRONMENT in $REPO (deployments from main only)"
	gh api -X PUT "repos/$REPO/environments/$ENVIRONMENT" --input - >/dev/null <<-EOF
		{ "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
	EOF
	branches="$(gh api "repos/$REPO/environments/$ENVIRONMENT/deployment-branch-policies" \
		--jq '.branch_policies[].name')"
	if ! grep -qx main <<<"$branches"; then
		gh api -X POST "repos/$REPO/environments/$ENVIRONMENT/deployment-branch-policies" -f name=main -f type=branch \
			>/dev/null
	fi
	echo "  done"
}

# The key and its CSR are made in a folder beside $PENDING (on its volume, so the last step is a rename) that becomes
# $PENDING once both exist: a failed run leaves no key without its request.
request_certificate() {
	[ ! -e "$PENDING" ] ||
		fail "$PENDING exists: a request is pending. Finish it with 'upload-certificate <file.cer>', or delete it."
	local name email request said
	read -r -p "Your name (as on the Apple developer account): " name
	read -r -p "Your Apple ID email: " email
	request="$(mktemp -d "$PENDING.XXXXXX")"
	trap 'rm -rf "$request"' EXIT
	# genrsa's stderr is progress dots, shown only when it fails.
	said="$(umask 077 && "$OPENSSL" genrsa -out "$request/key.pem" 2048 2>&1)" || fail "no key made: $said"
	"$OPENSSL" req -new -utf8 -key "$request/key.pem" -out "$request/request.csr" \
		-subj "/emailAddress=$(subject_value "$email")/CN=$(subject_value "$name")/C=AT"
	mv "$request" "$PENDING"
	trap - EXIT
	cat <<-EOF

		Wrote $PENDING/request.csr (the private key stays next to it).
		1. Open https://developer.apple.com/account/resources/certificates/add (as the team's Account Holder).
		2. Choose "Developer ID Application", profile type "G2 Sub-CA", and upload request.csr.
		3. Download the certificate, then run:
		   $0 upload-certificate ~/Downloads/developerID_application.cer
	EOF
}

# Prints $1 escaped for openssl's -subj, which splits at "/" and reads "\" as an escape, so the subject holds it as
# typed (-utf8 above keeps letters beyond ASCII).
subject_value() {
	local value="${1//\\/\\\\}"
	printf "%s\n" "${value//\//\\/}"
}

upload_certificate() {
	local cer="$1" team kind said key_hash cert_hash identity unit password
	[ -e "$PENDING/key.pem" ] || fail "no pending key in $PENDING; run request-certificate first"
	team="$(workflow_setting RELEASE_TEAM)"
	kind="$(workflow_setting RELEASE_IDENTITY)"
	scratch
	said="$("$OPENSSL" x509 -inform DER -in "$cer" -out "$work/cert.pem" 2>&1)" ||
		fail "$cer is no certificate (DER): $said"
	key_hash="$("$OPENSSL" rsa -in "$PENDING/key.pem" -noout -modulus | shasum -a 256)"
	cert_hash="$("$OPENSSL" x509 -in "$work/cert.pem" -noout -modulus | shasum -a 256)"
	[ "$key_hash" = "$cert_hash" ] || fail "$cer is not for the key in $PENDING"
	identity="$(subject_field commonName "$work/cert.pem")"
	unit="$(subject_field organizationalUnitName "$work/cert.pem")"
	# What signing-identity.sh's signing_identity picks: the kind's name, the Team ID as the subject's OU.
	case "$identity" in "$kind: "*) ;; *) fail "not a $kind certificate: $identity" ;; esac
	[ "$unit" = "$team" ] || fail "$identity is of team $unit, pi-roam-mac-release.yml signs with team $team"
	check_chain "$work/cert.pem" "$work/ca.pem"
	echo "Certificate: $identity"

	password="$("$OPENSSL" rand -hex 24)"
	# SHA1 and 3DES: `security import` rejects the newer algorithms OpenSSL 3 defaults to.
	printf '%s' "$password" | "$OPENSSL" pkcs12 -export -inkey "$PENDING/key.pem" -in "$work/cert.pem" \
		-certfile "$work/ca.pem" -name "$identity" -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 \
		-passout stdin -out "$work/identity.p12"

	echo "Uploading to $ENVIRONMENT"
	base64 -i "$work/identity.p12" | secret MACOS_CERTIFICATE_P12
	printf '%s' "$password" | secret MACOS_CERTIFICATE_PASSWORD

	security import "$work/identity.p12" -k "$HOME/Library/Keychains/login.keychain-db" -P "$password" \
		-T /usr/bin/codesign >/dev/null
	echo "  imported into your login keychain"
	rm -rf "$PENDING"
	echo "  removed $PENDING"
	# The upload is done, so only a warning: local signing (.env) needs exactly one valid identity of the team and kind.
	if ! said="$(DEVELOPMENT_TEAM="$team" CODE_SIGN_IDENTITY="$kind" signing_identity 2>&1)"; then
		echo "warning: local release signing fails: ${said#signing-identity: }" >&2
		echo "  If it found several: after a renewal the old certificate, still valid, is in your login keychain" \
			"too; delete it in Keychain Access." >&2
	fi
}

# Prints the field $1 of the certificate $2's subject.
subject_field() {
	"$OPENSSL" x509 -in "$2" -noout -subject -nameopt multiline | sed -n "s/^ *$1 *= //p"
}

# Checks that the certificate $1 is issued by Apple's Developer ID G2 intermediate, which it downloads to $2 for the
# .p12, anchored at the Apple roots macOS trusts. A name check would not do: the older Developer ID intermediate
# ("Previous Sub-CA") has the same name, and a certificate of it with the G2 intermediate fails only in CI's sign job.
check_chain() {
	local said
	curl -fsSL https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer |
		"$OPENSSL" x509 -inform DER -out "$2"
	security find-certificate -a -c "Apple Root CA" -p /System/Library/Keychains/SystemRootCertificates.keychain \
		>"$work/roots.pem"
	said="$("$OPENSSL" verify -CAfile "$work/roots.pem" -untrusted "$2" "$1" 2>&1)" ||
		fail "the certificate is not issued by Apple's Developer ID G2 intermediate: $said"$'\n'"Upload" \
			"$PENDING/request.csr to Apple again, with profile type \"G2 Sub-CA\"."
}

upload_notary_key() {
	local key="$1" issuer="$2" key_id said
	[ -f "$key" ] || fail "$key is missing"
	key_id="$(basename "$key" .p8)"
	key_id="${key_id#AuthKey_}"
	echo "Checking key $key_id with notarytool"
	# Its stdout, the account's submissions, is not needed; its stderr says why a check failed.
	said="$(xcrun notarytool history --key "$key" --key-id "$key_id" --issuer "$issuer" 2>&1 >/dev/null)" ||
		fail "could not check the key with notarytool: $said"$'\n'"Check the key file, its ID ($key_id) and" \
			"the issuer ID."
	echo "Uploading to $ENVIRONMENT"
	base64 -i "$key" | secret APPLE_NOTARY_KEY
	printf '%s' "$key_id" | secret APPLE_NOTARY_KEY_ID
	printf '%s' "$issuer" | secret APPLE_NOTARY_ISSUER
	echo "Apple lets you download $key once: keep it in a password manager, then delete it here."
}

# Never makes a key: every installed app trusts only the workflow's public key, so a new pair would stop their updates
# (a rotation ships one build with the new public key, still signed with the old key: pi-roam-mac-release.yml).
upload_sparkle_key() {
	local trusted public
	trusted="$(workflow_setting RELEASE_SPARKLE_PUBLIC_KEY)"
	[ -x "$GENERATE_KEYS" ] || (cd "$app/PiKit" && swift package resolve >/dev/null)
	scratch
	public="$("$GENERATE_KEYS" --account "$SPARKLE_ACCOUNT" -p 2>"$work/error")" ||
		fail "could not read the Sparkle key of account $SPARKLE_ACCOUNT from your login keychain:" \
			"$(cat "$work/error")"$'\n'"If it is not there, import its backup with" \
			"$GENERATE_KEYS --account $SPARKLE_ACCOUNT -f <file>"
	[ "$public" = "$trusted" ] ||
		fail "the keychain's Sparkle key ($public) is not the one pi-roam-mac-release.yml trusts ($trusted)"
	"$GENERATE_KEYS" --account "$SPARKLE_ACCOUNT" -x "$work/sparkle.key" >/dev/null
	echo "Uploading to $ENVIRONMENT"
	secret SPARKLE_PRIVATE_KEY <"$work/sparkle.key"
}

status() {
	echo "$REPO, environment $ENVIRONMENT"
	echo "secrets:"
	gh secret list --env "$ENVIRONMENT" --repo "$REPO" | sed 's/^/  /'
}

case "${1:-}:$#" in
	create-environment:1) create_environment ;;
	request-certificate:1) request_certificate ;;
	upload-certificate:2) upload_certificate "$2" ;;
	upload-notary-key:3) upload_notary_key "$2" "$3" ;;
	upload-sparkle-key:1) upload_sparkle_key ;;
	status:1) status ;;
	*) echo "$usage" >&2 && exit 1 ;;
esac
