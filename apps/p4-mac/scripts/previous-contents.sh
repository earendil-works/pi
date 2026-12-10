#!/usr/bin/env bash
# Downloads the contents report (scripts/contents.ts) of the newest signed nightly before this run (ERNDL-1089): the
# `Pi-contents` artifact of the newest successful run of p4-mac.yml on main started by the schedule or a dispatch (the
# signed path, decision 1), other than this run, whose artifact has not expired. Prints that run's id; prints nothing
# when there is none (the first report, or none kept in 90 days). Unsigned runs never count: their app is ad hoc and
# their commit not on main.
#
#   GH_TOKEN=<token with actions: read> ./scripts/previous-contents.sh <folder>   (the folder must not exist)
#
# GITHUB_REPOSITORY names the repository (default earendil-works/pi), GITHUB_RUN_ID this run.
set -euo pipefail
folder="${1:?usage: previous-contents.sh <folder>}"
[ ! -e "$folder" ] || { echo "previous-contents: $folder exists" >&2; exit 1; }
repository="${GITHUB_REPOSITORY:-earendil-works/pi}"
runs="$(gh api "repos/$repository/actions/workflows/p4-mac.yml/runs?branch=main&status=success&per_page=30" \
	--jq '.workflow_runs[] | select(.event == "schedule" or .event == "workflow_dispatch") | .id')"
for run in $runs; do
	[ "$run" != "${GITHUB_RUN_ID:-}" ] || continue
	found="$(gh api "repos/$repository/actions/runs/$run/artifacts?name=Pi-contents" \
		--jq '[.artifacts[] | select(.expired | not)] | length')"
	[ "$found" != 0 ] || continue
	gh run download "$run" --repo "$repository" --name Pi-contents --dir "$folder" >&2
	echo "$run"
	exit 0
done
