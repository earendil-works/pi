// The `@` search on a machine whose pi-env daemon searches: it walks the folder once and ranks each query in memory,
// so a query costs a round trip, not a listing of the whole folder (`search.ts` stays for machines without it).
//
// One `FileIndex` per `Files` object (its `linger` keeps it over typing pauses): one walk, of the folder and connection
// last searched. A walk put aside stays open until the searches reading it ended: two places of one composer search
// two folders at once, and neither closes the other's walk under it.
//
// Nothing tells a walk of changed files: a query once it is `REFRESH_FACTOR` times as old as it took (at least
// `REFRESH_MIN_MS`) starts the next, and queries answer from the current one until the next is complete, so a refresh
// never shows a half-walked folder. A query on a walk under way asks again until `WALKING_WAIT_MS` after its start, so
// the first query in a repository sees it whole, and a folder too large for that (a home folder) answers what was found
// so far.
//
// A search for folders alone (`only: "folders"`) asks the daemon for more matches and answers the folders among them
// and above them: the daemon ranks folders only by a name's start, so a loose match (`pdv` for `pi/dev`) shows as the
// folder holding the files it matched.

import { awaitWithContext, BACKGROUND_CONTEXT, type Context } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { ExecutionEnv, FileError, Result } from "@earendil-works/pi-roam/v1/server";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import type { FilesFound } from "./contract.ts";
import { dotted } from "./dotted.ts";
import { must } from "./places.ts";
import { orderedScores, SEARCH_MAX, type SearchOnly } from "./search.ts";

/** The searches of one `Files` object (see the file's head). */
export class FileIndex {
	#current: Walk | undefined;
	#next: Walk | undefined;

