# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/app-zip.sh (ERNDL-1089, ERNDL-1383): an app holding Sparkle packs and unpacks with its links, files and
# modes; unpacking refuses a zip with another hash, and one with a name outside Pi.app/ (`..`, absolute, another
# folder), before anything is written.

# Packs the fixture app into $scratch/Pi.zip; prints its sha256.
pack() {
	sparkle_app "$scratch/app/Pi.app"
	scripts/app-zip.sh pack "$scratch/app/Pi.app" "$scratch/Pi.zip"
}

# Adds an entry named $1 to $scratch/Pi.zip (Apple's Python); prints the zip's new sha256.
add_entry() {
	/usr/bin/python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1], "a").writestr(sys.argv[2], "x")' \
		"$scratch/Pi.zip" "$1"
	shasum -a 256 "$scratch/Pi.zip" | cut -c1-64
}

test_an_app_with_sparkle_unpacks_as_packed() {
	local sha256
	sha256="$(pack)"
	expect_success scripts/app-zip.sh unpack "$scratch/Pi.zip" "$sha256" "$scratch/out" >/dev/null
	diff -r --no-dereference "$scratch/app/Pi.app" "$scratch/out/Pi.app" || fail "the unpacked app differs"
	tree() { (cd "$1" && find . -exec stat -f '%Sp %N%SY' {} \; | LC_ALL=C sort); }
	[ "$(tree "$scratch/app/Pi.app")" = "$(tree "$scratch/out/Pi.app")" ] || fail "modes or links differ"
	[ "$(ls -A "$scratch/out")" = Pi.app ] || fail "more than Pi.app in the folder"
}

test_a_zip_with_another_hash_is_refused() {
	pack >/dev/null
	expect_failure "is not the zip with sha256" \
		scripts/app-zip.sh unpack "$scratch/Pi.zip" "$(printf '0%.0s' {1..64})" "$scratch/out"
	[ ! -e "$scratch/out" ] || fail "something was written"
}

test_a_name_outside_pi_app_is_refused() {
	local name sha256
	for name in Pi.app/../evil /tmp/evil Other.app/evil; do
		rm -rf "$scratch/app" "$scratch/Pi.zip" "$scratch/out"
		pack >/dev/null
		sha256="$(add_entry "$name")"
		expect_failure "entries outside Pi.app/: $name" scripts/app-zip.sh unpack "$scratch/Pi.zip" "$sha256" "$scratch/out"
		[ ! -e "$scratch/out" ] || fail "$name: something was written"
	done
}
