# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $dl): ci/test.sh sources it first
# ci/publish.sh (ERNDL-1710), against a stand-in of dl and of GitHub's token endpoint (ci/test/stand-in-dl.py): the
# bundle first, then the channel's file, each request with a token of its own for dl's origin, the file's sha256 and
# the commit; an answer of 503 is tried again with a new token; any other failure fails at once and publishes no feed;
# a channel another run moved fails it, and so does a feed dl serves otherwise than published. It refuses, before any
# request, a channel file that does not name this bundle, the variant's identity and the release's publisher (a test
# package's), a bundle not named as pack.ps1 names the variant's (PI_VARIANT, Package/variants.conf), a channel not of
# the variant (dev: pi-roam-windows-dev's nightly and test; public: pi-roam-windows' stable), and a job without an OIDC
# token.

sha="$(printf 'a%.0s' {1..40})"
version=2026.1210.314.0
bundle="Pi-Roam-Dev_$version.msixbundle"
# The stand-in's channel publish publishes to.
channel_path=pi-roam-windows-dev/nightly
# The release's publisher, which publish.sh is given; and the identity and publisher the channel's file names.
release_publisher="CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US"
feed_name=Earendil.PiRoamDev
feed_publisher="$release_publisher"

# What publish.sh says publishing a bundle and a channel file naming it (or the bundle file $2 names) to the stand-in's
# channel $channel_path (stand_in_dl first), with GitHub's token endpoint unless $1 is "no token".
publish() {
	local out="$scratch/out" channel="$dl/$channel_path" request=()
	mkdir -p "$out"
	echo "a bundle" >"$out/$bundle"
	cat >"$out/Pi.appinstaller" <<-FEED
		<?xml version="1.0" encoding="utf-8"?>
		<AppInstaller xmlns="http://schemas.microsoft.com/appx/appinstaller/2021" Version="$version"
		  Uri="$channel/Pi.appinstaller">
		  <MainBundle Name="$feed_name"
		    Publisher="$feed_publisher"
		    Version="$version" Uri="$channel/files/$bundle" />
		</AppInstaller>
	FEED
	echo "$version" >"$scratch/dl/version"
	[ "${1:-}" = "no token" ] ||
		request=(ACTIONS_ID_TOKEN_REQUEST_URL="$dl/token?api-version=2.0" ACTIONS_ID_TOKEN_REQUEST_TOKEN=request)
	env ${request[@]+"${request[@]}"} \
		ci/publish.sh "$out/${2:-$bundle}" "$out/Pi.appinstaller" "$channel/Pi.appinstaller" "$sha" "$release_publisher"
}

test_the_bundle_goes_first_then_the_feed_each_with_a_token_of_its_own_and_a_503_is_tried_again() {
	local channel=pi-roam-windows-dev/nightly
	stand_in_dl
	mkdir -p "$scratch/dl/failures"
	echo 503 >"$scratch/dl/failures/$bundle"
	expect_success publish | grep -qF "has $sha, version $version" || fail "no publish confirmed"
	[ "$(sed -n 's/^PUT \([^ ]*\) .*/\1/p' "$scratch/dl/log")" = "$(printf '%s\n' "$channel/files/$bundle" \
		"$channel/files/$bundle" "$channel/Pi.appinstaller")" ] || fail "PUTs: $(cat "$scratch/dl/log")"
	[ "$(sed -n 's/^PUT .* Bearer \([^ ]*\) .*/\1/p' "$scratch/dl/log" | sort -u | wc -l | tr -d ' ')" = 3 ] ||
		fail "tokens reused: $(cat "$scratch/dl/log")"
	[ "$(grep -c "^token $dl\$" "$scratch/dl/log")" = 3 ] || fail "tokens: $(cat "$scratch/dl/log")"
	[ "$(grep -c " $sha\$" "$scratch/dl/log")" = 3 ] || fail "commits: $(cat "$scratch/dl/log")"
	cmp -s "$scratch/dl/$channel/files/$bundle" "$scratch/out/$bundle" || fail "the bundle stored differs"
}

test_another_failure_fails_at_once_and_publishes_no_feed() {
	stand_in_dl
	mkdir -p "$scratch/dl/failures"
	echo 409 >"$scratch/dl/failures/$bundle"
	expect_failure "PUT $dl/pi-roam-windows-dev/nightly/files/$bundle: 409" publish
	! grep -q Pi.appinstaller "$scratch/dl/log" || fail "a feed was published"
}

