# shellcheck shell=sh # sourced by sh scripts (measure.sh) and by sh in PiStoreScriptTests
# The macOS app's WebKit data store of a Pi, for scripts that clean up after Pis they made (sourced, defines
# `pi_store`). Tested by PiKit's PiStoreScriptTests against PiDataStore.swift.
#
#   pi_store <data directory>   prints the path of the store of the Pi in that directory and succeeds, or prints
#                               nothing and fails
#
# The store's identifier is PiDataStore.swift's: the first 16 bytes of SHA-256 of `p4:` and the directory's resolved
# path, as a lowercase UUID. Only a complete identifier names a path (Astra, review round 23: a hash that failed named
# the directory of every Pi's store, which the caller removed).
pi_store() {
	pi_store_directory=$(cd "$1" && pwd -P) || return 1
	pi_store_hash=$(printf 'p4:%s' "$pi_store_directory" | shasum -a 256) || return 1
	pi_store_id=$(printf '%s' "$pi_store_hash" | cut -c1-32 | sed -E 's/^(.{8})(.{4})(.{4})(.{4})(.{12})$/\1-\2-\3-\4-\5/')
	# One line of 36 characters, and that a UUID (Astra, review round 24: a match on one line of several passed).
	[ "${#pi_store_id}" -eq 36 ] || return 1
	printf '%s\n' "$pi_store_id" | grep -Eqx '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' || return 1
	echo "$HOME/Library/WebKit/com.earendil.pi.dev/WebsiteDataStore/$pi_store_id"
}
