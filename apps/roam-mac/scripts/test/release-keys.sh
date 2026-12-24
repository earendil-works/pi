# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): test-scripts.sh sources it first
# scripts/release-keys.sh. The tests read the team and the environments from the workflow, as the script does, so a
# change there that breaks the script fails here. gh, curl and security are stand-ins on the PATH (below); Apple's CAs
# are CAs of the test's own with their names (a root, the intermediate the script downloads), and the chain is checked
# by the real openssl. Not tested: upload-notary-key, make-sparkle-key and the upload of a Sparkle key the workflow
# trusts, whose checks are notarytool's and the login keychain's, which stand-ins would only imitate, and a real
# `security import`.

workflow=../../.github/workflows/pi-roam-mac-release.yml
team="$(sed -n 's/^  RELEASE_TEAM: //p' "$workflow")"
signing_environment="$(sed -n 's/^  SIGNING_ENVIRONMENT: //p' "$workflow")"
dev_environment="$(sed -n 's/^  DEV_ENVIRONMENT: //p' "$workflow")"
public_environment="$(sed -n 's/^  PUBLIC_ENVIRONMENT: //p' "$workflow")"
pending="$scratch/home/.pi-roam-certificate-request"
script="$PWD/scripts/release-keys.sh"

# Runs release-keys.sh with the stand-ins, in a home and a temporary folder of the test's own, from the folder the test
# is in.
release_keys() {
	PATH="$scratch/bin:$PATH" HOME="$scratch/home" TMPDIR="$scratch/tmp" "$script" "$@"
}

# Fails unless the script left nothing in its temporary folder.
left_nothing() {
	[ -z "$(ls -A "$scratch/tmp")" ] || fail "left in TMPDIR: $(ls -AR "$scratch/tmp")"
}

# The stand-ins: gh keeps each secret's value in $scratch/secrets/<environment>/<name> (`gh secret set <name> --env
# <environment> --repo <repository>`) and lists none; its `api` answers a read from
# $scratch/api/<path without its query, `/` as `_`>.json through its `--jq` (none there: GitHub's 404) and logs a
# write, `<method> <path> <body>`, in $scratch/api.log; security prints the test root for the system's Apple roots, the
# identities and certificates `keychain` lists, the login keychain's identities from $scratch/login-identities.txt,
# exports that keychain (a real one of the test's own, through the real `security`, its password kept in
# $scratch/export-password), logs an import (failing it while $scratch/import-fails exists) and anything else; curl
# prints the test intermediate (DER). The signing environment is set up as create-environment leaves it.
stand_ins() {
	mkdir -p "$scratch/bin" "$scratch/secrets" "$scratch/home" "$scratch/api" "$scratch/tmp"
	cat >"$scratch/bin/gh" <<-EOF
		#!/bin/bash
		if [ "\$1 \$2 \$4" = "secret set --env" ]; then
			mkdir -p "$scratch/secrets/\$5"
			cat >"$scratch/secrets/\$5/\$3"
			exit
		fi
		[ "\$1 \$2" != "secret list" ] || exit 0
		[ "\$1" = api ] || exit 1
		shift
		method=GET filter=. path="" body=""
		while [ \$# -gt 0 ]; do
			case "\$1" in
				-X) method="\$2" && shift 2 ;;
				--jq) filter="\$2" && shift 2 ;;
				--input) body="\$(cat)" && shift 2 ;;
				-f) body="\$body \$2" && shift 2 ;;
				--paginate) shift ;;
				*) path="\${1%%\\?*}" && shift ;;
			esac
		done
		if [ "\$method" != GET ]; then
			echo "\$method \$path \$(tr -d '\\n\\t ' <<<"\$body")" >>"$scratch/api.log"
			exit
		fi
		[ -f "$scratch/api/\${path//\\//_}.json" ] || exit 1
		jq -r "\$filter" "$scratch/api/\${path//\\//_}.json"
	EOF
	cat >"$scratch/bin/security" <<-EOF
		#!/bin/bash
		case "\$*" in
			"find-certificate -a -c Apple Root CA -p "*) cat "$scratch/root.pem" ;;
			"find-identity -v -p codesigning") cat "$scratch/identities.txt" ;;
			"find-certificate -a -Z -p") cat "$scratch/certificates.txt" ;;
			"find-identity -p codesigning "*) cat "$scratch/login-identities.txt" 2>/dev/null || true ;;
			"import "*)
				echo "\$*" >>"$scratch/security.log"
				[ ! -e "$scratch/import-fails" ] || { echo "security: The specified item could not be imported." >&2 && exit 1; }
				;;
			"export "*)
				while [ \$# -gt 0 ]; do
					case "\$1" in
						-P) password="\$2" && echo "\$2" >"$scratch/export-password" && shift 2 ;;
						-o) out="\$2" && shift 2 ;;
						*) shift ;;
					esac
				done
				/usr/bin/security export -k "$scratch/test.keychain-db" -t identities -f pkcs12 -P "\$password" -o "\$out"
				;;
			*) echo "\$*" >>"$scratch/security.log" ;;
		esac
	EOF
	cat >"$scratch/bin/curl" <<-EOF
		#!/bin/bash
		cat "$scratch/intermediate.cer"
	EOF
	chmod +x "$scratch/bin/"*
	printf '[ca]\nbasicConstraints = critical, CA:true\nkeyUsage = critical, keyCertSign, cRLSign\n' >"$scratch/ca.ext"
	# A leaf carries Apple's Developer ID marker as a critical extension, as Apple's do, which OpenSSL does not know.
	printf '[leaf]\n1.2.840.113635.100.6.1.13 = critical, DER:05:00\n' >>"$scratch/ca.ext"
	ca root "Apple Root CA"
	ca intermediate "Developer ID Certification Authority" root
	openssl x509 -in "$scratch/intermediate.pem" -outform DER -out "$scratch/intermediate.cer"
	environment "$signing_environment" '[]'
}