test_a_channel_another_run_moved_fails() {
	local winner
	winner="$(printf 'b%.0s' {1..40})"
	stand_in_dl
	echo "$winner" >"$scratch/dl/winner"
	expect_failure "the channel has $winner at $version, not $sha" publish
}

test_a_feed_dl_serves_otherwise_than_published_fails() {
	stand_in_dl
	mkdir -p "$scratch/dl/pi-roam-windows-dev/nightly"
	echo "<AppInstaller/>" >"$scratch/dl/pi-roam-windows-dev/nightly/Pi.appinstaller.serve"
	expect_failure "is not the file published" publish
}

test_what_it_cannot_tie_to_this_bundle_or_run_is_refused_before_any_request() {
	stand_in_dl
	cp /dev/null "$scratch/dl/log"
	mkdir -p "$scratch/out"
	echo other >"$scratch/out/Pi-Roam-Dev_2026.1210.315.0.msixbundle"
	expect_failure "does not name $dl/pi-roam-windows-dev/nightly/files/Pi-Roam-Dev_2026.1210.315.0.msixbundle" \
		publish "" Pi-Roam-Dev_2026.1210.315.0.msixbundle
	echo other >"$scratch/out/Pi-Roam-Dev.msixbundle"
	expect_failure "is no dev bundle of pack.ps1's" publish "" Pi-Roam-Dev.msixbundle
	# The other variant's bundle, and a bundle of the earlier package's name.
	echo other >"$scratch/out/Pi-Roam_$version.msixbundle"
	expect_failure "is no dev bundle of pack.ps1's" publish "" "Pi-Roam_$version.msixbundle"
	channel_path=pi-roam-windows/stable PI_VARIANT=public expect_failure "is no public bundle of pack.ps1's" publish
	echo other >"$scratch/out/Pi_$version.msixbundle"
	expect_failure "is no dev bundle of pack.ps1's" publish "" "Pi_$version.msixbundle"
	PI_VARIANT=stable expect_failure "variant: stable is not dev or public" publish
	expect_failure "ACTIONS_ID_TOKEN_REQUEST_URL is not set" publish "no token"
	[ ! -s "$scratch/dl/log" ] || fail "requests: $(cat "$scratch/dl/log")"
}

test_a_public_bundle_publishes_to_the_stable_channel_as_the_public_variant() {
	local bundle="Pi-Roam_$version.msixbundle" channel_path=pi-roam-windows/stable feed_name=Earendil.PiRoam
	stand_in_dl
	PI_VARIANT=public expect_success publish | grep -qF "publish: $bundle (" || fail "the public bundle not published"
	[ -s "$scratch/dl/$channel_path/files/$bundle" ] || fail "no bundle stored: $(cat "$scratch/dl/log")"
}

test_a_channel_of_the_other_variant_or_app_is_refused_before_any_request() {
	stand_in_dl
	: >"$scratch/dl/log"
	channel_path=pi-roam-windows/stable \
		expect_failure "pi-roam-windows/stable is no channel of the dev variant" publish
	channel_path=pi-roam-windows-dev/stable \
		expect_failure "pi-roam-windows-dev/stable is no channel of the dev variant" publish
	channel_path=pi-windows-dev/nightly \
		expect_failure "pi-windows-dev/nightly is no channel of the dev variant" publish
	local bundle="Pi-Roam_$version.msixbundle"
	channel_path=pi-roam-windows-dev/nightly PI_VARIANT=public \
		expect_failure "pi-roam-windows-dev/nightly is no channel of the public variant" publish
	channel_path=pi-roam-windows/nightly PI_VARIANT=public \
		expect_failure "pi-roam-windows/nightly is no channel of the public variant" publish
	[ ! -s "$scratch/dl/log" ] || fail "requests: $(cat "$scratch/dl/log")"
}

test_a_channel_file_of_a_test_package_or_another_identity_is_refused_before_any_request() {
	stand_in_dl
	: >"$scratch/dl/log"
	feed_publisher="CN=Earendil Inc, O=Earendil Inc (test signing), C=US" \
		expect_failure "does not name the publisher $release_publisher" publish
	feed_name=Earendil.PiDev expect_failure "does not name the dev variant's Earendil.PiRoamDev" publish
	feed_name=Earendil.PiRoam expect_failure "does not name the dev variant's Earendil.PiRoamDev" publish
	local bundle="Pi-Roam_$version.msixbundle"
	channel_path=pi-roam-windows/stable PI_VARIANT=public \
		expect_failure "does not name the public variant's Earendil.PiRoam" publish
	[ ! -s "$scratch/dl/log" ] || fail "requests: $(cat "$scratch/dl/log")"
}
