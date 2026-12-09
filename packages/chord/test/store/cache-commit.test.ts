// Tests of an owner's commit feed (ERNDL-1389, design §10 "Cached tables"): once per adopted commit that changed any
// of the owner's caches, with all of them, after every cache adopted it and every per-table listener ran, inside the
// commit's batch; a commit its caches find unchanged, a refused or rolled-back step, and an owner with no commit
// listener tell nothing (the last allocating nothing in the dispatch); grouped commits one call each in queue
// order, each seeing its own commit adopted; a function declared twice told twice; a throwing listener removed and
// reported, the commit standing; another owner's cache refused; nothing after its owner's end.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { str } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { TableCache } from "../../src/store/cache.ts";
import { type CommitChanges, CommitFeed } from "../../src/store/cache-commit.ts";
import { CacheRefresh } from "../../src/store/cache-step.ts";
import { Interner } from "../../src/store/interner.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import type { TableHandle } from "../../src/store/table-handle.ts";
import { tableIn } from "../support.ts";
import { type CacheWorld, cacheWorld, commit, link, Refused, unreported } from "./cache-world.ts";

const Others = defineTable("others", { version: 1, columns: { id: str() }, key: ["id"] });

/** A table another owner caches. */
const Foreign = defineTable("foreign", { version: 1, columns: { id: str() }, key: ["id"] });

/** A world whose links cache shares its owner's commit feed with a cache of `Others`. */
async function twoCaches(): Promise<{ world: CacheWorld; others: TableCache; handle: TableHandle; feed: CommitFeed }> {
	const world = await cacheWorld();
	const handle = await tableIn(world.store, Others);
	const feed = world.cache.commits;
	const others = new TableCache(Others, handle.sql.table, {}, new Interner(), feed, "app.store");
	await others.load(world.store, unreported, context);
	return { world, others, handle, feed };
}

/** Commits writes to the links and the others in one transaction, as `self.tx` stages them, adopted in the batch. */
async function commitBoth(
	{ world, handle }: { world: CacheWorld; handle: TableHandle },
	write: (links: TableChanges, others: TableChanges) => void,
): Promise<void> {
	const staged: StagedWrite[] = [];
	const links = new TableChanges(world.handle, staged);
	const others = new TableChanges(handle, staged);
	write(links, others);
	const refresh = new CacheRefresh([links, others], context);
	staged.push(refresh.write);
	const fence = { admit: () => true, adopt: () => world.batch.commit(() => refresh.adopt(), context) };
	await world.store.commit(staged, fence, context);
}

/** Each cache's things or ids changed in `commit`, by `name`. */
function changedIds(commit: CommitChanges, caches: Record<string, TableCache>): Record<string, unknown[]> {
	return Object.fromEntries(
		Object.entries(caches).map(([name, cache]) => [
			name,
			commit.changes(cache).map(({ after, before }) => (after ?? before)!.thing ?? (after ?? before)!.id),
		]),
	);
}