# Makes the CA $1 ($scratch/$1.key and $1.pem) named $2, issued by the CA $3, or by itself without one.
ca() {
	local by=(-signkey "$scratch/$1.key")
	[ $# = 2 ] || by=(-CA "$scratch/$3.pem" -CAkey "$scratch/$3.key" -set_serial 1)
	openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$2/O=Test" -keyout "$scratch/$1.key" -out "$scratch/$1.csr" \
		2>/dev/null
	openssl x509 -req -in "$scratch/$1.csr" "${by[@]}" -days 2 -extfile "$scratch/ca.ext" -extensions ca \
		-out "$scratch/$1.pem" 2>/dev/null
}

# The person's name: a "/" and a "\" that -subj would read as its own, and letters beyond ASCII.
name='Zoë A/B\C'

# A pending request, as request-certificate leaves it.
request() {
	printf '%s\ntest@example.com\n' "$name" | expect_success_saying "Wrote $pending/request.csr" \
		release_keys signing request-certificate
}

# Writes to $1 the certificate named $2 of team $3 for the key in $4, issued by the CA $5 (default the intermediate)
# with the serial number $6 (default 7), as Apple's .cer (DER).
issue() {
	local ca="${5:-intermediate}"
	openssl req -new -key "$4" -subj "/CN=$2 ($3)/OU=$3/O=Test/C=US" -out "$scratch/issued.csr"
	openssl x509 -req -in "$scratch/issued.csr" -CA "$scratch/$ca.pem" -CAkey "$scratch/$ca.key" \
		-set_serial "${6:-7}" -days 2 -extfile "$scratch/ca.ext" -extensions leaf -outform DER -out "$1" 2>/dev/null
}

# Fails unless the environment $1 holds a .p12 with its chain and key that its password opens, and the output $2 shows
# neither; prints the password.
uploaded() {
	local password
	password="$(cat "$scratch/secrets/$1/MACOS_CERTIFICATE_PASSWORD")"
	base64 --decode <"$scratch/secrets/$1/MACOS_CERTIFICATE_P12" >"$scratch/identity.p12"
	openssl pkcs12 -in "$scratch/identity.p12" -passin "pass:$password" -nodes >"$scratch/identity.pem" 2>/dev/null
	[ "$(grep -c 'BEGIN CERTIFICATE' "$scratch/identity.pem")" = 2 ] || fail "the .p12 of $1 holds no chain"
	grep -q 'PRIVATE KEY' "$scratch/identity.pem" || fail "the .p12 of $1 holds no key"
	if grep -qF -e "$password" -e "$(head -c 40 "$scratch/secrets/$1/MACOS_CERTIFICATE_P12")" <<<"$2"; then
		fail "a secret reached the output: $2"
	fi
	echo "$password"
}

test_a_certificate_of_the_workflows_team_is_uploaded_with_its_chain_to_the_signing_environment() {
	local said password
	stand_ins
	request
	issue "$scratch/apple.cer" "Developer ID Application: Test" "$team" "$pending/key.pem"
	openssl asn1parse -in "$pending/request.csr" | grep -qF "UTF8STRING        :$name" ||
		fail "the request does not name $name: $(openssl req -in "$pending/request.csr" -noout -subject)"
	# From another folder, with a relative path: the script reads the person's files from where they are.
	said="$(cd "$scratch" && expect_success release_keys signing upload-certificate apple.cer)"
	grep -qF "Certificate: Developer ID Application: Test ($team)" <<<"$said" || fail "no certificate named: $said"
	[ "$(ls "$scratch/secrets")" = "$signing_environment" ] || fail "uploaded to: $(ls "$scratch/secrets")"
	password="$(uploaded "$signing_environment" "$said")"
	grep -q "^import .*login.keychain-db -P $password -T /usr/bin/codesign\$" "$scratch/security.log" ||
		fail "not imported into the login keychain: $(cat "$scratch/security.log")"
	[ "$(grep -c '^import ' "$scratch/security.log")" = 1 ] || fail "imported twice: $(cat "$scratch/security.log")"
	[ ! -e "$pending" ] || fail "the pending key is still there"
}

test_a_certificate_in_the_login_keychain_already_is_not_imported_again_and_its_pending_key_goes() {
	stand_ins
	request
	issue "$scratch/apple.cer" "Developer ID Application: Test" "$team" "$pending/key.pem"
	echo "  1) $(openssl x509 -inform DER -in "$scratch/apple.cer" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g') \
		\"Developer ID Application: Test ($team)\"" >"$scratch/login-identities.txt"
	expect_success_saying "in your login keychain already" release_keys signing upload-certificate "$scratch/apple.cer"
	uploaded "$signing_environment" "" >/dev/null
	! grep -q '^import ' "$scratch/security.log" 2>/dev/null || fail "imported again: $(cat "$scratch/security.log")"
	[ ! -e "$pending" ] || fail "the pending key is still there"
}

test_a_failed_import_after_the_upload_warns_and_keeps_the_pending_key() {
	stand_ins
	request
	issue "$scratch/apple.cer" "Developer ID Application: Test" "$team" "$pending/key.pem"
	touch "$scratch/import-fails"
	expect_success_saying "warning: not imported into your login keychain" release_keys signing upload-certificate \
		"$scratch/apple.cer"
	uploaded "$signing_environment" "" >/dev/null
	[ -e "$pending/key.pem" ] || fail "the pending key, its only copy here, is gone"
}

test_a_certificate_of_another_team_kind_or_ca_is_refused() {
	stand_ins
	request
	issue "$scratch/apple.cer" "Developer ID Application: Other" "ABCDEFGHIJ" "$pending/key.pem"
	expect_failure "is of team ABCDEFGHIJ" release_keys signing upload-certificate "$scratch/apple.cer"
	issue "$scratch/apple.cer" "Apple Development: Test" "$team" "$pending/key.pem"
	expect_failure "not a Developer ID Application certificate" release_keys signing upload-certificate \
		"$scratch/apple.cer"
	# As Apple's older intermediate: the same name and root, another key.
	ca previous "Developer ID Certification Authority" root
	issue "$scratch/apple.cer" "Developer ID Application: Test" "$team" "$pending/key.pem" previous
	expect_failure 'profile type "G2 Sub-CA"' release_keys signing upload-certificate "$scratch/apple.cer"
	[ -z "$(ls "$scratch/secrets")" ] || fail "uploaded: $(ls "$scratch/secrets")"
}

test_a_certificate_for_another_key_is_refused() {
	stand_ins
	request
	openssl genrsa -out "$scratch/other.pem" 2048 2>/dev/null
	issue "$scratch/apple.cer" "Developer ID Application: Test" "$team" "$scratch/other.pem"
	expect_failure "is not for the key in $pending" release_keys signing upload-certificate "$scratch/apple.cer"
	[ -e "$pending/key.pem" ] || fail "the pending key is gone"
}

test_another_target_is_refused() {
	stand_ins
	expect_failure "usage: release-keys.sh signing" release_keys stable status
	expect_failure "usage: release-keys.sh signing" release_keys request-certificate
}

test_a_signing_key_command_for_a_variant_and_a_sparkle_key_command_for_signing_are_refused() {
	local variant command
	stand_ins
	echo key >"$scratch/AuthKey_TEST.p8"
	for variant in dev public; do
		for command in request-certificate "upload-certificate $scratch/apple.cer" upload-keychain-certificate \
			"upload-notary-key $scratch/AuthKey_TEST.p8 issuer"; do
			# shellcheck disable=SC2086 # the command and its arguments
			expect_failure "the signing environment's, for both variants: $script signing ${command%% *}" \
				release_keys "$variant" $command
		done
	done
	for command in make-sparkle-key upload-sparkle-key; do
		expect_failure "its variant's environment's: $script dev|public $command" release_keys signing "$command"
	done
	[ ! -e "$pending" ] || fail "a request was made"
	[ -z "$(ls "$scratch/secrets")" ] || fail "uploaded: $(ls -R "$scratch/secrets")"
	[ ! -e "$scratch/security.log" ] || fail "the keychain was used: $(cat "$scratch/security.log")"
}

test_a_sparkle_key_is_not_uploaded_while_the_workflow_trusts_none_of_the_variant() {
	local tree="$scratch/repo"
	stand_ins
	# A copy of the script beside a workflow whose dev variant has no key yet.
	mkdir -p "$tree/apps/roam-mac/scripts" "$tree/.github/workflows"
	cp scripts/release-keys.sh scripts/signing-identity.sh "$tree/apps/roam-mac/scripts/"
	environment "$dev_environment" '[]'
	printf '  DEV_DL_APP: pi-roam-mac-dev\n  DEV_ENVIRONMENT: %s\n  DEV_SPARKLE_PUBLIC_KEY: %s\n' \
		"$dev_environment" "none (release-keys.sh dev make-sparkle-key)" >"$tree/.github/workflows/pi-roam-mac-release.yml"
	script="$tree/apps/roam-mac/scripts/release-keys.sh" expect_failure "has no Sparkle public key for dev yet" \
		release_keys dev upload-sparkle-key
	[ -z "$(ls "$scratch/secrets")" ] || fail "uploaded: $(ls -R "$scratch/secrets")"
}

# An environment's deployments from main only, as release-keys.sh sets them (the stand-in's log drops the spaces).
from_main='"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}'

# Lists the environment $1 among the test repository's (with the others listed), deploying from its branch policies $3
# (JSON, default the branch main), with the required reviewers $2 (JSON), self-review prevented, and the deployment
# branch policy $4 (JSON, default its branch policies only).
environment() {
	local path="$scratch/api/repos_earendil-works_pi_environments" policies="${3:-}" policy="${4:-}"
	[ -n "$policies" ] || policies='[{ "name": "main", "type": "branch" }]'
	[ -n "$policy" ] || policy='{ "protected_branches": false, "custom_branch_policies": true }'
	mkdir -p "$scratch/environments"
	jq -n --arg name "$1" --argjson policy "$policy" --argjson reviewers "$2" '{ name: $name,
		deployment_branch_policy: $policy, protection_rules: [{ type: "required_reviewers", prevent_self_review: true,
		reviewers: $reviewers }] }' >"$scratch/environments/$1.json"
	list_environments
	jq -n --argjson policies "$policies" '{ branch_policies: $policies }' >"${path}_$1_deployment-branch-policies.json"
}