	/**
	 * The best `SEARCH_MAX` entries below `folder` (placed) on `at` for `query` (folders alone for `only: "folders"`),
	 * through the daemon's search; `undefined` where it has none: `searchFiles` answers then.
	 */
	async search(
		at: MachineHost,
		folder: string,
		query: string,
		context: Context,
		only: SearchOnly = undefined,
	): Promise<FilesFound | undefined> {
		const limit = only === "folders" ? ASKED_FOR_FOLDERS : ASKED;
		if (at.env.openFileSearch === undefined) return undefined;
		let walk = this.#current;
		if (walk === undefined || walk.env !== at.env || walk.folder !== folder) {
			this.close();
			walk = start(at.env, folder);
			this.#current = walk;
		}
		const first = walk;
		const found = await reading(first, async () => {
			if (await first.unsupported) return undefined;
			const next = this.#next;
			const fresh =
				next === undefined ? undefined : await reading(next, () => this.#fromNext(next, query, limit, context));
			if (fresh !== undefined) return fresh;
			// Another query may have put the next walk in its place meanwhile (and put this one aside).
			const now = this.#current?.env === at.env && this.#current.folder === folder ? this.#current : first;
			if (this.#next === undefined && stale(now)) this.#next = start(at.env, folder);
			return reading(now, () => this.#walked(now, query, limit, context));
		});
		if (found === undefined) return undefined;
		return only === "folders" ? foldersAnswer(found, query) : answer(found, query);
	}

	/** Puts every walk aside (each closed once no search reads it); the next search starts anew. */
	close(): void {
		for (const walk of [this.#current, this.#next]) if (walk !== undefined) retire(walk);
		this.#current = undefined;
		this.#next = undefined;
	}

	/** Next walk `next`'s answer once it is complete, which then replaces the current walk; else `undefined`. */
	async #fromNext(next: Walk, query: string, limit: number, context: Context): Promise<Found | undefined> {
		const found = await this.#asked(next, query, limit, context);
		if (!found.complete || this.#next !== next) return undefined;
		if (this.#current !== undefined) retire(this.#current);
		this.#current = next;
		this.#next = undefined;
		return found;
	}

	/**
	 * `walk` asked for `query`, again every `WALKING_MS` while it walks, until `WALKING_WAIT_MS` after its start: a
	 * folder too large to walk by then (a home folder) answers what was found so far without waiting.
	 */
	async #walked(walk: Walk, query: string, limit: number, context: Context): Promise<Found> {
		const until = walk.started + WALKING_WAIT_MS;
		for (;;) {
			const found = await this.#asked(walk, query, limit, context);
			if (found.complete || Date.now() >= until) return found;
			await awaitWithContext(new Promise((resolve) => setTimeout(resolve, WALKING_MS)), context);
		}
	}

	/**
	 * `walk` asked for `query`, at most `limit` matches. A walk that couldn't start, or a failure that is not the caller's cancellation (the
	 * connection lost), ends the walk, so the next search starts anew, and is thrown as the machine's refusal.
	 */
	async #asked(walk: Walk, query: string, limit: number, context: Context): Promise<Found> {
		const search = await walk.search;
		if (!search.ok) this.#forget(walk);
		const result = await must(search).query(query, { limit }, context);
		if (!result.ok) {
			context.abortSignal?.throwIfAborted();
			this.#forget(walk);
		}
		const found = must(result);
		if (found.complete) walk.walked ??= Date.now() - walk.started;
		return found;
	}

	/** Drops `walk` wherever it is kept, and puts it aside. */
	#forget(walk: Walk): void {
		if (this.#current === walk) this.#current = undefined;
		if (this.#next === walk) this.#next = undefined;
		retire(walk);
	}
}

/** A daemon's search of one folder, as `openFileSearch` opens it. */
type FileSearch = Extract<Awaited<ReturnType<NonNullable<ExecutionEnv["openFileSearch"]>>>, { ok: true }>["value"];

/** What one query of a daemon's search answers. */
type Found = Extract<Awaited<ReturnType<FileSearch["query"]>>, { ok: true }>["value"];

/**
 * One walk of `folder` over `env`: its search as it opens (`unsupported`: the daemon has none, released before it),
 * when it started, how long it took once a query found it complete, how many searches read it now, and whether it was
 * put aside (closed once none does).
 */
type Walk = {
	readonly env: ExecutionEnv;
	readonly folder: string;
	readonly started: number;
	readonly search: Promise<Result<FileSearch, FileError>>;
	readonly unsupported: Promise<boolean>;
	walked?: number;
	readers: number;
	retired: boolean;
};

/** Names a walk leaves out with everything below them, as `listFiles` does for `search.ts`. */
const EXCLUDE = ["node_modules"];

/**
 * A walk of `folder` over `env` (one with `openFileSearch`), started now. Opened apart from any caller's
 * cancellation: every later query of this `Files` object shares it.
 */
function start(env: ExecutionEnv, folder: string): Walk {
	// Called only once `FileIndex.search` found the environment searching.
	const search = env.openFileSearch!(folder, { exclude: EXCLUDE }, BACKGROUND_CONTEXT);
	return {
		env,
		folder,
		started: Date.now(),
		search,
		unsupported: search.then((opened) => !opened.ok && opened.error.code === "not_supported"),
		readers: 0,
		retired: false,
	};
}

/** `work` reading `walk`, which stays open until it ended (put aside meanwhile: closed then). */
async function reading<T>(walk: Walk, work: () => Promise<T>): Promise<T> {
	walk.readers += 1;
	try {
		return await work();
	} finally {
		walk.readers -= 1;
		if (walk.retired && walk.readers === 0) end(walk);
	}
}

/** Puts `walk` aside: closed now if no search reads it, else once the last one ended. */
function retire(walk: Walk): void {
	if (walk.retired) return;
	walk.retired = true;
	if (walk.readers === 0) end(walk);
}

/** Ends `walk`'s search in the daemon, once it opened; a search that failed to open has nothing to end. */
function end(walk: Walk): void {
	void walk.search.then((opened) => (opened.ok ? opened.value.close(BACKGROUND_CONTEXT) : undefined));
}

/** How much older than its walk took a walk may grow before a query starts the next one. */
const REFRESH_FACTOR = 5;

/** The least age at which a walk is refreshed: a repository walked in milliseconds is not walked on every keystroke. */
const REFRESH_MIN_MS = 1_000;

/** Whether `walk` is due to be walked again: complete, and older than its refresh age. */
function stale(walk: Walk): boolean {
	return (
		walk.walked !== undefined && Date.now() - walk.started >= Math.max(REFRESH_MIN_MS, REFRESH_FACTOR * walk.walked)
	);
}

/** How long after a walk's start queries wait for it to complete, at most. */
const WALKING_WAIT_MS = 600;

/** How often a query waiting on a walk asks again. */
const WALKING_MS = 50;

/** How many matches a query asks the daemon for: room to put dotted ones last and still answer `SEARCH_MAX`. */
const ASKED = 3 * SEARCH_MAX;

/**
 * What `found` answers for `query`: the best `SEARCH_MAX`, dotted paths last unless `query` is dotted, scored on the
 * composer's scale in that order (`orderedScores`), and cut while the walk is under way or was cut.
 */
function answer(found: Found, query: string): FilesFound {
	const asksDotted = dotted(query);
	const first = found.matches.filter((match) => asksDotted || !dotted(match.path));
	const last = asksDotted ? [] : found.matches.filter((match) => dotted(match.path));
	const best = [...first, ...last].slice(0, SEARCH_MAX);
	const scores = orderedScores(
		query,
		best.map(({ path }) => path),
	);
	return {
		files: best.map(({ path, dir }, at) => ({
			path,
			kind: dir ? "directory" : "file",
			score: scores[at]!,
		})),
		partial: !found.complete || found.truncated,
	};
}

/** How many matches a search for folders asks the daemon for: the folders above them are its candidates too. */
const ASKED_FOR_FOLDERS = 10 * SEARCH_MAX;

/**
 * What `found` answers for `query` searching folders alone: the matched folders and every folder above a match, each
 * ranked on its own path (`rankLabel`, those not matching left out), dotted ones last unless `query` is dotted, then
 * the better, the shallower, by path; the best `SEARCH_MAX`, scored in that order (`orderedScores`).
 */
function foldersAnswer(found: Found, query: string): FilesFound {
	const candidates = new Set<string>();
	for (const match of found.matches) {
		if (match.dir) candidates.add(match.path);
		// machine-paths: a daemon search's paths are relative, with `/` separators on every system.
		for (let end = match.path.indexOf("/"); end > 0; end = match.path.indexOf("/", end + 1))
			candidates.add(match.path.slice(0, end));
	}
	const asksDotted = dotted(query);
	const ranked = [...candidates]
		.map((path) => ({ path, score: rankLabel(query, path), last: !asksDotted && dotted(path), depth: depth(path) }))
		.filter(({ score }) => score > 0);
	ranked.sort(
		(a, b) =>
			Number(a.last) - Number(b.last) ||
			b.score - a.score ||
			a.depth - b.depth ||
			(a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
	);
	const best = ranked.slice(0, SEARCH_MAX);
	const scores = orderedScores(
		query,
		best.map(({ path }) => path),
	);
	return {
		files: best.map(({ path }, at) => ({ path, kind: "directory", score: scores[at]! })),
		partial: !found.complete || found.truncated,
	};
}

/** How many `/` separators relative search path `path` holds: how deep below the searched folder it is. */
function depth(path: string): number {
	let count = 0;
	for (const char of path) if (char === "/") count += 1;
	return count;
}
