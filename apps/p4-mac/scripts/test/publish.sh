# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/publish.sh (ERNDL-1384), against a stand-in of dl and of GitHub's token endpoint
# (scripts/test/stand-in-dl.py): the files of appcast.sh's upload list in order, the feed last, each request with a
# token of its own for dl's origin and the file's sha256; an answer of 503 is tried again with a new token and only the
# last answer read; any other failure fails at once and publishes no feed; a channel another run moved fails it, and
# so does a feed dl serves otherwise than published.

sha="$(printf 'a%.0s' {1..40})"
version=202612100001
files=("Pi-$version.dmg" "Pi$version-202612100000.delta")

# What publish.sh says publishing appcast.sh's output (a DMG, a delta and a feed listing them) to the stand-in's
# channel `pi-mac-dev/nightly` (stand_in_dl first).
publish() {
	local out="$scratch/out" name prefix="$dl/pi-mac-dev/nightly/files/"
	mkdir -p "$out/archives"
	for name in "${files[@]}"; do echo "$name" >"$out/archives/$name"; done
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
	ACTIONS_ID_TOKEN_REQUEST_URL="$dl/token?api-version=2.0" ACTIONS_ID_TOKEN_REQUEST_TOKEN=request \
		scripts/publish.sh "$out" "$dl/pi-mac-dev/nightly/appcast.xml" "$sha"
}

test_the_files_go_first_then_the_feed_each_with_a_token_of_its_own_and_a_503_is_tried_again() {
	local channel=/pi-mac-dev/nightly
	stand_in_dl
	echo "{\"${files[0]}\": [503]}" >"$scratch/dl/failures.json"
	expect_success publish | grep -qF "has $sha, version $version" || fail "no publish confirmed"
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
	expect_failure "PUT $dl/pi-mac-dev/nightly/files/${files[1]}: 409 unavailable" publish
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
	mkdir -p "$scratch/dl/pi-mac-dev/nightly"
	echo "<rss/>" >"$scratch/dl/pi-mac-dev/nightly/appcast.xml.serve"
	expect_failure "is not the feed published" publish
}
