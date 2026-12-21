# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's $scratch: test-scripts.sh sources it first
# scripts/unpack-build.sh: a build's tar with the sha256 given unpacks into a fresh folder; another sha256, a folder
# that exists, a ZIP, a link, a name outside the manifest and files/*.tar.gz in lowercase (also one not in lowercase),
# a name twice, a tar whose manifest has another name and one whose files/ has another mode each fail before anything
# is unpacked; a hard link that lists as a regular file fails after, and leaves nothing.

# The modes build-pi-roam packs with, whatever the harness's umask.
umask 022

# $scratch/build.tar of a folder as `pieces:roam:local` writes it (the manifest and one piece), made of tar's arguments
# "$@" in that folder; prints its sha256.
build_tar() {
	mkdir -p "$scratch/build/files"
	echo "{}" >"$scratch/build/manifest.json"
	echo piece >"$scratch/build/files/pi-roam-202612140837.tar.gz"
	rm -f "$scratch/build.tar"
	(cd "$scratch/build" && COPYFILE_DISABLE=1 tar -cf ../build.tar "$@")
	shasum -a 256 "$scratch/build.tar" | cut -c1-64
}

# What unpack-build.sh says of $scratch/build.tar with sha256 $1, into $scratch/out.
unpack() {
	scripts/unpack-build.sh "$scratch/build.tar" "$1" "$scratch/out"
}

test_a_build_s_tar_unpacks_into_a_fresh_folder() {
	local sha256
	sha256="$(build_tar manifest.json files)"
	[ "$(expect_success unpack "$sha256")" = "$scratch/out" ] || fail "it printed no folder"
	[ "$(cat "$scratch/out/files/pi-roam-202612140837.tar.gz")" = piece ] || fail "the piece is not unpacked"
	expect_failure "$scratch/out exists" unpack "$sha256"
}

test_another_sha256_fails() {
	build_tar manifest.json files >/dev/null
	expect_failure "is not the tar with sha256" unpack "$(printf 'a%.0s' {1..64})"
}

test_a_link_fails() {
	local sha256
	mkdir -p "$scratch/build/files"
	ln -s /etc "$scratch/build/files/link.tar.gz"
	sha256="$(build_tar manifest.json files)"
	expect_failure "is not one manifest.json, one files/ and its pieces" unpack "$sha256"
	[ ! -e "$scratch/out" ] || fail "something was unpacked"
}

# Each bad name beside the manifest, files/ and a valid piece, so only the name rule refuses it.
test_a_name_outside_fails() {
	local name sha256
	mkdir -p "$scratch/build/files"
	echo other >"$scratch/build/files/other.tar.gz"
	for name in ../pi-roam.tar.gz files/../pi-roam.tar.gz files/pi-roam.js; do
		sha256="$(build_tar -s ",^files/other\.tar\.gz\$,$name," manifest.json files)"
		expect_failure "is not one manifest.json, one files/ and its pieces" unpack "$sha256"
	done
	[ ! -e "$scratch/out" ] || fail "something was unpacked"
}

test_a_name_twice_fails() {
	local sha256
	sha256="$(build_tar manifest.json files files/pi-roam-202612140837.tar.gz)"
	expect_failure "holds a name twice" unpack "$sha256"
	[ ! -e "$scratch/out" ] || fail "something was unpacked"
}

test_a_name_not_in_lowercase_fails() {
	local sha256
	mkdir -p "$scratch/build/files"
	echo other >"$scratch/build/files/other.tar.gz"
	sha256="$(build_tar -s ',^files/other,files/PI-ROAM-202612140837,' manifest.json files)"
	expect_failure "files/*.tar.gz in lowercase" unpack "$sha256"
}

test_a_manifest_of_another_name_fails() {
	local sha256
	sha256="$(build_tar -s ',^manifest.json$,other.json,' manifest.json files)"
	expect_failure "is not one manifest.json, one files/ and its pieces" unpack "$sha256"
}

test_a_files_folder_of_another_mode_fails() {
	local sha256
	mkdir -p "$scratch/build/files"
	chmod 711 "$scratch/build/files"
	sha256="$(build_tar manifest.json files)"
	expect_failure "is not one manifest.json, one files/ and its pieces" unpack "$sha256"
}

test_a_zip_fails() {
	local sha256
	build_tar manifest.json files >/dev/null
	rm "$scratch/build.tar"
	(cd "$scratch/build" && zip -qr ../build.tar manifest.json files)
	sha256="$(shasum -a 256 "$scratch/build.tar" | cut -c1-64)"
	expect_failure "is no tar" unpack "$sha256"
}

# $scratch/build.tar with files/ of mode $1 holding a piece and a hard link to it whose header carries a size: bsdtar
# lists it as a regular file (`-rw-r--r-- … link to …`) and unpacks it as a second name of the piece; prints its sha256.
linked_tar() {
	/usr/bin/python3 -I - "$scratch/build.tar" "$1" <<-'PYTHON'
		import io, sys, tarfile
		with tarfile.open(sys.argv[1], "w", format=tarfile.PAX_FORMAT) as tar:
		    folder = tarfile.TarInfo("files/")
		    folder.type, folder.mode = tarfile.DIRTYPE, int(sys.argv[2], 8)
		    tar.addfile(folder)
		    for name, data in [("manifest.json", b"{}"), ("files/pi-roam.tar.gz", b"piece")]:
		        entry = tarfile.TarInfo(name)
		        entry.size, entry.mode = len(data), 0o644
		        tar.addfile(entry, io.BytesIO(data))
		    link = tarfile.TarInfo("files/other.tar.gz")
		    link.type, link.linkname, link.mode, link.size = tarfile.LNKTYPE, "files/pi-roam.tar.gz", 0o644, 5
		    header = link.tobuf(tarfile.PAX_FORMAT)
		    tar.fileobj.write(header + b"other".ljust(512, b"\0"))
		    tar.offset += len(header) + 512
	PYTHON
	shasum -a 256 "$scratch/build.tar" | cut -c1-64
}

# Nothing of the tar is left: no folder, no staging folder.
nothing_left() {
	[ ! -e "$scratch/out" ] || fail "something was unpacked"
	[ -z "$(find "$scratch" -name '.unpack-build.*')" ] || fail "the staging folder was left"
}

test_a_hard_link_fails_and_leaves_nothing() {
	expect_failure "holds a hard link: files/" unpack "$(linked_tar 755)"
	nothing_left
}

# Refused by files/'s mode before unpacking; without that check, by the hard-link check, which sees inside files/ too.
test_a_hard_link_in_a_files_folder_without_its_search_bit_fails_and_leaves_nothing() {
	expect_failure "unpack-build: " unpack "$(linked_tar 644)"
	nothing_left
}
