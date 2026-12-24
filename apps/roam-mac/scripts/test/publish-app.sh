# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/publish-app.sh (ERNDL-1384), against a stand-in of dl and of GitHub's token endpoint
# (scripts/test/stand-in-dl.py), and of `sleep` (lib.sh's): the files of appcast.sh's upload list in order, the feed
# last, each request with a token of its own for dl's origin and the file's sha256; an answer of 503 is tried again
# 10 s later with a new token and only the last answer read; any other failure fails at once and publishes no feed; a
# channel another run moved fails it, and so does a feed dl serves otherwise than published. A file over 64 MiB goes
# up in parts, each request tried as one PUT is. The requests are scripts/dl-request.sh's, which publish-cli.sh's
# tests leave to these.

sha="$(printf 'a%.0s' {1..40})"
version=202612100001
files=("Pi-Roam-Dev-$version.dmg" "Pi-Roam-Dev$version-202612100000.delta")

# What publish-app.sh says publishing appcast.sh's output (a DMG, a delta and a feed listing them) to the stand-in's
# channel `pi-roam-mac-dev/nightly` (stand_in_dl first), run with lib.sh's stand-in `sleep` first on PATH. Each file is
# its name unless the test put it there, the DMG $1 random bytes if given.
publish() {
	local out="$scratch/out" name prefix="$dl/pi-roam-mac-dev/nightly/files/"
	mkdir -p "$out/archives"
	[ -z "${1:-}" ] || head -c "$1" /dev/urandom >"$out/archives/${files[0]}"
	for name in "${files[@]}"; do [ -e "$out/archives/$name" ] || echo "$name" >"$out/archives/$name"; done
	cat >"$out/archives/appcast.xml" <<-FEED
		<?xml version="1.0" standalone="yes"?>
		<rss xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle" version="2.0"><channel><item>
		<sparkle:version>$version</sparkle:version>
		<enclosure url="$prefix${files[0]}" length="21" sparkle:edSignature="s"/>
		<sparkle:deltas><enclosure url="$prefix${files[1]}" sparkle:deltaFrom="202612100000" length="33"
		sparkle:edSignature="s"/></sparkle:deltas>
		</item></channel></rss>
	FEED
	printf '%s\n' "${files[@]}" appcast.xml >"$out/upload"
	echo "$version" >"$scratch/dl/version"
	stand_in_sleep
	PATH="$scratch/bin:$PATH" ACTIONS_ID_TOKEN_REQUEST_URL="$dl/token?api-version=2.0" \
		ACTIONS_ID_TOKEN_REQUEST_TOKEN=request \
		scripts/publish-app.sh "$out" "$dl/pi-roam-mac-dev/nightly/appcast.xml" "$sha"
}

test_the_files_go_first_then_the_feed_each_with_a_token_of_its_own_and_a_503_is_tried_again() {
	local channel=/pi-roam-mac-dev/nightly said
	stand_in_dl
	echo "{\"${files[0]}\": [503]}" >"$scratch/dl/failures.json"
	said="$(expect_success publish)"
	grep -qF "publish-app: PUT $dl$channel/files/${files[0]} answered 503; again" <<<"$said" || fail "said: $said"
	grep -qF "has $sha, version $version" <<<"$said" || fail "said: $said"
	[ "$(cat "$scratch/slept")" = 10 ] || fail "slept $(cat "$scratch/slept")"
	[ "$(sed -n 's/^PUT \([^ ]*\) .*/\1/p' "$scratch/dl/log")" = "$(printf '%s\n' "$channel/files/${files[0]}" \
		"$channel/files/${files[0]}" "$channel/files/${files[1]}" "$channel/appcast.xml")" ] ||
		fail "PUTs: $(cat "$scratch/dl/log")"
	# Each PUT with the token fetched right before it, each fetched for dl's origin.
	[ "$(sed -n 's/^PUT .* Bearer //p' "$scratch/dl/log" | sort -u | wc -l | tr -d ' ')" = 4 ] ||
		fail "tokens reused: $(cat "$scratch/dl/log")"
	[ "$(grep -c "^token $dl\$" "$scratch/dl/log")" = 4 ] || fail "tokens: $(cat "$scratch/dl/log")"
}