# Lists the environment $1 no more.
no_environment() {
	rm "$scratch/environments/$1.json"
	list_environments
}

# GitHub's list of the test repository's environments, those in $scratch/environments.
list_environments() {
	local file
	for file in "$scratch/environments/"*.json; do
		[ ! -e "$file" ] || cat "$file"
	done | jq -s '{ environments: . }' >"$scratch/api/repos_earendil-works_pi_environments.json"
}

test_the_public_environment_gets_you_as_a_reviewer_beside_its_own_and_allows_self_review() {
	local said reviewers='"reviewers":[{"type":"Team","id":7},{"type":"User","id":42}],"prevent_self_review":false'
	stand_ins
	echo '{ "id": 42, "login": "you" }' >"$scratch/api/user.json"
	environment "$public_environment" '[{ "type": "Team", "reviewer": { "id": 7, "slug": "release" } }]'
	expect_success_saying "you among its reviewers" release_keys public create-environment
	grep -qxF "PUT repos/earendil-works/pi/environments/$public_environment {$from_main,$reviewers}" "$scratch/api.log" ||
		fail "the environment as set: $(cat "$scratch/api.log")"
	said="$(expect_success release_keys public status)"
	grep -qF "reviewers: release (self-review prevented)" <<<"$said" || fail "no reviewers: $said"
	grep -qF "branches: branch main" <<<"$said" || fail "no branch policy: $said"
}

