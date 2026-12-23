#!/bin/bash
# Run it yourself in a terminal, never through an agent: it uploads the Mac release's keys as secrets of
# pi-roam-mac-release.yml's GitHub environments, and no key reaches its output.
#
#   signing      the Developer ID certificate and the notary key, for both variants (SIGNING_ENVIRONMENT: sign's)
#   dev|public   the variant's Sparkle key (<VARIANT>_ENVIRONMENT: its publishing jobs')
#
# A key is checked against what the workflow trusts before it is uploaded (the certificate against RELEASE_TEAM,
# RELEASE_IDENTITY and Apple's Developer ID G2 intermediate, a Sparkle key against <VARIANT>_SPARKLE_PUBLIC_KEY, the
# notary key by notarytool), and only to an environment that deploys from the branch main only, the public one with a
# required reviewer: GitHub creates an environment a job names unprotected. Keys go from files and keychain items
# straight into `gh secret set`; files made on the way are in a private temporary folder, removed at the end (the
# pending signing key alone waits in your home). File arguments are read from where you are.
#
#   ./scripts/release-keys.sh signing create-environment | request-certificate | upload-certificate <file.cer>
#     | upload-keychain-certificate | upload-notary-key <AuthKey_ID.p8> <issuer ID> | status
#   ./scripts/release-keys.sh dev|public create-environment | make-sparkle-key | upload-sparkle-key | status
#
#   create-environment           set the environment to deploy from the branch main only, the public one with you
#                                among its required reviewers
#   request-certificate          make a signing key and its CSR, to upload to Apple
#   upload-certificate           check Apple's certificate for that key, upload both, import them into your login
#                                keychain (your backup, and local signing through .env), remove the pending key
#   upload-keychain-certificate  upload the team's identity in your login keychain instead (macOS asks you to allow the
#                                export, once per private key there)
#   upload-notary-key            check an App Store Connect API key with Apple, upload it
#   make-sparkle-key             make the variant's first Sparkle key pair in your login keychain, upload its private
#                                key, print its public key
#   upload-sparkle-key           upload the variant's Sparkle key in your login keychain (never makes one)
#   status                       the environment's reviewers and branch policies, its secrets' names and dates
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
LOGIN_KEYCHAIN="$HOME/Library/Keychains/login.keychain-db"
# macOS's LibreSSL: its pkcs12 writes the formats `security import` reads (below).
OPENSSL=/usr/bin/openssl
# An environment's deployments from its branch policies only, which create-environment sets.
MAIN_ONLY='{"protected_branches":false,"custom_branch_policies":true}'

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