test_another_failure_fails_at_once_and_publishes_no_feed() {
	stand_in_dl
	echo "{\"${files[1]}\": [409]}" >"$scratch/dl/failures.json"
	expect_failure "PUT $dl/pi-roam-mac-dev/nightly/files/${files[1]}: 409 unavailable" publish
	! grep -q appcast.xml "$scratch/dl/log" || fail "a feed was published"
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
	mkdir -p "$scratch/dl/pi-roam-mac-dev/nightly"
	echo "<rss/>" >"$scratch/dl/pi-roam-mac-dev/nightly/appcast.xml.serve"
	expect_failure "is not the feed published" publish
}

# 64 MiB and a byte: the smallest DMG publish-app.sh uploads in parts.
large=$((64 * 1024 * 1024 + 1))

test_a_file_over_64_MiB_goes_up_in_parts_each_request_with_a_token_of_its_own_and_a_503_is_tried_again() {
	local channel=/pi-roam-mac-dev/nightly
	stand_in_dl
	echo $((16 * 1024 * 1024)) >"$scratch/dl/part-size"
	echo "{\"${files[0]}?uploads\": [503], \"${files[0]}?partNumber=2\": [503], \"${files[0]}?uploadId\": [502]}" \
		>"$scratch/dl/failures.json"
	expect_success_saying "has $sha, version $version" publish "$large"
	# Five parts of 16 MiB, the last one a byte, each request that failed once sent again.
	[ "$(sed -n 's/^\([A-Z]*\) \([^ ]*\) .*/\1 \2/p' "$scratch/dl/log")" = "$(printf '%s\n' \
		"POST $channel/files/${files[0]}?uploads" "POST $channel/files/${files[0]}?uploads" \
		"PUT $channel/files/${files[0]}?partNumber=1" "PUT $channel/files/${files[0]}?partNumber=2" \
		"PUT $channel/files/${files[0]}?partNumber=2" "PUT $channel/files/${files[0]}?partNumber=3" \
		"PUT $channel/files/${files[0]}?partNumber=4" "PUT $channel/files/${files[0]}?partNumber=5" \
		"POST $channel/files/${files[0]}?uploadId" "POST $channel/files/${files[0]}?uploadId" \
		"PUT $channel/files/${files[1]}" "PUT $channel/appcast.xml")" ] || fail "requests: $(cat "$scratch/dl/log")"
	cmp -s "$scratch/out/archives/${files[0]}" "$scratch/dl$channel/files/${files[0]}" || fail "the DMG stored differs"
	[ "$(tr '\n' ' ' <"$scratch/slept")" = "10 10 10 " ] || fail "slept $(cat "$scratch/slept")"
	[ "$(sed -n 's/^[A-Z]* .* Bearer //p' "$scratch/dl/log" | sort -u | wc -l | tr -d ' ')" = 12 ] ||
		fail "tokens reused: $(cat "$scratch/dl/log")"
}

test_a_file_the_feed_lists_with_its_sha256_needs_no_parts() {
	local channel=/pi-roam-mac-dev/nightly
	stand_in_dl
	mkdir -p "$scratch/out/archives" "$scratch/dl$channel/files"
	head -c "$large" /dev/urandom >"$scratch/dl$channel/files/${files[0]}"
	cp "$scratch/dl$channel/files/${files[0]}" "$scratch/out/archives/${files[0]}"
	echo "${files[0]}" >"$scratch/dl/listed"
	expect_success_saying "has $sha, version $version" publish
	! grep -q "partNumber\|uploadId" "$scratch/dl/log" || fail "parts were sent: $(cat "$scratch/dl/log")"
}

test_parts_another_failure_fails_at_once_and_publishes_no_feed() {
	stand_in_dl
	echo "{\"${files[0]}?uploadId\": [409]}" >"$scratch/dl/failures.json"
	expect_failure "POST $dl/pi-roam-mac-dev/nightly/files/${files[0]}?uploadId=up%2B0%2F%3D: 409 unavailable" \
		publish "$large"
	! grep -q appcast.xml "$scratch/dl/log" || fail "a feed was published"
}
