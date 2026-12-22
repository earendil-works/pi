#!/bin/bash
# Uploads the release's keys as secrets of pi-roam-mac-release.yml's GitHub environments (apps/roam-mac/README.md,
# "CI"): the signing environment, which its `sign` job runs in, holds the Developer ID Application certificate with its
# private key (codesign) and the App Store Connect API key (notarytool), once for both variants; each variant's
# environment (apps/roam-mac/README.md, "Variants"), which its publishing jobs run in, holds its own Sparkle key (the
# appcast and the DMG's update signature). Each key is checked against what the workflow trusts before anything is
# uploaded: the certificate against its RELEASE_TEAM and RELEASE_IDENTITY and Apple's Developer ID G2 intermediate, the
# Sparkle key against the variant's <VARIANT>_SPARKLE_PUBLIC_KEY, the notary key by notarytool itself. The environments
# are the workflow's SIGNING_ENVIRONMENT and <VARIANT>_ENVIRONMENT; a variant's app on dl (<VARIANT>_DL_APP) names its
# Sparkle key's keychain account.
#
# Run it yourself in a terminal, never through an agent: no key reaches stdout. Keys go from files and keychain items
# straight into `gh secret set`, which encrypts them on this machine before the upload; the files it makes on the way
# are in a private temporary folder, removed when it ends (the pending signing key alone waits in your home). Run it
# from any folder: file arguments are read from where you are.
#
#   ./scripts/release-keys.sh signing <command>, for the signing environment:
#
#   create-environment                    create it (deployments from main only, no reviewers)
#   request-certificate                   make a signing key and its CSR, to upload to Apple
#   upload-certificate <file.cer>         check Apple's certificate for that key, upload both
#   upload-keychain-certificate           upload the team's existing identity from your login keychain instead, as
#                                         upload-certificate checks it (macOS asks you to allow the keychain's export,
#                                         once for each private key in it)
#   upload-notary-key <AuthKey_ID.p8> <issuer ID>
#                                         check an App Store Connect API key with Apple, upload it
#   status                                the environment's reviewers and branch policy, and which secrets are
#                                         uploaded and when (never their values)
#
#   ./scripts/release-keys.sh <variant> <command>, the variant dev or public, for its environment:
#
#   create-environment                    create it (deployments from main only; the public one with you as a required
#                                         reviewer)
#   make-sparkle-key                      make the variant's Sparkle key pair in your login keychain, upload its
#                                         private key, print its public key (once, for a variant with no key yet)
#   upload-sparkle-key                    upload the variant's Sparkle key in your login keychain (never makes one)
#   status                                as for signing
#
# A command of the other kind is refused, so no key goes to an environment that does not use it. upload-certificate
# also imports the identity into your login keychain (your backup, and local release signing through
# apps/roam-mac/.env), warns unless local signing then finds exactly that one identity, and deletes the pending key.
#
# Needs `gh`, signed in with admin rights on the repository; REPO names another repository (default earendil-works/pi).
set -euo pipefail
unset CDPATH
usage="usage: release-keys.sh signing create-environment | request-certificate | upload-certificate <file.cer>
         | upload-keychain-certificate | upload-notary-key <AuthKey_ID.p8> <issuer ID> | status
       release-keys.sh dev|public create-environment | make-sparkle-key | upload-sparkle-key | status"
fail() {
	echo "release-keys: $*" >&2
	exit 1
}

# apps/roam-mac, absolute: the script never changes folder, so the person's file arguments stay theirs.
app="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=scripts/signing-identity.sh
source "$app/scripts/signing-identity.sh"
REPO="${REPO:-earendil-works/pi}"
WORKFLOW="$(cd "$app/../.." && pwd)/.github/workflows/pi-roam-mac-release.yml"
# Between request-certificate and upload-certificate the private key waits here, readable by you only.
PENDING="$HOME/.pi-roam-certificate-request"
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