# Sets the environment to deploy from its branch policies only and adds the policy branch main. Its reviewers stay (a
# PUT replaces its whole protection, so it names them again); the public one gets you too, self-review allowed so you
# can approve your own run. Another branch or tag policy fails, for you to remove.
create_environment() {
	local settings me=null policies others
	settings="$(environment_settings)"
	[ "$TARGET" != public ] || me="$(gh api user --jq .id)"
	echo "Setting $ENVIRONMENT in $REPO: deployments from the branch main only$([ "$me" = null ] ||
		echo ", you among its reviewers")"
	jq -c --argjson me "$me" --argjson policy "$MAIN_ONLY" '
		[.protection_rules[]? | select(.type == "required_reviewers")] as $rules
		| ([$rules[].reviewers[] | {type, id: .reviewer.id}] + if $me then [{type: "User", id: $me}] else [] end
			| unique_by([.type, .id])) as $reviewers
		| {deployment_branch_policy: $policy}
		+ if $reviewers == [] then {} else {reviewers: $reviewers,
			prevent_self_review: (if $me then false else ($rules[0].prevent_self_review // false) end)} end' \
		<<<"$settings" | gh api -X PUT "repos/$REPO/environments/$ENVIRONMENT" --input - >/dev/null
	policies="$(branch_policies)"
	if ! grep -qx "branch main" <<<"$policies"; then
		gh api -X POST "repos/$REPO/environments/$ENVIRONMENT/deployment-branch-policies" -f name=main -f type=branch \
			>/dev/null
	fi
	others="$(grep -vx "branch main" <<<"$policies" | paste -sd, - || true)"
	[ -z "$others" ] || fail "$ENVIRONMENT also deploys from $others: remove that in the repository's Settings ›" \
		"Environments › $ENVIRONMENT, then run create-environment again"
	echo "  done"
}

# Refuses unless the environment deploys from the branch main only and, the public one, waits for a required reviewer.
require_protection() {
	local settings policies first="run $0 $TARGET create-environment first"
	settings="$(environment_settings)"
	[ "$settings" != '{}' ] || fail "$ENVIRONMENT does not exist: $first"
	jq -e --argjson policy "$MAIN_ONLY" '.deployment_branch_policy == $policy' <<<"$settings" >/dev/null ||
		fail "$ENVIRONMENT does not deploy from its branch policies only: $first"
	policies="$(branch_policies)"
	[ "$policies" = "branch main" ] ||
		fail "$ENVIRONMENT deploys from $(paste -sd, - <<<"${policies:-nothing}"), not the branch main only: $first"
	[ "$TARGET" != public ] || jq -e 'any(.protection_rules[]?; .type == "required_reviewers"
		and (.reviewers | length) > 0)' <<<"$settings" >/dev/null || fail "$ENVIRONMENT has no required reviewer: $first"
}

# The environment as GitHub lists it (its branch policy and protection rules), `{}` when it does not exist. GitHub's
# environment names ignore case: one in another case fails, as a PUT would change it unseen.
environment_settings() {
	local listed found
	listed="$(gh api --paginate "repos/$REPO/environments?per_page=100" --jq '.environments[]')" || exit 1
	found="$(jq -sc --arg name "$ENVIRONMENT" '[.[] | select((.name | ascii_downcase) == ($name | ascii_downcase))]
		| .[0] // {}' <<<"$listed")"
	[ "$found" = '{}' ] || [ "$(jq -r .name <<<"$found")" = "$ENVIRONMENT" ] ||
		fail "the environment $(jq -r .name <<<"$found") is $ENVIRONMENT in another case: rename it to" \
			"$ENVIRONMENT in the repository's Settings › Environments"
	echo "$found"
}

# The environment's branch policies, a line `<type> <name>` each.
branch_policies() {
	gh api --paginate "repos/$REPO/environments/$ENVIRONMENT/deployment-branch-policies?per_page=100" \
		--jq '.branch_policies[] | "\(.type) \(.name)"'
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
	local cer="$1" team kind said key_hash cert_hash identity unit password sha1
	require_protection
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
	# An earlier upload of this certificate imported it already, and a second import fails. A failed import keeps the
	# pending key: it is then the only copy of the private key outside GitHub.
	sha1="$("$OPENSSL" x509 -in "$work/cert.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')"
	if grep -qF " $sha1 " <<<"$(security find-identity -p codesigning "$LOGIN_KEYCHAIN")"; then
		echo "  in your login keychain already"
	elif said="$(security import "$work/identity.p12" -k "$LOGIN_KEYCHAIN" -P "$password" -T /usr/bin/codesign \
		2>&1)"; then
		echo "  imported into your login keychain"
	else
		echo "warning: not imported into your login keychain: $said" >&2
		echo "  The private key stays in $PENDING/key.pem: import it and the certificate in Keychain Access, then" \
			"delete $PENDING." >&2
		return
	fi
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

# Uploads the login keychain's one valid identity of the workflow's team and kind (local signing's), checked as
# upload-certificate checks a new one. `security export` exports every identity, so the key that matches the certificate
# is kept and the others deleted at once, all encrypted with this run's own passphrase.
upload_keychain_certificate() {
	local team kind resolved sha1 identity export_password key_password password key candidate
	require_protection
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
	security export -k "$LOGIN_KEYCHAIN" -t identities -f pkcs12 -P "$export_password" \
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
	require_protection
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
	require_protection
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
	require_protection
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
	local settings
	settings="$(environment_settings)"
	echo "$REPO, environment $ENVIRONMENT"
	[ "$settings" != '{}' ] || fail "$ENVIRONMENT does not exist: $0 $TARGET create-environment"
	echo "protection:"
	jq -r '.protection_rules[]? | if .type == "required_reviewers" then "reviewers: \([.reviewers[]
		| .reviewer.login // .reviewer.slug] | join(", ")) (self-review \(if .prevent_self_review then "prevented"
		else "allowed" end))" else .type end' <<<"$settings" | sed 's/^/  /'
	case "$(jq -r '.deployment_branch_policy | if . == null then "any" elif .protected_branches then "protected"
		else "policies" end' <<<"$settings")" in
		any) echo "  branches: any" ;;
		protected) echo "  branches: protected ones" ;;
		*) echo "  branches: $(branch_policies | paste -sd, -)" ;;
	esac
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
