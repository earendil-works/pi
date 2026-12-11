# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/settle-images.sh (ERNDL-1384): it waits while a disk image in the folder is attached and returns once it is
# not, fails naming it at its deadline, does not wait for images attached from elsewhere, and fails when it cannot list
# the attached images.

mount_point="$scratch/mount"

# A DMG of a small folder at $1, attached read-only at $mount_point, which the test's end detaches.
attached_image() {
	mkdir -p "$scratch/source/Pi.app" "$mount_point" "$(dirname "$1")"
	echo build >"$scratch/source/Pi.app/build.txt"
	hdiutil create -quiet -volname Pi -srcfolder "$scratch/source" -fs HFS+ -format ULMO "$1"
	hdiutil attach -quiet -nobrowse -readonly -noautoopen -mountpoint "$mount_point" "$1"
	# A test that detached it already: this detach fails, and is no failure of the test.
	trap 'hdiutil detach -quiet -force "$mount_point" 2>/dev/null || true; rm -rf "$scratch"' EXIT
}

test_an_image_in_the_folder_is_waited_for_until_it_is_detached() {
	local started
	attached_image "$scratch/folder/Pi.dmg"
	(sleep 2 && hdiutil detach -quiet "$mount_point") &
	started=$SECONDS
	expect_success scripts/settle-images.sh "$scratch/folder" 30 >/dev/null
	[ $((SECONDS - started)) -ge 1 ] || fail "returned while the image was attached"
	wait
}

test_an_image_still_attached_at_the_deadline_fails_named() {
	attached_image "$scratch/folder/Pi.dmg"
	expect_failure "folder/Pi.dmg" scripts/settle-images.sh "$scratch/folder" 1
}

test_an_image_elsewhere_is_not_waited_for() {
	attached_image "$scratch/elsewhere/Pi.dmg"
	mkdir -p "$scratch/folder"
	expect_success scripts/settle-images.sh "$scratch/folder" 1 >/dev/null
}

test_a_failing_hdiutil_info_fails_the_wait() {
	mkdir -p "$scratch/folder" "$scratch/bin"
	printf '#!/bin/sh\nexit 1\n' >"$scratch/bin/hdiutil"
	chmod +x "$scratch/bin/hdiutil"
	PATH="$scratch/bin:$PATH" expect_failure "hdiutil info failed" scripts/settle-images.sh "$scratch/folder" 1
}
