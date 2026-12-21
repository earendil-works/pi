# shellcheck shell=bash
# shellcheck disable=SC2154 # lib.sh's variables ($scratch, $feed, $key, $dl): test-scripts.sh sources it first
# scripts/smoke-app.sh: an app built from another commit than the checkout's is refused before anything runs.

test_an_app_of_another_commit_fails() {
	mkdir -p "$scratch/Pi Roam Dev.app/Contents/Resources/runtime"
	echo '{"commit": "0000000000000000000000000000000000000000"}' \
		>"$scratch/Pi Roam Dev.app/Contents/Resources/runtime/build.json"
	expect_failure "smoke: the app was built from 0000000000000000000000000000000000000000" \
		scripts/smoke-app.sh "$scratch/Pi Roam Dev.app"
}
