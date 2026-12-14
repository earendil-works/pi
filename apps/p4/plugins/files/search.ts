// A search for files by name below a folder on a machine (`Files.search`, the `file` mention type's source, ERNDL-710):
// the folder listed whole within bounds (`SEARCH_BOUNDS`: entries and time), each entry ranked by its path relative to
// the folder on the composer's one scale (`rankLabel`), the best `SEARCH_MAX` answered, dotted paths (`dotted`: a
// dotfile, anything in a dot folder) after the rest unless the query is dotted itself. Through the machine's
// `listFiles` (pi-env's daemon: hidden files listed, what git ignores skipped, `node_modules` left out) where it has
// one; else, or where its daemon is older than `listFiles`, a walk over `openDirReader` here, breadth first, skipping
// `.git` and `node_modules`. One deadline for the whole listing, its entries counted as read (skipped ones too); a cut by
// either bound says so (`partial`); the caller's cancellation stops it. No cache: each query lists again; this is the
// fallback where the machine's daemon has no search (`file-index.ts`). Both searches score their answers on the same
// scale (`orderedScores`), so the page can order the finds of several places together.

import { awaitWithContext, BACKGROUND_CONTEXT, type Context, withCancel } from "@earendil-works/p4/v1";
import { rankLabel } from "@earendil-works/p4/v1/mentions";
import type { MachineHost } from "@earendil-works/p4/v1/server/environments";
import type { FilesFound } from "./contract.ts";
import { dotted } from "./dotted.ts";
import { joined, must } from "./places.ts";

/** How far one search lists: at most this many entries, for at most this long. */
export const SEARCH_BOUNDS = { entries: 20_000, ms: 2_000 } as const;

/** How many files one search answers at most: a source's top 20. */
export const SEARCH_MAX = 20;

/** The best `SEARCH_MAX` entries below `folder` (resolved) on `at` for `query`, and whether the listing was cut. */
export async function searchFiles(
	at: MachineHost,
	folder: string,
	query: string,
	context: Context,
): Promise<FilesFound> {
	const listing = await listed(at, folder, context);
	const last = !dotted(query);
	const ranked: Ranked[] = [];
	for (const { path, kind } of listing.entries) {
		const score = rankLabel(query, path);
		// A link is offered as a file: what it names is the reader's to resolve.
		if (score > 0)
			ranked.push({ path, kind: kind === "directory" ? "directory" : "file", score, last: last && dotted(path) });
	}
	ranked.sort(
		(a, b) =>
			Number(a.last) - Number(b.last) || b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
	);
	const best = ranked.slice(0, SEARCH_MAX);
	const scores = orderedScores(
		query,
		best.map(({ path }) => path),
	);
	return {
		files: best.map(({ path, kind }, at) => ({ path, kind, score: scores[at]! })),
		partial: listing.truncated,
	};
}

/**
 * The scores of `paths`, a search's answer for `query` in its order: each its rank on the composer's one scale
 * (`rankLabel`, at least 1: the search found it), never above the one before it, so the answer's order (dotted paths
 * last, the daemon's ranking) holds wherever scores order it, and an exact match in one place outranks loose ones in
 * another.
 */
export function orderedScores(query: string, paths: readonly string[]): number[] {
	const scores: number[] = [];
	let ceiling = Number.POSITIVE_INFINITY;
	for (const path of paths) {
		ceiling = Math.min(ceiling, Math.max(1, rankLabel(query, path)));
		scores.push(ceiling);
	}
	return scores;
}

/** An entry matching the query: its path, kind as offered, score, and whether it goes after the rest (dotted). */
type Ranked = {
	readonly path: string;
	readonly kind: "file" | "directory";
	readonly score: number;
	readonly last: boolean;
};

/** An entry of a listing: its path relative to the folder, and its kind (a machine's: `file`, `directory`, ...). */
type Listed = { readonly path: string; readonly kind: string };

/** What a listing gives: entries relative to the folder, and whether a bound cut it. */
type Listing = { readonly entries: readonly Listed[]; readonly truncated: boolean };

/** Names a walk never goes into (`listFiles` never lists `.git` and is told to leave out `node_modules`). */
const SKIPPED = new Set([".git", "node_modules"]);

