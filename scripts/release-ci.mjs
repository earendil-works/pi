/**
 * Waits for CI (ci.yml: every package's and Pi Roam's whole suite) to pass for a commit before scripts/release.mjs tags
 * a release of it. ci-passed.yml asks the same of the tag's own run before anything is published; asked here first, a
 * red main is known before the tag exists.
 */

const RUNS_URL = "https://api.github.com/repos/earendil-works/pi/actions/workflows/ci.yml/runs";
/** Two polls a minute stay below GitHub's 60 requests an hour without a token for a CI run (about 6 minutes). */
const POLL_MS = 30_000;

/**
 * What `runs`, ci.yml's push runs of one commit as GitHub lists them, say of it: "passed" once one succeeded, "none",
 * "running", or "failed" with the newest run's `url`.
 */
export function ciVerdict(runs) {
	if (runs.some((run) => run.conclusion === "success")) return { kind: "passed" };
	if (runs.length === 0) return { kind: "none" };
	if (runs.some((run) => run.status !== "completed")) return { kind: "running" };
	return { kind: "failed", url: runs[0].html_url };
}

/** Resolves once CI passed for `sha`, waiting while it runs; rejects when it failed or has no run. */
export async function waitForCi(sha, { fetchRuns = fetchCiRuns, pollMs = POLL_MS } = {}) {
	for (let waited = false; ; waited = true) {
		const verdict = ciVerdict(await fetchRuns(sha));
		switch (verdict.kind) {
			case "passed":
				return;
			case "none":
				throw new Error(`CI has no run for ${sha}. Just pushed: try again in a minute.`);
			case "failed":
				throw new Error(`CI failed for ${sha}: ${verdict.url}\nFix main, or re-run its failed jobs, then release.`);
			case "running":
				if (!waited) console.log("  CI is still running, waiting for it...");
				await new Promise((resolve) => setTimeout(resolve, pollMs));
		}
	}
}

async function fetchCiRuns(sha) {
	// The repository is public; a token only raises GitHub's limit of 60 requests an hour.
	const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
	const response = await fetch(`${RUNS_URL}?head_sha=${sha}&event=push&per_page=100`, {
		headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
	});
	if (!response.ok) throw new Error(`GitHub answered ${response.status} when asked for CI's runs of ${sha}`);
	return (await response.json()).workflow_runs;
}
