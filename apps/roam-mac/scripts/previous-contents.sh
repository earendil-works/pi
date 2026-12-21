#!/bin/bash
# Downloads a contents report (scripts/contents.sh) of the last signed build before this run, of any channel
# (ERNDL-1089): the artifact <name> of the newest run of pi-roam-mac-release.yml on main that succeeded, was started by
# the schedule or a dispatch, started before this run (so never this run, and a re-run of an old run gets an older
# baseline, never a newer build), signed (it holds verify's `Pi-contents`, which a run that publishes nothing does not
# make), and whose artifacts have not expired. The workflow's runs under its former file name,
# p4-mac-release.yml, count too: GitHub keeps a renamed file's runs under its old name, and they hold the last signed
# builds until one runs under the new name. Its newest run is of 2026-12-19, so the old name goes after 2027-03-19,
# when that run's reports have expired. Prints the id of the run it took; prints nothing when there is none (the first
# report, or none kept in 90 days). A report is compared with one of its own kind: build-app's (`Pi-contents-build`,
# the unsigned app) with build-app's, verify's (`Pi-contents`, the signed app) with verify's; signing alone adds
# the app's code seal and the payload's MANIFEST.
#
# Each workflow file and event is asked for on its own, every page read, with the API's own filters (branch, status,
# event, created), so busy days of other runs never push a signed build out of reach; each run's event, branch,
# conclusion and start are checked again here. A failed query fails the script.
#
#   GH_TOKEN=<token with actions: read> ./scripts/previous-contents.sh <name> <folder>   (the folder must not exist)
#
# GITHUB_REPOSITORY names the repository (default earendil-works/pi), GITHUB_RUN_ID this run (without it, the bound is
# now).
set -euo pipefail
[ $# = 2 ] || {
	echo "usage: previous-contents.sh <artifact name> <folder>" >&2
	exit 2
}
name="$1"
folder="$2"
[ ! -e "$folder" ] || {
	echo "previous-contents: $folder exists" >&2
	exit 1
}
repository="${GITHUB_REPOSITORY:-earendil-works/pi}"
if [ -n "${GITHUB_RUN_ID:-}" ]; then
	before="$(gh api "repos/$repository/actions/runs/$GITHUB_RUN_ID" --jq .created_at)"
else
	before="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
fi
[[ "$before" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] ||
	{
		echo "previous-contents: no start time for this run: $before" >&2
		exit 1
	}
# Artifacts are kept 90 days: an older run has none.
since="$(date -u -v-91d +%Y-%m-%dT%H:%M:%SZ)"

# `<created_at> <id>` of each eligible run of the workflow file $1 and the event $2. ISO times sort as text.
runs_of() {
	local query="branch=main&status=success&event=$2&created=$since..$before&per_page=100"
	gh api --paginate "repos/$repository/actions/workflows/$1/runs?$query" \
		--jq ".workflow_runs[] | select(.event == \"$2\" and .head_branch == \"main\" and .conclusion == \"success\"
			and .created_at < \"$before\") | \"\(.created_at) \(.id)\""
}
# One assignment each, so set -e sees a failed query: a baseline is never picked from some of the runs alone.
schedule="$(runs_of pi-roam-mac-release.yml schedule)"
dispatch="$(runs_of pi-roam-mac-release.yml workflow_dispatch)"
former_schedule="$(runs_of p4-mac-release.yml schedule)"
former_dispatch="$(runs_of p4-mac-release.yml workflow_dispatch)"
runs="$(printf '%s\n%s\n%s\n%s\n' "$schedule" "$dispatch" "$former_schedule" "$former_dispatch" | LC_ALL=C sort -r)"

while read -r _ run; do
	[ -n "$run" ] || continue
	[[ "$run" =~ ^[0-9]+$ ]] || {
		echo "previous-contents: not a run id: $run" >&2
		exit 1
	}
	found="$(gh api "repos/$repository/actions/runs/$run/artifacts?per_page=100" \
		--jq "[.artifacts[] | select(.expired | not) | .name] | index(\"$name\") != null and index(\"Pi-contents\") != null")"
	[ "$found" = true ] || continue
	gh run download "$run" --repo "$repository" --name "$name" --dir "$folder" >&2
	echo "$run"
	exit 0
done <<<"$runs"