describe("the commit feed", () => {
	it("tells its owner once per commit with all its changed caches, after every cache adopted and its listeners ran", async () => {
		const both = await twoCaches();
		const { world, others, feed } = both;
		feed.start(unreported);
		const told: unknown[] = [];
		world.cache.subscribe(() => told.push("links' listener"));
		others.subscribe(() => told.push("others' listener"));
		feed.listen((commit) => {
			told.push({
				changed: changedIds(commit, { links: world.cache, others }),
				sizes: [world.cache.size, others.size],
				inBatch: world.batch.running,
			});
		});
		await commitBoth(both, (links, rest) => {
			links.put(link("w", "a", "p/"));
			rest.put({ id: "x" });
		});
		await commit(world, { write: (tx) => tx.put(link("w", "b", "p/")) });
		expect(told).toEqual([
			"links' listener",
			"others' listener",
			{ changed: { links: ["a"], others: ["x"] }, sizes: [1, 1], inBatch: true },
			"links' listener",
			{ changed: { links: ["b"], others: [] }, sizes: [2, 1], inBatch: true },
		]);
	});

	it("an own cache the commit left unchanged gives the shared empty array; another owner's cache is refused", async () => {
		const { world, others, feed } = await twoCaches();
		const foreignHandle = await tableIn(world.store, Foreign);
		const foreign = new TableCache(Foreign, foreignHandle.sql.table, {}, new Interner(), new CommitFeed(), "other");
		feed.start(unreported);
		const seen: (readonly unknown[])[] = [];
		feed.listen((commit) => {
			seen.push(commit.changes(others));
			expect(() => commit.changes(foreign)).toThrow(
				new ChordError({
					code: "invalid",
					reason: "args",
					message: 'other: cache of "foreign" is not a cache of this object',
				}),
			);
		});
		await commit(world, { write: (tx) => tx.put(link("w", "a", "p/")) });
		await commit(world, { write: (tx) => tx.put(link("w", "b", "p/")) });
		expect(seen).toEqual([[], []]);
		// The kept arrays are one shared empty array: nothing is made for an unchanged cache.
		expect(seen[0]).toBe(seen[1]);
	});

	it("a commit leaving its caches unchanged tells nothing, nor does a refused one", async () => {
		const world = await cacheWorld([link("w", "a", "p/", 1)]);
		const feed = world.cache.commits;
		feed.start(unreported);
		let calls = 0;
		feed.listen(() => calls++);
		// The same values: an equal row is no change.
		await commit(world, { write: (tx) => tx.put(link("w", "a", "p/", 1)) });
		await expect(commit(world, { write: (tx) => tx.put(link("w", "b", "p/")), refuse: true })).rejects.toThrow(
			Refused,
		);
		expect(calls).toBe(0);
	});

	it("grouped commits: one call each, in queue order, each with its own changes; a refused one in the group none", async () => {
		const world = await cacheWorld([link("w", "a", "p/", 1)]);
		const feed = world.cache.commits;
		feed.start(unreported);
		const told: unknown[] = [];
		feed.listen((commit) =>
			told.push(commit.changes(world.cache).map(({ before, after }) => [before?.thing, before?.sort, after?.sort])),
		);
		// Queued at once: one group in the store's queue; the refused step rolls it back and its commits run alone.
		const first = commit(world, { write: (tx) => tx.put(link("w", "a", "p/", 2)) });
		const refused = commit(world, { write: (tx) => tx.put(link("w", "c", "p/")), refuse: true });
		const third = commit(world, { write: (tx) => tx.put(link("w", "a", "p/", 3)) });
		const [, outcome] = await Promise.allSettled([first, refused, third]);
		expect(outcome.status).toBe("rejected");
		expect(told).toEqual([[["a", 1, 2]], [["a", 2, 3]]]);
	});

	it("grouped commits: each call sees its own commit adopted, its rows before the group's earlier commit's", async () => {
		const world = await cacheWorld([link("w", "a", "p/", 0)]);
		const feed = world.cache.commits;
		feed.start(unreported);
		const told: unknown[] = [];
		feed.listen((commit) => {
			const adopted = world.cache.get({ workspace: "w", thing: "a" })?.sort;
			told.push([adopted, commit.changes(world.cache)[0]!.before?.sort]);
		});
		// Queued at once: one group in the store's queue.
		await Promise.all([1, 2, 3].map((sort) => commit(world, { write: (tx) => tx.put(link("w", "a", "p/", sort)) })));
		expect(told).toEqual([
			[1, 0],
			[2, 1],
			[3, 2],
		]);
	});

	it("a function declared several times is told once per declaration", async () => {
		const world = await cacheWorld();
		const feed = world.cache.commits;
		feed.start(unreported);
		let calls = 0;
		const listener = () => calls++;
		for (let declared = 0; declared < 16; declared++) feed.listen(listener);
		await commit(world, { write: (tx) => tx.put(link("w", "a", "p/")) });
		expect(calls).toBe(16);
	});

	it("a throwing listener is removed and reported, the commit stands and the other listeners are told", async () => {
		const world = await cacheWorld();
		const feed = world.cache.commits;
		const reported: unknown[] = [];
		feed.start((error) => reported.push(error));
		const told: string[] = [];
		feed.listen(() => {
			told.push("first");
			throw new Error("listener failed");
		});
		feed.listen(() => told.push("second"));
		await commit(world, { write: (tx) => tx.put(link("w", "a", "p/")) });
		await commit(world, { write: (tx) => tx.put(link("w", "b", "p/")) });
		expect(told).toEqual(["first", "second", "second"]);
		expect(reported).toEqual([new Error("listener failed")]);
		expect(world.cache.size).toBe(2);
	});

	it("tells nothing after its owner's end", async () => {
		const world = await cacheWorld();
		const feed = world.cache.commits;
		feed.start(unreported);
		let calls = 0;
		feed.listen(() => calls++);
		await commit(world, { write: (tx) => tx.put(link("w", "a", "p/")) });
		feed.end();
		await commit(world, { write: (tx) => tx.put(link("w", "b", "p/")) });
		expect(calls).toBe(1);
	});

	it("an owner with no commit listener costs a commit nothing: the quiet dispatch allocates nothing", () => {
		// The worker samples every allocation of warmed quiet dispatches, beside a control that makes a map per call;
		// interpreted only (`--max-opt=0`), so what ran is what is counted.
		const worker = fileURLToPath(new URL("./cache-commit.worker.ts", import.meta.url));
		const run = spawnSync(process.execPath, ["--max-opt=0", "--conditions=source", worker], {
			encoding: "utf8",
			timeout: 60_000,
		});
		expect(run.status, run.stderr).toBe(0);
		const { dispatch, control } = JSON.parse(run.stdout) as { dispatch: number; control: number };
		// The control shows the sampler sees a quiet path's allocations; the dispatch makes none.
		expect(control).toBeGreaterThan(0);
		expect(dispatch).toBe(0);
	});

	it("an owner with no commit listener costs a commit nothing: it is never told", async () => {
		const { world, feed } = await twoCaches();
		const tell = vi.spyOn(CommitFeed.prototype, "tell");
		try {
			await commit(world, { write: (tx) => tx.put(link("w", "a", "p/")) });
			expect(feed.listening).toBe(false);
			expect(tell).not.toHaveBeenCalled();
		} finally {
			tell.mockRestore();
		}
	});
});
