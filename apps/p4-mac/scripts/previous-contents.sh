#!/usr/bin/env bash
# Downloads the contents report (scripts/contents.ts) of the newest signed nightly before this run (ERNDL-1089): the
# `Pi-contents` artifact of the newest run of p4-mac.yml on main that succeeded, was started by the schedule or a
# dispatch (the signed path; the unsigned path's artifact is `Pi-contents-unsigned`), started before this run (so not
# this run, and a re-run of an old run gets an older baseline, never a newer build), and whose artifact has not
# expired.
# Prints that run's id; prints nothing when there is none (the first report, or none kept in 90 days).
#
# Each event is asked for on its own and every page read (the API's own filters: branch, status, event, created), so
# busy days of other runs never push a nightly out of reach; each run's event, branch, conclusion and start are checked
# again here.
#
#   GH_TOKEN=<token with actions: read> ./scripts/previous-contents.sh <folder>   (the folder must not exist)
#
# GITHUB_REPOSITORY names the repository (default earendil-works/pi), GITHUB_RUN_ID this run (default: none, and now
# as the bound).
set -euo pipefail
folder="${1:?usage: previous-contents.sh <folder>}"
[ ! -e "$folder" ] || { echo "previous-contents: $folder exists" >&2; exit 1; }
repository="${GITHUB_REPOSITORY:-earendil-works/pi}"
if [ -n "${GITHUB_RUN_ID:-}" ]; then
	before="$(gh api "repos/$repository/actions/runs/$GITHUB_RUN_ID" --jq .created_at)"
else
	before="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
fi
[[ "$before" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] ||
	{ echo "previous-contents: no start time for this run: $before" >&2; exit 1; }
# Artifacts are kept 90 days: an older run has none.
since="$(date -u -v-91d +%Y-%m-%dT%H:%M:%SZ)"

# `<created_at> <id>` of each eligible run, the newest first. ISO times sort as text.
runs="$(for event in schedule workflow_dispatch; do
	gh api --paginate \
		"repos/$repository/actions/workflows/p4-mac.yml/runs?branch=main&status=success&event=$event&created=$since..$before&per_page=100" \
		--jq ".workflow_runs[] | select(.event == \"$event\" and .head_branch == \"main\" and .conclusion == \"success\"
			and .created_at < \"$before\") | \"\(.created_at) \(.id)\""
done | LC_ALL=C sort -r)"

while read -r _ run; do
	[ -n "$run" ] || continue
	[[ "$run" =~ ^[0-9]+$ ]] || { echo "previous-contents: not a run id: $run" >&2; exit 1; }
	found="$(gh api "repos/$repository/actions/runs/$run/artifacts?name=Pi-contents" \
		--jq '[.artifacts[] | select(.name == "Pi-contents" and (.expired | not))] | length')"
	[ "$found" != 0 ] || continue
	gh run download "$run" --repo "$repository" --name Pi-contents --dir "$folder" >&2
	echo "$run"
	exit 0
done <<<"$runs"
