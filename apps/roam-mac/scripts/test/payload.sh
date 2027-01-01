# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's $scratch: test-scripts.sh sources it first
# scripts/payload.sh on a small build laid out as `pieces:roam:local` writes it (a manifest, a Pi Roam piece with its five
# links, two platforms' Node pieces, two pi-env pieces): the runtime is the darwin-arm64 Node with its npm, the Pi Roam
# piece's node_modules with its links made what they name and the other platform's esbuild left out, and build.json, with the
# modes the app's copy keeps under any umask, also with CDPATH set. A call without a build folder or with "" for one
# (also from a folder holding a build), a missing one, one without a manifest, a piece whose sha256 or size is not the
# manifest's, a build of another commit and a link of the Pi Roam piece besides its five are refused, and leave no runtime,
# also where an earlier run left one. The script runs as a copy in a repository of its own, whose commit the build
# names.

tree="$scratch/tree"
build="$scratch/build"
runtime="$scratch/tree/build/runtime"

# The tree with payload.sh and its commit, and the pieces' folders in $scratch as the pieces hold them.
parts() {
	local piece node
	# The modes the pieces have in a real build, whatever the harness's umask.
	umask 022
	mkdir -p "$tree/scripts"
	cp scripts/payload.sh "$tree/scripts/"
	git -C "$tree" init -q
	git -C "$tree" -c user.name=test -c user.email=test@example.com -c commit.gpgsign=false \
		commit -q --allow-empty -m build
	for node in darwin-arm64 linux-x64; do
		mkdir -p "$scratch/node-$node/bin"
		echo "node of $node" >"$scratch/node-$node/bin/node"
		echo "esbuild of $node" >"$scratch/node-$node/bin/esbuild"
		chmod 755 "$scratch/node-$node/bin/node" "$scratch/node-$node/bin/esbuild"
		echo "Node's license" >"$scratch/node-$node/LICENSE"
		mkdir -p "$scratch/node-$node/lib/node_modules/npm/bin"
		echo "npm of $node" >"$scratch/node-$node/lib/node_modules/npm/bin/npm-cli.js"
		mkdir -p "$scratch/pi-env/$node/pi-env-$node"
		echo "daemon of $node" >"$scratch/pi-env/$node/pi-env-$node/pi-env"
		chmod 755 "$scratch/pi-env/$node/pi-env-$node/pi-env"
	done
	piece="$scratch/pi-roam/node_modules"
	mkdir -p "$scratch/pi-roam/bin" "$piece/@earendil-works/pi-roam/dist" "$piece/@earendil-works/pi-env"
	echo launcher >"$scratch/pi-roam/bin/pi-roam"
	echo pi-roam >"$piece/@earendil-works/pi-roam/dist/pi-roam.js"
	ln -s ../../../pi-env "$piece/@earendil-works/pi-env/bin"
	for node in darwin-arm64 linux-x64; do
		mkdir -p "$piece/@esbuild/$node/bin"
		echo "{}" >"$piece/@esbuild/$node/package.json"
		ln -s ../../../../node/bin/esbuild "$piece/@esbuild/$node/bin/esbuild"
	done
}

# A piece in $build/files: file $1 made of the folder $2's entries ${@:3}; prints its line in the manifest.
piece() {
	local name="$1" file="$build/files/$1" folder="$2"
	shift 2
	COPYFILE_DISABLE=1 tar -czf "$file" -C "$folder" "$@"
	printf '{ "file": "%s", "sha256": "%s", "size": %s }' "$name" "$(shasum -a 256 "$file" | cut -c1-64)" \
		"$(wc -c <"$file" | tr -d ' ')"
}

# $build: the pieces of the parts and their manifest, of the tree's commit (or of commit $1).
pieces() {
	local commit="${1:-$(git -C "$tree" rev-parse HEAD)}"
	mkdir -p "$build/files"
	cat >"$build/manifest.json" <<-MANIFEST
		{
			"format": 2,
			"build": "202612140837",
			"sha": "$commit",
			"node": "v26.13.1",
			"piEnv": "1.9.0",
			"pieces": {
				"pi-roam": $(piece pi-roam-202612140837.tar.gz "$scratch/pi-roam" bin node_modules),
				"node": {
					"darwin-arm64": $(piece node-darwin-arm64.tar.gz "$scratch/node-darwin-arm64" LICENSE bin lib),
					"linux-x64": $(piece node-linux-x64.tar.gz "$scratch/node-linux-x64" LICENSE bin lib)
				},
				"piEnv": {
					"darwin-arm64": $(piece pi-env-darwin-arm64.tar.gz "$scratch/pi-env/darwin-arm64" pi-env-darwin-arm64),
					"linux-x64": $(piece pi-env-linux-x64.tar.gz "$scratch/pi-env/linux-x64" pi-env-linux-x64)
				}
			}
		}
	MANIFEST
}

# A runtime of the pieces in the tree's build/, as an earlier run leaves it.
used() {
	expect_success "$tree/scripts/payload.sh" "$build" >/dev/null
	left
}

# The tree's build/ holds the runtime alone, or nothing with $1 "": no staging folder is left.
left() {
	[ "$(ls -A "$tree/build")" = "${1-runtime}" ] || fail "build/ holds: $(ls -A "$tree/build")"
}

