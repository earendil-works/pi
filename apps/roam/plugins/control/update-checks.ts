// One run of the plugin sources' update checks (target §21, "Plugin sources"): every source that follows something (a
// range, a dist-tag, a branch, the remote's HEAD), is admitted and runs the copy its request asks for, asked its
// registry or remote through the base's `check` (reads only: never a retry, never an install), four at a time, each
// result kept with the running artifact, request and record revision it judged. A refused source is never asked.

import {
	type Artifact,
	type Context,
	epochNow,
	type PluginSourceKey,
	type UpdateCheck,
} from "@earendil-works/pi-roam/v1";
import type { ListedSource } from "@earendil-works/pi-roam/v1/server";
import type { SourceUpdateRow } from "./sources-store.ts";

/** How many sources are asked at once: N sources take at most ⌈N / 4⌉ checks' time (each bounded by the base). */
const AT_ONCE = 4;

/** Checks every source of `listed` that follows something and runs a copy, `AT_ONCE` at a time; answers each result. */
export async function checkSources(
	listed: readonly ListedSource[],
	check: (source: PluginSourceKey, context: Context) => Promise<UpdateCheck>,
	context: Context,
): Promise<SourceUpdateRow[]> {
	const due = listed.flatMap((source) => {
		const against = checkedAgainst(source);
		return against === undefined ? [] : [{ source, against }];
	});
	const results: SourceUpdateRow[] = [];
	let next = 0;
	const worker = async () => {
		for (let at = next++; at < due.length; at = next++) {
			const { source, against } = due[at] as (typeof due)[number];
			const result = await check(source.source, context);
			results.push({
				source: source.source,
				against,
				request: source.request,
				revision: source.revision,
				checkedAt: epochNow(),
				result,
			});
		}
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, due.length) }, worker));
	return results;
}

/**
 * What a run checks `source` against: its running npm or git artifact when it follows something, is admitted and runs
 * what its request asks (case `current`); undefined when it isn't checked (pinned, a folder, refused, nothing running;
 * a changed request, whose running copy is a fallback another ref resolved: an offer for it would be credited to the
 * new request).
 */
function checkedAgainst(source: ListedSource): Artifact | undefined {
	const running = source.running;
	if (running === null || running.kind === "dir") return undefined;
	return !source.pinned && source.admitted && source.case === "current" ? running : undefined;
}
