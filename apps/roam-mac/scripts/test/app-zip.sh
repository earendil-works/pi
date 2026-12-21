# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's $scratch: test-scripts.sh sources it first
# scripts/app-zip.sh on a small hand-made app: it unpacks with the files, links and modes it was packed with; a zip
# with another hash, or with a name outside Pi Roam.app, is refused before anything is written.

# Makes $scratch/app/Pi Roam.app: an executable, a plain file and a relative link to a folder, the app's own folder
# with a mode of its own; then packs it into $scratch/Pi-Roam.zip and prints the sha256 app-zip.sh printed.
pack() {
	local app="$scratch/app/Pi Roam.app"
	mkdir -p "$app/Contents/MacOS"
	printf '#!/bin/sh\necho Pi Roam\n' >"$app/Contents/MacOS/Pi Roam"
	chmod 755 "$app/Contents/MacOS/Pi Roam"
	echo '<plist/>' >"$app/Contents/Info.plist"
	ln -s MacOS "$app/Contents/Current"
	[ -z "${1:-}" ] || echo x >"$app/$1"
	chmod 750 "$app"
	scripts/app-zip.sh pack "$app" "$scratch/Pi-Roam.zip"
}

# Each entry of the folder $1, itself included, with its mode; links not followed.
modes() { (cd "$1" && find . -exec stat -f '%p %N' {} + | sort); }

# Unpacking $scratch/Pi-Roam.zip as sha256 $1 must fail, saying $2, with no folder written.
expect_refused() {
	expect_failure "$2" scripts/app-zip.sh unpack "$scratch/Pi-Roam.zip" "$1" "$scratch/out"
	[ ! -e "$scratch/out" ] || fail "wrote its folder"
}

test_an_app_unpacks_with_the_files_links_and_modes_it_was_packed_with() {
	local sha256
	sha256="$(pack)"
	[ "$(expect_success scripts/app-zip.sh unpack "$scratch/Pi-Roam.zip" "$sha256" "$scratch/out")" = \
		"$scratch/out/Pi Roam.app" ] || fail "it printed no app"
	diff -r --no-dereference "$scratch/app/Pi Roam.app" "$scratch/out/Pi Roam.app" || fail "other files"
	[ "$(modes "$scratch/out/Pi Roam.app")" = "$(modes "$scratch/app/Pi Roam.app")" ] || fail "other modes"
	[ "$(ls "$scratch/out")" = "Pi Roam.app" ] || fail "other entries: $(ls "$scratch/out")"
}

test_a_zip_with_another_hash_is_refused() {
	pack >/dev/null
	expect_refused "$(printf '0%.0s' {1..64})" "is not the zip with sha256"
}

test_a_zip_with_a_name_outside_pi_roam_app_is_refused() {
	local name file
	for name in "Pi Roam.app/../evil" "/private/tmp/evil" "Other.app/evil"; do
		rm -rf "$scratch/app" "$scratch/Pi-Roam.zip"
		# A file beside the app's own whose path is as long as $name (12: `Pi Roam.app/`): the zip's bytes of the one
		# are replaced by the other's (no zip tool writes such a name), in the entry's header and in the zip's directory.
		file="$(printf 'x%.0s' $(seq $((${#name} - 12))))"
		pack "$file" >/dev/null
		FROM="Pi Roam.app/$file" TO="$name" perl -0777 -pi -e 's/\Q$ENV{FROM}\E/$ENV{TO}/g' "$scratch/Pi-Roam.zip"
		expect_refused "$(shasum -a 256 "$scratch/Pi-Roam.zip" | cut -c1-64)" "entries outside Pi Roam.app/: $name"
	done
}