test_create_environment_keeps_an_environments_reviewers() {
	local reviewers='"reviewers":[{"type":"Team","id":7}],"prevent_self_review":true'
	stand_ins
	environment "$dev_environment" '[{ "type": "Team", "reviewer": { "id": 7, "slug": "release" } }]'
	expect_success release_keys dev create-environment >/dev/null
	grep -qxF "PUT repos/earendil-works/pi/environments/$dev_environment {$from_main,$reviewers}" "$scratch/api.log" ||
		fail "the environment as set: $(cat "$scratch/api.log")"
}

test_create_environment_adds_the_branch_main_and_refuses_another_branch_or_tag() {
	stand_ins
	environment "$dev_environment" '[]' '[]'
	expect_success release_keys dev create-environment >/dev/null
	grep -qxF "POST repos/earendil-works/pi/environments/$dev_environment/deployment-branch-policies name=maintype=branch" \
		"$scratch/api.log" || fail "main not added: $(cat "$scratch/api.log")"
	environment "$dev_environment" '[]' '[{ "name": "main", "type": "branch" }, { "name": "main", "type": "tag" },
		{ "name": "release/*", "type": "branch" }]'
	expect_failure "also deploys from tag main,branch release/*: remove that" release_keys dev create-environment
}

test_a_key_goes_only_to_an_environment_that_deploys_from_main_only_the_public_one_with_a_reviewer() {
	local p8="$scratch/AuthKey_TEST.p8" first="run $script signing create-environment first"
	stand_ins
	echo key >"$p8"
	environment "$signing_environment" '[]' '[{ "name": "main", "type": "branch" }, { "name": "dev", "type": "branch" }]'
	expect_failure "deploys from branch main,branch dev, not the branch main only: $first" \
		release_keys signing upload-notary-key "$p8" issuer
	environment "$signing_environment" '[]' '[{ "name": "main", "type": "tag" }]'
	expect_failure "deploys from tag main, not the branch main only: $first" release_keys signing upload-notary-key \
		"$p8" issuer
	environment "$signing_environment" '[]' '' 'null'
	expect_failure "does not deploy from its branch policies only: $first" release_keys signing upload-notary-key \
		"$p8" issuer
	no_environment "$signing_environment"
	expect_failure "$signing_environment does not exist: $first" release_keys signing upload-keychain-certificate
	environment "$public_environment" '[]'
	expect_failure "$public_environment has no required reviewer: run $script public create-environment first" \
		release_keys public upload-sparkle-key
	[ -z "$(ls "$scratch/secrets")" ] || fail "uploaded: $(ls -R "$scratch/secrets")"
}