# Creates the environment, or sets it again, deploying from main only. The public variant's gets the signed-in gh user
# as a required reviewer, beside those it has (added in GitHub's settings), self-review allowed so one person can
# approve a run they started; the dev variant's has none, so its nightly runs unattended, and the signing one none, as
# a signed build reaches no one until a publishing job, which runs in the variant's, publishes it.
create_environment() {
	local branches protection="" reviewers me environments
	if [ "$TARGET" = public ]; then
		me="$(gh api user --jq .id)"
		environments="$(gh api --paginate "repos/$REPO/environments" --jq '.environments[].name')"
		reviewers="[]"
		if grep -qxF "$ENVIRONMENT" <<<"$environments"; then
			reviewers="$(gh api "repos/$REPO/environments/$ENVIRONMENT" --jq '[.protection_rules[]
				| select(.type == "required_reviewers") | .reviewers[] | {type, id: .reviewer.id}]')"
		fi
		reviewers="$(jq -c --argjson me "$me" '. + [{type: "User", id: $me}] | unique_by([.type, .id])' <<<"$reviewers")"
		protection=", \"reviewers\": $reviewers, \"prevent_self_review\": false"
	fi
	echo "Creating $ENVIRONMENT in $REPO (deployments from main only${protection:+, you among its reviewers})"
	gh api -X PUT "repos/$REPO/environments/$ENVIRONMENT" --input - >/dev/null <<-EOF
		{ "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true }$protection }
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
		fail "$PENDING exists: a request is pending. Finish it with 'signing upload-certificate <file.cer>', or" \
			"delete it."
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
		3. Download the certificate, then upload it:
		   $0 signing upload-certificate ~/Downloads/developerID_application.cer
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
	check_chain "$work/cert.pem" "$work/ca.pem" \
		"Upload $PENDING/request.csr to Apple again, with profile type \"G2 Sub-CA\"."
	echo "Certificate: $identity"
	password="$("$OPENSSL" rand -hex 24)"
	upload_identity "$PENDING/key.pem" "" "$identity" "$password"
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

# Packs the key in file $1 (encrypted with passphrase $2, or "" for none) with $work/cert.pem and Apple's intermediate
# ($work/ca.pem) into $work/identity.p12, named $3 and opened by password $4, and uploads both to the signing
# environment.
upload_identity() {
	# SHA1 and 3DES: `security import` rejects the newer algorithms OpenSSL 3 defaults to.
	printf '%s' "$4" | "$OPENSSL" pkcs12 -export -inkey "$1" -passin fd:3 -in "$work/cert.pem" -certfile "$work/ca.pem" \
		-name "$3" -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 -passout stdin \
		-out "$work/identity.p12" 3<<<"$2"
	echo "Uploading to $ENVIRONMENT"
	base64 -i "$work/identity.p12" | secret MACOS_CERTIFICATE_P12
	printf '%s' "$4" | secret MACOS_CERTIFICATE_PASSWORD
}

# Uploads the identity of the workflow's team and kind already in the login keychain (the one local release signing
# uses), as upload-certificate uploads a new one: exactly one valid identity of them, its certificate issued by Apple's
# Developer ID G2 intermediate. `security export` exports every identity of the keychain, macOS asking the person to
# allow it once per private key; the one whose key the certificate holds is taken out of that export. The keys stay
# encrypted with a passphrase of this run's own in the private scratch folder, and all but the chosen one go as soon as
# it is found.
upload_keychain_certificate() {
	local team kind resolved sha1 identity export_password key_password password key candidate
	team="$(workflow_setting RELEASE_TEAM)"
	kind="$(workflow_setting RELEASE_IDENTITY)"
	scratch
	resolved="$(DEVELOPMENT_TEAM="$team" CODE_SIGN_IDENTITY="$kind" signing_identity 2>&1)" ||
		fail "no identity to upload: ${resolved#signing-identity: }"
	sha1="${resolved%% *}"
	identity="${resolved#* }"
	# The certificate of that SHA-1, as `signing_identity` found it: the first listed, as an identity in two keychains
	# of the search list is listed once in each.
	security find-certificate -a -Z -p | awk -v hash="$sha1" '/^SHA-1 hash:/ { on = ($3 == hash) }
		on && /BEGIN CERTIFICATE/ { p = 1 } p { print } /END CERTIFICATE/ { p = 0 }' |
		"$OPENSSL" x509 -out "$work/cert.pem" 2>/dev/null || fail "the keychain has no certificate $sha1"
	check_chain "$work/cert.pem" "$work/ca.pem" \
		"Check that the keychain's identity is a Developer ID Application certificate of profile type \"G2 Sub-CA\"."
	echo "Certificate: $identity"
	echo "Exporting the login keychain's identities (macOS asks you to allow it, once for each private key there)"
	export_password="$("$OPENSSL" rand -hex 24)"
	security export -k "$HOME/Library/Keychains/login.keychain-db" -t identities -f pkcs12 -P "$export_password" \
		-o "$work/identities.p12" >/dev/null 2>"$work/error" || fail "the keychain was not exported: $(cat "$work/error")"
	key_password="$("$OPENSSL" rand -hex 24)"
	printf '%s' "$export_password" | "$OPENSSL" pkcs12 -in "$work/identities.p12" -nocerts -passin stdin \
		-passout fd:3 -out "$work/keys.pem" 2>"$work/error" 3<<<"$key_password" ||
		fail "the keychain's export cannot be read: $(cat "$work/error")"
	rm -f "$work/identities.p12"
	# Each private key of the export in a file of its own; the one whose public key is the certificate's is its key.
	awk -v dir="$work" '/BEGIN .*PRIVATE KEY/ { n++; p = 1 } p { print > (dir "/key-" n ".pem") }
		/END .*PRIVATE KEY/ { p = 0 }' "$work/keys.pem"
	rm -f "$work/keys.pem"
	"$OPENSSL" x509 -in "$work/cert.pem" -noout -pubkey >"$work/cert.pub"
	key=""
	for candidate in "$work"/key-*.pem; do
		[ -e "$candidate" ] || continue
		if [ -z "$key" ] && "$OPENSSL" pkey -in "$candidate" -passin fd:3 -pubout 3<<<"$key_password" 2>/dev/null |
			cmp -s - "$work/cert.pub"; then
			key="$candidate"
		else
			rm -f "$candidate"
		fi
	done
	[ -n "$key" ] || fail "the export holds no private key of $identity"
	password="$("$OPENSSL" rand -hex 24)"
	upload_identity "$key" "$key_password" "$identity" "$password"
}

# Prints the field $1 of the certificate $2's subject.
subject_field() {
	"$OPENSSL" x509 -in "$2" -noout -subject -nameopt multiline | sed -n "s/^ *$1 *= //p"
}

# Checks that the certificate $1 is issued by Apple's Developer ID G2 intermediate, which it downloads to $2 for the
# .p12, anchored at the Apple roots macOS trusts; a refusal says what to do next, `$3`. A name check would not do: the
# older Developer ID intermediate ("Previous Sub-CA") has the same name, and a certificate of it with the G2
# intermediate fails only in CI's sign job.
check_chain() {
	local said
	curl -fsSL https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer |
		"$OPENSSL" x509 -inform DER -out "$2"
	security find-certificate -a -c "Apple Root CA" -p /System/Library/Keychains/SystemRootCertificates.keychain \
		>"$work/roots.pem"
	# Apple's leaf carries its Developer ID marker as a critical extension OpenSSL does not know; the chain and the
	# validity are still checked.
	said="$("$OPENSSL" verify -ignore_critical -CAfile "$work/roots.pem" -untrusted "$2" "$1" 2>&1)" ||
		fail "the certificate is not issued by Apple's Developer ID G2 intermediate: $said"$'\n'"$3"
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

# The variant's Sparkle public key in the workflow, which its installed apps trust; fails while it has none yet.
trusted_sparkle_key() {
	local trusted
	trusted="$(workflow_setting "${PREFIX}_SPARKLE_PUBLIC_KEY")"
	[[ "$trusted" =~ ^[A-Za-z0-9+/]{43}=$ ]] ||
		fail "pi-roam-mac-release.yml has no Sparkle public key for $VARIANT yet ($trusted): $0 $VARIANT make-sparkle-key" \
			"makes one"
	echo "$trusted"
}

# Makes the variant's first Sparkle key pair, in the login keychain under its account, and uploads the private key.
# Refuses when the account has a key already, or the workflow trusts one: every installed app trusts only the
# workflow's public key, so a new pair would stop their updates.
make_sparkle_key() {
	local trusted public
	if trusted="$(trusted_sparkle_key 2>/dev/null)"; then
		fail "pi-roam-mac-release.yml trusts a Sparkle key for $VARIANT already ($trusted): upload it with" \
			"$0 $VARIANT upload-sparkle-key"
	fi
	[ -x "$GENERATE_KEYS" ] || (cd "$app/PiKit" && swift package resolve >/dev/null)
	if public="$("$GENERATE_KEYS" --account "$SPARKLE_ACCOUNT" -p 2>/dev/null)"; then
		fail "your login keychain has a Sparkle key of account $SPARKLE_ACCOUNT already ($public): put its public key" \
			"into pi-roam-mac-release.yml as ${PREFIX}_SPARKLE_PUBLIC_KEY, then $0 $VARIANT upload-sparkle-key"
	fi
	scratch
	"$GENERATE_KEYS" --account "$SPARKLE_ACCOUNT" >/dev/null 2>"$work/error" ||
		fail "generate_keys made no key: $(cat "$work/error")"
	public="$("$GENERATE_KEYS" --account "$SPARKLE_ACCOUNT" -p)"
	"$GENERATE_KEYS" --account "$SPARKLE_ACCOUNT" -x "$work/sparkle.key" >/dev/null
	echo "Uploading to $ENVIRONMENT"
	secret SPARKLE_PRIVATE_KEY <"$work/sparkle.key"
	cat <<-EOF

		Made the Sparkle key pair of $VARIANT in your login keychain (account $SPARKLE_ACCOUNT). Its public key:

		  $public

		1. Put it into .github/workflows/pi-roam-mac-release.yml as ${PREFIX}_SPARKLE_PUBLIC_KEY, and commit it.
		2. Back up the private key in a password manager: export it with
		   $GENERATE_KEYS --account $SPARKLE_ACCOUNT -x <file>
		   store the file's contents, then delete the file. Without it no build of $VARIANT can update its apps.
	EOF
}

# Never makes a key: every installed app trusts only the workflow's public key, so a new pair would stop their updates
# (a rotation ships one build with the new public key, still signed with the old key: pi-roam-mac-release.yml).
upload_sparkle_key() {
	local trusted public
	trusted="$(trusted_sparkle_key)"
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
	echo "protection:"
	gh api "repos/$REPO/environments/$ENVIRONMENT" --jq '.protection_rules[] | if .type == "required_reviewers"
		then "reviewers: \([.reviewers[] | .reviewer.login // .reviewer.slug] | join(", ")) (self-review \(if
		.prevent_self_review then "prevented" else "allowed" end))" else .type end' | sed 's/^/  /'
	gh api "repos/$REPO/environments/$ENVIRONMENT/deployment-branch-policies" \
		--jq '"branches: \([.branch_policies[] | "\(.type) \(.name)"] | join(", "))"' | sed 's/^/  /'
	echo "secrets:"
	gh secret list --env "$ENVIRONMENT" --repo "$REPO" | sed 's/^/  /'
}

