# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/build-app.sh's update channel (ERNDL-1383): the feed and the key go together; either alone fails before
# anything is built (a copy of the script in a tree of its own, so nothing would build into this checkout).

# What a copy of build-app.sh says with the environment given.
build() {
	mkdir -p "$scratch/tree/scripts"
	cp scripts/build-app.sh "$scratch/tree/scripts/"
	env "$@" "$scratch/tree/scripts/build-app.sh"
}

test_the_feed_alone_fails() {
	expect_failure "PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY go together" build PI_FEED_URL="$feed" PI_SPARKLE_PUBLIC_KEY=
}

test_the_key_alone_fails() {
	expect_failure "PI_FEED_URL and PI_SPARKLE_PUBLIC_KEY go together" build PI_FEED_URL= PI_SPARKLE_PUBLIC_KEY="$key"
}