test_the_dev_and_the_signing_environment_get_no_reviewer() {
	local target name
	stand_ins
	for target in dev signing; do
		name="$dev_environment"
		[ "$target" = dev ] || name="$signing_environment"
		environment "$name" '[]'
		expect_success release_keys "$target" create-environment >/dev/null
		grep -qxF "PUT repos/earendil-works/pi/environments/$name {$from_main}" "$scratch/api.log" ||
			fail "the environment as set: $(cat "$scratch/api.log")"
	done
}

# A keychain of the test's own ($scratch/test.keychain-db, never in the search list) and the identities `$@` the
# stand-in security lists as the keychains', each `<label>|<team>|<name>[|<where>]`: its certificate named
# `<name>` with the Team ID `<team>` as its subject's OU, issued by the test intermediate, its key in
# $scratch/<label>.key. `<where>` is `login` (left out: in the keychain the export reads), `twice` (listed twice, as
# an identity in two keychains of the search list is) or `elsewhere` (listed, but in a keychain the export doesn't
# read). The stand-in exports this keychain.
keychain() {
	local entry label team name where sha1 serial=10
	/usr/bin/security create-keychain -p test "$scratch/test.keychain-db"
	/usr/bin/security unlock-keychain -p test "$scratch/test.keychain-db"
	: >"$scratch/identities.txt"
	: >"$scratch/certificates.txt"
	for entry in "$@"; do
		IFS='|' read -r label team name where <<<"$entry"
		openssl genrsa -out "$scratch/$label.key" 2048 2>/dev/null
		openssl req -new -key "$scratch/$label.key" -subj "/CN=$name/OU=$team/O=Test/C=US" -out "$scratch/issued.csr"
		# A serial number of its own: the keychain takes a second certificate of one issuer and serial as the first.
		serial=$((serial + 1))
		openssl x509 -req -in "$scratch/issued.csr" -CA "$scratch/intermediate.pem" -CAkey "$scratch/intermediate.key" \
			-set_serial "$serial" -days 2 -extfile "$scratch/ca.ext" -extensions leaf -out "$scratch/$label.pem" \
			2>/dev/null
		if [ "$where" != elsewhere ]; then
			# SHA1 and 3DES, which `security import` reads.
			/usr/bin/openssl pkcs12 -export -inkey "$scratch/$label.key" -in "$scratch/$label.pem" -passout pass:p \
				-keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 -out "$scratch/$label.p12"
			/usr/bin/security import "$scratch/$label.p12" -k "$scratch/test.keychain-db" -P p -T /usr/bin/security \
				>/dev/null
		fi
		sha1="$(openssl x509 -in "$scratch/$label.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')"
		for _ in $([ "$where" = twice ] && echo 1 2 || echo 1); do
			echo "  1) $sha1 \"$name\"" >>"$scratch/identities.txt"
			{
				echo "SHA-1 hash: $sha1"
				cat "$scratch/$label.pem"
			} >>"$scratch/certificates.txt"
		done
	done
}