/** Why a listing's context ended when its time bound passed. */
const PAST_BOUNDS = new Error("files: the search's time bound passed");

/**
 * `folder` listed within `SEARCH_BOUNDS`, one deadline for the whole listing: through the machine's `listFiles`, else
 * walked here. The caller's cancellation throws; the deadline cuts (`truncated`).
 */
async function listed(at: MachineHost, folder: string, context: Context): Promise<Listing> {
	const until = Date.now() + SEARCH_BOUNDS.ms;
	const { context: bound, cancel } = withCancel(context);
	const timer = setTimeout(() => cancel(PAST_BOUNDS), SEARCH_BOUNDS.ms);
	try {
		if (at.env.listFiles !== undefined) {
			const options = { exclude: ["node_modules"], maxEntries: SEARCH_BOUNDS.entries, timeoutMs: SEARCH_BOUNDS.ms };
			const result = await bounded(at.env.listFiles(folder, options, bound), bound, context);
			if (result === undefined) return CUT;
			if (result.ok) return result.value;
			if (bound.abortSignal?.aborted === true) return CUT;
			// A daemon released before `listFiles`: walked as a machine without one.
			if (result.error.code !== "not_supported") must(result);
		}
		return await walked(at, folder, until, bound, context);
	} finally {
		clearTimeout(timer);
		cancel();
	}
}

/** A listing the deadline ended before it answered: nothing, cut. */
const CUT: Listing = { entries: [], truncated: true };

/**
 * `work` within `bound`: its value, or `undefined` once `bound` ended (the deadline) even if `work` doesn't heed it; the
 * caller's cancellation (`caller`) throws.
 */
async function bounded<T>(work: Promise<T>, bound: Context, caller: Context): Promise<T | undefined> {
	try {
		return await awaitWithContext(work, bound);
	} catch (error) {
		caller.abortSignal?.throwIfAborted();
		if (bound.abortSignal?.aborted === true) return undefined;
		throw error;
	}
}

/** How many entries one read of a folder asks the machine for. */
const READ_BATCH = 1000;

/**
 * `folder` walked breadth first over `openDirReader` until `bound` ends or `until` passes (the deadline: `truncated`) or
 * `SEARCH_BOUNDS.entries` entries were read, every entry counted, also those skipped (`.git`, `node_modules`: never
 * opened). An unreadable folder is passed over; the caller's cancellation throws.
 */
async function walked(
	at: MachineHost,
	folder: string,
	until: number,
	bound: Context,
	caller: Context,
): Promise<Listing> {
	const entries: Listed[] = [];
	const folders = [""];
	let read = 0;
	for (let index = 0; index < folders.length; index++) {
		const next = folders[index]!;
		const opened = await bounded(
			at.env.openDirReader(next === "" ? folder : joined(folder, next), bound),
			bound,
			caller,
		);
		if (opened === undefined) return { entries, truncated: true };
		if (!opened.ok) {
			if (bound.abortSignal?.aborted === true) return { entries, truncated: true };
			continue;
		}
		const reader = opened.value;
		try {
			for (;;) {
				// The deadline read here too: a machine answering at once never lets the timer run.
				if (read >= SEARCH_BOUNDS.entries || Date.now() >= until) return { entries, truncated: true };
				const batch = await bounded(
					reader.next(Math.min(READ_BATCH, SEARCH_BOUNDS.entries - read), bound),
					bound,
					caller,
				);
				if (batch === undefined) return { entries, truncated: true };
				if (!batch.ok) {
					if (bound.abortSignal?.aborted === true) return { entries, truncated: true };
					break;
				}
				read += batch.value.entries.length;
				for (const { name, kind } of batch.value.entries) {
					const path = next === "" ? name : `${next}/${name}`;
					if (SKIPPED.has(name)) continue;
					entries.push({ path, kind });
					if (kind === "directory") folders.push(path);
				}
				if (batch.value.done) break;
			}
		} finally {
			// Closed whatever ended the walk: not under the ended deadline.
			await reader.close(BACKGROUND_CONTEXT);
		}
	}
	return { entries, truncated: false };
}
