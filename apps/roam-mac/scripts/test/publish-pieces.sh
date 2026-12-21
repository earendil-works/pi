# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $dl): test-scripts.sh sources it first
# scripts/publish-pieces.sh (ERNDL-1827), against a stand-in of dl and of GitHub's token endpoint
# (scripts/test/stand-in-dl.py): every piece the manifest names, then the manifest, each request with a token of its
# own for dl's origin and the file's sha256; an answer of 503 is tried again with a new token; any other failure fails
# at once and publishes no manifest; a manifest of another commit, of format 1 (its Pi Roam piece `pieces.p4`, a build
# older than the piece's renaming) or of the format "2" (a string), or a piece missing or not as the manifest gives
# it, fails before anything is uploaded; a channel another run moved fails it, and so does a manifest dl serves
# otherwise than published.

sha="$(printf 'a%.0s' {1..40})"
build=202612100001
pieces=("pi-roam-$build.tar.gz" node-v26.13.1-esbuild-0.28.2-linux-x64.tar.gz pi-env-1.9.0-linux-x64.tar.gz)

# The line of piece $1 in the manifest, its file in $scratch/out/files.
piece_line() {
	local file="$scratch/out/files/$1"
	printf '{ "file": "%s", "sha256": "%s", "size": %s }' "$1" "$(shasum -a 256 "$file" | cut -c1-64)" \
		"$(wc -c <"$file" | tr -d ' ')"
}

# A channel folder as `pieces:roam:local` writes it, in $scratch/out, for commit $1 (this test's by default), its
# `format` the JSON $2 (2 by default; 1 names the Pi Roam piece `p4` and its file `p4-<build>.tar.gz`, ${pieces[0]}
# from then on).
pieces_folder() {
	local name format="${2:-2}" key=pi-roam
	[ "$format" != 1 ] || { key=p4 && pieces[0]="p4-$build.tar.gz"; }
	mkdir -p "$scratch/out/files"
	for name in "${pieces[@]}"; do echo "$name" >"$scratch/out/files/$name"; done
	cat >"$scratch/out/manifest.json" <<-MANIFEST
		{
			"format": $format,
			"build": "$build",
			"sha": "${1:-$sha}",
			"node": "v26.13.1",
			"piEnv": "1.9.0",
			"pieces": {
				"$key": $(piece_line "${pieces[0]}"),
				"node": {
					"linux-x64": $(piece_line "${pieces[1]}")
				},
				"piEnv": {
					"linux-x64": $(piece_line "${pieces[2]}")
				}
			}
		}
	MANIFEST
}

# What publish-pieces.sh says publishing $scratch/out to the stand-in's channel `pi-roam/nightly` (stand_in_dl first).
publish() {
	echo "$build" >"$scratch/dl/version"
	ACTIONS_ID_TOKEN_REQUEST_URL="$dl/token?api-version=2.0" ACTIONS_ID_TOKEN_REQUEST_TOKEN=request \
		scripts/publish-pieces.sh "$scratch/out" "$dl/pi-roam/nightly/manifest.json" "$sha"
}

test_the_pieces_go_first_then_the_manifest_each_with_a_token_of_its_own_and_a_503_is_tried_again() {
	local channel=/pi-roam/nightly
	stand_in_dl
	pieces_folder
	echo "{\"${pieces[1]}\": [503]}" >"$scratch/dl/failures.json"
	expect_success_saying "has $sha, build $build" publish
	[ "$(sed -n 's/^PUT \([^ ]*\) .*/\1/p' "$scratch/dl/log")" = "$(printf '%s\n' "$channel/files/${pieces[0]}" \
		"$channel/files/${pieces[1]}" "$channel/files/${pieces[1]}" "$channel/files/${pieces[2]}" \
		"$channel/manifest.json")" ] || fail "PUTs: $(cat "$scratch/dl/log")"
	# Each PUT with the token fetched right before it, each fetched for dl's origin.
	[ "$(sed -n 's/^PUT .* Bearer //p' "$scratch/dl/log" | sort -u | wc -l | tr -d ' ')" = 5 ] ||
		fail "tokens reused: $(cat "$scratch/dl/log")"
	[ "$(grep -c "^token $dl\$" "$scratch/dl/log")" = 5 ] || fail "tokens: $(cat "$scratch/dl/log")"
	cmp -s "$scratch/dl/pi-roam/nightly/manifest.json" "$scratch/out/manifest.json" || fail "another manifest stored"
}

test_another_failure_fails_at_once_and_publishes_no_manifest() {
	stand_in_dl
	pieces_folder
	echo "{\"${pieces[2]}\": [409]}" >"$scratch/dl/failures.json"
	expect_failure "PUT $dl/pi-roam/nightly/files/${pieces[2]}: 409 unavailable" publish
	! grep -q manifest.json "$scratch/dl/log" || fail "a manifest was published"
}

test_a_manifest_of_another_commit_fails_before_any_upload() {
	stand_in_dl
	pieces_folder "$(printf 'c%.0s' {1..40})"
	expect_failure "is not $sha's" publish
	[ ! -e "$scratch/dl/log" ] || fail "requests: $(cat "$scratch/dl/log")"
}

test_a_manifest_of_format_1_fails_before_any_upload() {
	stand_in_dl
	pieces_folder "$sha" 1
	expect_failure "is of format 1, not 2" publish
	[ ! -e "$scratch/dl/log" ] || fail "requests: $(cat "$scratch/dl/log")"
}

test_a_manifest_whose_format_is_the_string_2_fails_before_any_upload() {
	stand_in_dl
	pieces_folder "$sha" '"2"'
	expect_failure 'is of format "2", not 2' publish
	[ ! -e "$scratch/dl/log" ] || fail "requests: $(cat "$scratch/dl/log")"
}

test_a_piece_missing_or_with_other_bytes_fails_before_any_upload() {
	stand_in_dl
	pieces_folder
	# The same size, other bytes.
	tr '[:lower:]' '[:upper:]' <<<"${pieces[2]}" >"$scratch/out/files/${pieces[2]}"
	expect_failure "${pieces[2]}'s sha256 is not" publish
	rm "$scratch/out/files/${pieces[1]}"
	expect_failure "${pieces[1]} is not in" publish
	[ ! -e "$scratch/dl/log" ] || fail "requests: $(cat "$scratch/dl/log")"
}

test_a_channel_another_run_moved_fails() {
	local winner
	winner="$(printf 'b%.0s' {1..40})"
	stand_in_dl
	pieces_folder
	echo "$winner" >"$scratch/dl/winner"
	expect_failure "the channel has $winner at $build, not $sha" publish
}

test_a_manifest_dl_serves_otherwise_than_published_fails() {
	stand_in_dl
	pieces_folder
	mkdir -p "$scratch/dl/pi-roam/nightly"
	echo "{}" >"$scratch/dl/pi-roam/nightly/manifest.json.serve"
	expect_failure "is not the manifest published" publish
}