# Runs upload-keychain-certificate on `keychain "$@"`'s identities, which must fail saying $1 (`""`: succeed), and
# prints what it said; the keychain removed, and nothing left in the temporary folder, no private key in the output.
from_keychain() {
	local said expected="$1"
	shift
	stand_ins
	keychain "$@"
	if [ -z "$expected" ]; then
		said="$(expect_success release_keys signing upload-keychain-certificate)"
	else
		if said="$(release_keys signing upload-keychain-certificate 2>&1)"; then fail "succeeded: $said"; fi
		grep -qF -- "$expected" <<<"$said" || fail "did not say: $expected"$'\n'"$said"
	fi
	/usr/bin/security delete-keychain "$scratch/test.keychain-db"
	left_nothing
	! grep -qF "PRIVATE KEY" <<<"$said" || fail "a key reached the output: $said"
	echo "$said"
}

# The team's identity, as Apple names it.
mine="mine|$team|Developer ID Application: Test ($team)"

test_the_keychains_identity_of_the_workflows_team_is_uploaded_with_its_chain_and_its_own_key() {
	local said key password
	said="$(from_keychain "" "other|ABCDE12345|Developer ID Application: Other (ABCDE12345)" "$mine")"
	grep -qF "Certificate: Developer ID Application: Test ($team)" <<<"$said" || fail "no certificate named: $said"
	password="$(uploaded "$signing_environment" "$said")"
	# The key packed is the team's identity's, not the other one's, with its certificate.
	key="$(openssl pkey -in "$scratch/identity.pem" -pubout)"
	[ "$key" = "$(openssl pkey -in "$scratch/mine.key" -pubout)" ] || fail "another key was packed"
	openssl pkcs12 -in "$scratch/identity.p12" -passin "pass:$password" -clcerts -nokeys 2>/dev/null |
		openssl x509 -noout -subject | grep -qF "($team)" || fail "another certificate"
	if grep -qF -e "$(sed -n 2p "$scratch/mine.key")" -e "$(cat "$scratch/export-password")" <<<"$said"; then
		fail "the key or the export's password reached the output: $said"
	fi
	[ ! -e "$scratch/security.log" ] || fail "imported or else: $(cat "$scratch/security.log")"
}

