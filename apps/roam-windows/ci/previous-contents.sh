#!/usr/bin/env bash
# Downloads the contents report (Package/contents.ps1, artifact <name>) of the newest signed nightly before this run
# (ERNDL-1710), as apps/roam-mac/scripts/previous-contents.sh does for the macOS app: the newest run of
# pi-roam-windows-release.yml on main that succeeded, was started by the schedule or a dispatch, started before this run
# (never this run; a re-run of an old run gets an older baseline), and whose artifact has not expired. Prints that run's
# id; nothing when there is none (the first report, or none kept in 90 days). A failed query fails the script.
# pi-roam-windows-ci.yml's runs ask too, for their diff; their test-signed reports are never a baseline.
#
#   GH_TOKEN=<token with actions: read> ci/previous-contents.sh <name> <folder>   (the folder must not exist)
#
# GITHUB_REPOSITORY names the repository (default earendil-works/pi), GITHUB_RUN_ID this run (without it, the bound is
# now). Needs gh and GNU date (Git for Windows' bash on the runner).
set -euo pipefail
[ $# = 2 ] || {
	echo "usage: previous-contents.sh <artifact name> <folder>" >&2
	exit 2
}
fail() {
	echo "previous-contents: $*" >&2
	exit 1
}
name="$1"
folder="$2"
[ ! -e "$folder" ] || fail "$folder exists"
repository="${GITHUB_REPOSITORY:-earendil-works/pi}"
if [ -n "${GITHUB_RUN_ID:-}" ]; then
	before="$(gh api "repos/$repository/actions/runs/$GITHUB_RUN_ID" --jq .created_at)"
else
	before="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
fi
[[ "$before" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] ||
	fail "no start time for this run: $before"
# Artifacts are kept 90 days: an older run has none.
since="$(date -u -d '91 days ago' +%Y-%m-%dT%H:%M:%SZ)"

# `<created_at> <id>` of each eligible run of the event $1. ISO times sort as text.
runs_of() {
	local query="branch=main&status=success&event=$1&created=$since..$before&per_page=100"
	gh api --paginate "repos/$repository/actions/workflows/pi-roam-windows-release.yml/runs?$query" \
		--jq ".workflow_runs[] | select(.event == \"$1\" and .head_branch == \"main\" and .conclusion == \"success\"
			and .created_at < \"$before\") | \"\(.created_at) \(.id)\""
}
# One assignment each, so set -e sees a failed query: a baseline is never picked from one event's runs alone.
schedule="$(runs_of schedule)"
dispatch="$(runs_of workflow_dispatch)"
runs="$(printf '%s\n%s\n' "$schedule" "$dispatch" | LC_ALL=C sort -r)"

while read -r _ run; do
	[ -n "$run" ] || continue
	[[ "$run" =~ ^[0-9]+$ ]] || fail "not a run id: $run"
	found="$(gh api "repos/$repository/actions/runs/$run/artifacts?name=$name" \
		--jq "[.artifacts[] | select(.name == \"$name\" and (.expired | not))] | length")"
	[ "$found" != 0 ] || continue
	gh run download "$run" --repo "$repository" --name "$name" --dir "$folder" >&2
	echo "$run"
	exit 0
done <<<"$runs"
