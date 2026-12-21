# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch): test-scripts.sh sources it first
# scripts/release-keys.sh: a certificate is uploaded only for the pending key, the workflow's team and kind and Apple's
# intermediate, as a .p12 with its chain that the uploaded password opens. The tests read the team from the workflow, as
# the script does, so a change there that breaks the script fails here. gh, curl and security are stand-ins on the PATH
# (below); Apple's CAs are CAs of the test's own with their names (a root, the intermediate the script downloads), and
# the chain is checked by the real openssl. Not tested: upload-notary-key and upload-sparkle-key, whose checks are
# notarytool's and the login keychain's, which stand-ins would only imitate, and `security import`.

team="$(sed -n 's/^  RELEASE_TEAM: //p' ../../.github/workflows/pi-roam-mac-release.yml)"
pending="$scratch/home/.pi-roam-certificate-request"
script="$PWD/scripts/release-keys.sh"

# Runs release-keys.sh with the stand-ins, in a home of the test's own, from the folder the test is in.
release_keys() {
	PATH="$scratch/bin:$PATH" HOME="$scratch/home" "$script" "$@"
}

# The stand-ins: gh keeps each secret's value in $scratch/secrets/<name>; security prints the test root for the
# system's Apple roots and logs anything else; curl prints the test intermediate (DER).
stand_ins() {
	mkdir -p "$scratch/bin" "$scratch/secrets" "$scratch/home"
	cat >"$scratch/bin/gh" <<-EOF
		#!/bin/bash
		[ "\$1 \$2" = "secret set" ] || exit 1
		cat >"$scratch/secrets/\$3"
	EOF
	cat >"$scratch/bin/security" <<-EOF
		#!/bin/bash
		case "\$*" in
			"find-certificate -a -c Apple Root CA -p "*) cat "$scratch/root.pem" ;;
			*) echo "\$*" >>"$scratch/security.log" ;;
		esac
	EOF
	cat >"$scratch/bin/curl" <<-EOF
		#!/bin/bash
		cat "$scratch/intermediate.cer"
	EOF
	chmod +x "$scratch/bin/"*
	printf '[ca]\nbasicConstraints = critical, CA:true\nkeyUsage = critical, keyCertSign, cRLSign\n' >"$scratch/ca.ext"
	ca root "Apple Root CA"
	ca intermediate "Developer ID Certification Authority" root
	openssl x509 -in "$scratch/intermediate.pem" -outform DER -out "$scratch/intermediate.cer"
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
		release_keys request-certificate
}

# Writes to $1 the certificate named $2 of team $3 for the key in $4, issued by the CA $5 (default the intermediate),
# as Apple's .cer (DER).
issue() {
	local ca="${5:-intermediate}"
	openssl req -new -key "$4" -subj "/CN=$2 ($3)/OU=$3/O=Test/C=US" -out "$scratch/issued.csr"
	openssl x509 -req -in "$scratch/issued.csr" -CA "$scratch/$ca.pem" -CAkey "$scratch/$ca.key" -set_serial 7 -days 2 \
		-outform DER -out "$1" 2>/dev/null
}

test_a_certificate_of_the_workflows_team_is_uploaded_with_its_chain() {
	local said password
	stand_ins
	request
	issue "$scratch/apple.cer" "Developer ID Application: Test" "$team" "$pending/key.pem"
	openssl asn1parse -in "$pending/request.csr" | grep -qF "UTF8STRING        :$name" ||
		fail "the request does not name $name: $(openssl req -in "$pending/request.csr" -noout -subject)"
	# From another folder, with a relative path: the script reads the person's files from where they are.
	said="$(cd "$scratch" && expect_success release_keys upload-certificate apple.cer)"
	grep -qF "Certificate: Developer ID Application: Test ($team)" <<<"$said" || fail "no certificate named: $said"
	password="$(cat "$scratch/secrets/MACOS_CERTIFICATE_PASSWORD")"
	base64 --decode <"$scratch/secrets/MACOS_CERTIFICATE_P12" >"$scratch/identity.p12"
	openssl pkcs12 -in "$scratch/identity.p12" -passin "pass:$password" -nodes >"$scratch/identity.pem" 2>/dev/null
	[ "$(grep -c 'BEGIN CERTIFICATE' "$scratch/identity.pem")" = 2 ] || fail "the .p12 holds no chain"
	grep -q 'PRIVATE KEY' "$scratch/identity.pem" || fail "the .p12 holds no key"
	grep -q "^import .*login.keychain-db -P $password -T /usr/bin/codesign\$" "$scratch/security.log" ||
		fail "not imported into the login keychain: $(cat "$scratch/security.log")"
	[ ! -e "$pending" ] || fail "the pending key is still there"
	if grep -qF -e "$password" -e "$(head -c 40 "$scratch/secrets/MACOS_CERTIFICATE_P12")" <<<"$said"; then
		fail "a secret reached the output: $said"
	fi
}

test_a_certificate_of_another_team_kind_or_ca_is_refused() {
	stand_ins
	request
	issue "$scratch/apple.cer" "Developer ID Application: Other" "ABCDEFGHIJ" "$pending/key.pem"
	expect_failure "is of team ABCDEFGHIJ" release_keys upload-certificate "$scratch/apple.cer"
	issue "$scratch/apple.cer" "Apple Development: Test" "$team" "$pending/key.pem"
	expect_failure "not a Developer ID Application certificate" release_keys upload-certificate "$scratch/apple.cer"
	# As Apple's older intermediate: the same name and root, another key.
	ca previous "Developer ID Certification Authority" root
	issue "$scratch/apple.cer" "Developer ID Application: Test" "$team" "$pending/key.pem" previous
	expect_failure 'profile type "G2 Sub-CA"' release_keys upload-certificate "$scratch/apple.cer"
	[ -z "$(ls "$scratch/secrets")" ] || fail "uploaded: $(ls "$scratch/secrets")"
}

test_a_certificate_for_another_key_is_refused() {
	stand_ins
	request
	openssl genrsa -out "$scratch/other.pem" 2048 2>/dev/null
	issue "$scratch/apple.cer" "Developer ID Application: Test" "$team" "$scratch/other.pem"
	expect_failure "is not for the key in $pending" release_keys upload-certificate "$scratch/apple.cer"
	[ -e "$pending/key.pem" ] || fail "the pending key is gone"
}