case "${1:-}" in
	signing) ENVIRONMENT="$(workflow_setting SIGNING_ENVIRONMENT)" ;;
	dev | public)
		VARIANT="$1"
		PREFIX="$(tr '[:lower:]' '[:upper:]' <<<"$VARIANT")"
		ENVIRONMENT="$(workflow_setting "${PREFIX}_ENVIRONMENT")"
		# The login keychain's account of the variant's Sparkle key: its app on dl.
		SPARKLE_ACCOUNT="$(workflow_setting "${PREFIX}_DL_APP")"
		;;
	*) echo "$usage" >&2 && exit 1 ;;
esac
TARGET="$1"
shift
case "${1:-}" in
	request-certificate | upload-certificate | upload-keychain-certificate | upload-notary-key)
		[ "$TARGET" = signing ] ||
			fail "the certificate and the notary key are the signing environment's, for both variants: $0 signing $1"
		;;
	make-sparkle-key | upload-sparkle-key)
		[ "$TARGET" != signing ] || fail "a Sparkle key is its variant's environment's: $0 dev|public $1"
		;;
esac
case "${1:-}:$#" in
	create-environment:1) create_environment ;;
	request-certificate:1) request_certificate ;;
	upload-certificate:2) upload_certificate "$2" ;;
	upload-keychain-certificate:1) upload_keychain_certificate ;;
	upload-notary-key:3) upload_notary_key "$2" "$3" ;;
	make-sparkle-key:1) make_sparkle_key ;;
	upload-sparkle-key:1) upload_sparkle_key ;;
	status:1) status ;;
	*) echo "$usage" >&2 && exit 1 ;;
esac