test_the_keychains_identity_in_two_keychains_is_packed_with_one_leaf() {
	local said
	said="$(from_keychain "" "$mine|twice")"
	# Its leaf and the intermediate, as `uploaded` counts them.
	uploaded "$signing_environment" "$said" >/dev/null
}

test_two_valid_identities_of_the_team_are_refused_as_several() {
	from_keychain "several identities Developer ID Application of team $team" "$mine" \
		"second|$team|Developer ID Application: Test ($team)" >/dev/null
	[ -z "$(ls "$scratch/secrets")" ] || fail "uploaded: $(ls -R "$scratch/secrets")"
}

test_the_teams_name_on_a_certificate_of_another_team_is_refused() {
	# Named as the team's, the Team ID of its subject's OU another's.
	from_keychain "no valid identity Developer ID Application of team $team" \
		"forged|ABCDE12345|Developer ID Application: Test ($team)" >/dev/null
	[ -z "$(ls "$scratch/secrets")" ] || fail "uploaded: $(ls -R "$scratch/secrets")"
}

test_an_identity_outside_the_login_keychain_is_refused() {
	from_keychain "the export holds no private key of Developer ID Application: Test ($team)" "$mine|elsewhere" \
		"other|ABCDE12345|Developer ID Application: Other (ABCDE12345)" >/dev/null
	[ -z "$(ls "$scratch/secrets")" ] || fail "uploaded: $(ls -R "$scratch/secrets")"
}
