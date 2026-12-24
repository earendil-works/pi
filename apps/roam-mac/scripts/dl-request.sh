# shellcheck shell=bash
# The requests to dl.earendil.com of the scripts that publish there, sourced by scripts/publish-app.sh (macOS, bash 3.2)
# and publish-cli.sh (any runner): bash 3.2's features, curl, jq and shasum only. Each request carries a GitHub
# Actions OIDC token of its own for dl's origin as audience (tokens last minutes), so they run in a job with
# `id-token: write` only; an answer of 5xx, or none, is tried again with a new one. Its messages start with the
# script's name, as the script's own `fail` says them, which it calls; the script sets:
#
#   agent     the requests' user agent: `pi-release/publish`
#   audience  dl's origin: `https://dl.earendil.com`
#   sha       the commit published, which each PUT names (`?sha=`)
#   work      a folder of the script's own, for dl's answer

# Fails unless the job may ask GitHub for tokens.
check_token_request() {
	local name
	for name in ACTIONS_ID_TOKEN_REQUEST_URL ACTIONS_ID_TOKEN_REQUEST_TOKEN; do
		[ -n "${!name:-}" ] || fail "$name is not set: the job needs id-token: write"
	done
}

# A field of the JSON answer $2: empty for none, null or false.
field() { jq -r ".$1 // empty" <<<"$2" 2>/dev/null || true; }

# PUTs file $1 to URL $2 with its sha256 and prints dl's answer.
# shellcheck disable=SC2154 # $sha is the sourcing script's
put() {
	request PUT "$2?sha=$sha" "$1" "x-content-sha256: $(shasum -a 256 "$1" | cut -c1-64)"
}

# Sends request $1 (a method) to URL $2 with file $3 as its body (none for "") and the headers after it, and prints
# dl's answer. Each attempt has a token and an answer of its own; an answer of 5xx or none (a lost connection, also one
# lost after dl stored the file or moved the channel, which the same request again confirms) is tried again, 3
# attempts 10 s apart; any other failure fails at once with dl's answer.
# shellcheck disable=SC2154 # $agent and $work are the sourcing script's
request() {
	local url="$2" body="$3" attempt bearer status header
	# What the messages name: not the commit, which every request of this run has.
	local name="$1 ${2%\?sha=*}" arguments=(-X "$1")
	shift 3
	for header in "$@"; do arguments+=(-H "$header"); done
	# None still says so, Content-Length: 0, as proxies may refuse a POST without one.
	if [ -n "$body" ]; then arguments+=(--upload-file "$body"); else arguments+=(--data-binary ""); fi
	for attempt in 1 2 3; do
		bearer="$(token)"
		rm -f "$work/answer"
		status="$(curl -sS --max-time 900 -A "$agent" -o "$work/answer" -w '%{http_code}' \
			-H "Authorization: Bearer $bearer" "${arguments[@]}" "$url")" || status=none
		case "$status" in
			2??) cat "$work/answer" && return ;;
			5?? | none)
				[ "$attempt" = 3 ] || { echo "$(basename "$0" .sh): $name answered $status; again" >&2 && sleep 10; }
				;;
			*) fail "$name: $status $(cat "$work/answer")" ;;
		esac
	done
	fail "$name answered $status 3 times: $(cat "$work/answer" 2>/dev/null || true)"
}

# A fresh OIDC token for dl.
# shellcheck disable=SC2154 # $audience is the sourcing script's
token() {
	local answer value
	answer="$(curl -sSf --max-time 60 -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
		"$ACTIONS_ID_TOKEN_REQUEST_URL&audience=$audience")" || fail "no OIDC token from GitHub"
	value="$(field value "$answer")"
	[ -n "$value" ] || fail "no OIDC token from GitHub"
	echo "$value"
}