test_the_runtime_is_the_build_s_pieces_with_their_links_made_what_they_name() {
	local modules="$runtime/pi-roam/node_modules" commit committed odd
	parts
	pieces
	(umask 002 && expect_success "$tree/scripts/payload.sh" "$build") >/dev/null
	left
	[ "$(cd "$runtime" && find . | LC_ALL=C sort)" = "$(
		cat <<-TREE
			.
			./build.json
			./node
			./node/LICENSE
			./node/bin
			./node/bin/node
			./node/lib
			./node/lib/node_modules
			./node/lib/node_modules/npm
			./node/lib/node_modules/npm/bin
			./node/lib/node_modules/npm/bin/npm-cli.js
			./pi-roam
			./pi-roam/node_modules
			./pi-roam/node_modules/@earendil-works
			./pi-roam/node_modules/@earendil-works/pi-env
			./pi-roam/node_modules/@earendil-works/pi-env/bin
			./pi-roam/node_modules/@earendil-works/pi-env/bin/pi-env-darwin-arm64
			./pi-roam/node_modules/@earendil-works/pi-env/bin/pi-env-darwin-arm64/pi-env
			./pi-roam/node_modules/@earendil-works/pi-env/bin/pi-env-linux-x64
			./pi-roam/node_modules/@earendil-works/pi-env/bin/pi-env-linux-x64/pi-env
			./pi-roam/node_modules/@earendil-works/pi-roam
			./pi-roam/node_modules/@earendil-works/pi-roam/dist
			./pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js
			./pi-roam/node_modules/@esbuild
			./pi-roam/node_modules/@esbuild/darwin-arm64
			./pi-roam/node_modules/@esbuild/darwin-arm64/bin
			./pi-roam/node_modules/@esbuild/darwin-arm64/bin/esbuild
			./pi-roam/node_modules/@esbuild/darwin-arm64/package.json
		TREE
	)" ] || fail "the runtime is not the build's: $(cd "$runtime" && find . | LC_ALL=C sort)"
	[ -z "$(find "$runtime" -type l)" ] || fail "the runtime holds a link"
	# Under umask 002 too: folders 755, files 644 or 755.
	odd="$(find "$runtime" \( \( -type d ! -perm 755 \) -o \( -type f ! -perm 644 ! -perm 755 \) \) \
		-exec stat -f '%Lp %N' {} +)"
	[ -z "$odd" ] || fail "modes: $odd"
	[ "$(cat "$runtime/node/bin/node")" = "node of darwin-arm64" ] || fail "not darwin-arm64's Node"
	[ "$(cat "$runtime/node/lib/node_modules/npm/bin/npm-cli.js")" = "npm of darwin-arm64" ] ||
		fail "not darwin-arm64's npm"
	[ "$(cat "$modules/@esbuild/darwin-arm64/bin/esbuild")" = "esbuild of darwin-arm64" ] ||
		fail "not darwin-arm64's esbuild"
	[ "$(cat "$modules/@earendil-works/pi-env/bin/pi-env-linux-x64/pi-env")" = "daemon of linux-x64" ] ||
		fail "not linux-x64's daemon"
	commit="$(git -C "$tree" rev-parse HEAD)"
	committed="$(TZ=UTC git -C "$tree" log -1 --format=%cd --date=format-local:%Y-%m-%dT%H:%M:%SZ)"
	[ "$(cat "$runtime/build.json")" = \
		"{ \"commit\": \"$commit\", \"committedAt\": \"$committed\", \"node\": \"v26.13.1\" }" ] ||
		fail "build.json: $(cat "$runtime/build.json")"
}

test_a_piece_whose_sha256_or_size_is_not_the_manifest_s_is_refused() {
	parts
	pieces
	used
	printf 'x' | dd of="$build/files/pi-env-linux-x64.tar.gz" bs=1 seek=20 conv=notrunc 2>/dev/null
	expect_failure "pi-env-linux-x64.tar.gz's sha256 is not" "$tree/scripts/payload.sh" "$build"
	left ""
	printf 'x' >>"$build/files/node-darwin-arm64.tar.gz"
	expect_failure "node-darwin-arm64.tar.gz is not" "$tree/scripts/payload.sh" "$build"
	left ""
}

test_a_build_of_another_commit_is_refused() {
	parts
	pieces
	used
	pieces "$(printf 'a%.0s' {1..40})"
	expect_failure "the build is of aaaa" "$tree/scripts/payload.sh" "$build"
	left ""
}

test_a_link_of_the_pi_roam_piece_besides_its_five_is_refused() {
	parts
	pieces
	used
	ln -s pi-roam.js "$scratch/pi-roam/node_modules/@earendil-works/pi-roam/dist/main.js"
	pieces
	expect_failure "links are not shipped:"$'\n'"./pi-roam/node_modules/@earendil-works/pi-roam/dist/main.js" \
		"$tree/scripts/payload.sh" "$build"
	left ""
}

test_a_missing_build_folder_and_a_call_without_one_are_refused() {
	parts
	pieces
	used
	expect_failure "payload: no build folder $scratch/missing" "$tree/scripts/payload.sh" "$scratch/missing"
	left ""
	used
	expect_failure "payload: usage: payload.sh <build folder" "$tree/scripts/payload.sh"
	left ""
	used
	(cd "$build" && expect_failure "payload: usage: payload.sh <build folder" "$tree/scripts/payload.sh" "")
	left ""
	used
	expect_failure "payload: no build in $scratch" "$tree/scripts/payload.sh" "$scratch"
	left ""
}

# With CDPATH set, `cd` prints the folder it chose for a relative path; neither the script's own path nor the build
# folder's may take that in. Run from $scratch, both relative.
test_cdpath_changes_nothing() {
	local printed
	parts
	pieces
	used
	printed="$(cd "$scratch" && expect_success env CDPATH=. tree/scripts/payload.sh build)"
	[ "$(tail -1 <<<"$printed")" = "$(cd "$tree" && pwd)/build/runtime" ] || fail "it printed: $printed"
	left
	printf 'x' >>"$build/files/node-darwin-arm64.tar.gz"
	(cd "$scratch" && expect_failure "node-darwin-arm64.tar.gz is not" env CDPATH=. tree/scripts/payload.sh build)
	left ""
}
