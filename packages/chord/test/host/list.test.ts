// Lists (slice 14 §4, test list `host/list` and 19; decision "A list is its query's rows through one end"): the rows
// from the start of the order through one end. After every published frame of randomized runs (touches, inserts,
// deletes, bulk writes, group commits) the list's value is a gapless, duplicate-free prefix of the true order, and the
// whole order when `moreAfter` is false. `more` adds only inserts; a row moving to the top is one move; a list that
// shows everything takes every row; a bulk write is in its commit's frame; other arguments switch in one frame to a
// first page; a reload keeps the end; a failed run and a `more` beside a commit lose no loaded row. A whole list
// (ERNDL-1411, no options) reads every row with no limit and follows commits as any window. The model and the earlier
// bugs: `list-model.test.ts`.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withCancel } from "../../src/context/index.ts";
import {
	arr,
	hostKind,
	int,
	listOf,
	local,
	method,
	obj,
	opt,
	queries,
	remote,
	str,
} from "../../src/contracts/index.ts";
import { applyImmutable } from "../../src/delta/index.ts";
import {
	createHost,
	defineFacet,
	type FacetHost,
	type Host,
	type HostError,
	type StoreSelf,
} from "../../src/host/index.ts";
import type { AnyHost } from "../../src/host/internal.ts";
import { List } from "../../src/host/list.ts";
import { ListWindow } from "../../src/host/list-window.ts";
import { resolveWatchable } from "../../src/host/reference.ts";
import type { JsonValue } from "../../src/json.ts";
import { memoryLinkPair } from "../../src/link/index.ts";
import type { SqliteValue } from "../../src/sqlite/index.ts";
import type { Source, Subscriber } from "../../src/state/internal.ts";
import { defineColumns } from "../../src/store/column-set.ts";
import { eq, exists } from "../../src/store/expression.ts";
import { host } from "../../src/store/host-column.ts";
import { query } from "../../src/store/query.ts";
import { Read } from "../../src/store/read.ts";
import { ReadPlan } from "../../src/store/read-plan.ts";
import { ReadRefresh } from "../../src/store/reads.ts";
import type { KeyedChange } from "../../src/store/skip.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import type { WatchCall } from "../../src/watch.ts";
import {
	changesOf,
	delivered,
	expectCollected,
	flushed,
	following,
	holdNextCommit,
	instancesOf,
	memoryStore,
	Session,
	type TestPrincipal,
	transported,
} from "../support.ts";
import { Board as FollowedBoard, Store as FollowedStore, followedWorld, serveFollowed } from "./fixtures/followed.ts";

const Rows = defineTable("rows", {
	version: 1,
	columns: { id: int(), group: str(), touched: int(), title: str({ default: "" }) },
	key: ["id"],
	indexes: { by_group: ["group", "touched"] },
});
const Item = obj({ id: int(), touched: int() });
const Row = obj({ id: int(), group: str(), touched: int() });

const Store = local("app.rows", {
	version: 1,
	params: {},
	members: {
		rows: queries(Item, {
			ofGroup: obj({ group: str() }),
			ofOther: obj({ group: str() }),
			"of.Group": obj({ group: str() }),
		}),
		other: queries(Item, { ofGroup: obj({ group: str() }) }),
		// A member whose name and its query's join to what `rows`' "of.Group" joins to: another query all the same.
		"rows.of": queries(Item, { Group: obj({ group: str() }) }),
		write: method(arr(obj({ put: Row }))),
		touch: method(obj({ id: int(), at: int() })),
		drop: method(int()),
		// One transaction: a row deleted and another put.
		replace: method(obj({ drop: int(), put: Row })),
		clear: method(str()),
	},
});
const Screen = local("app.screen", {
	version: 1,
	params: { view: str() },
	members: {
		list: listOf(Item),
		more: method(),
		show: method(str()),
	},
});

const Server = hostKind("server");

/** The screen as a client holds it over a link: the list of group "a" and `more`. */
const Board = remote("app.board", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { list: listOf(Item) },
	methods: { more: method() },
});

/** What the tests count: how often the screen's factory ran. */
type Probe = { factories: number };

/**
 * What a test adds to the store's factory, and takes of it: more declarations (a native), its named queries; `swapped`
 * declares its two `queries` members in the other order, `aliased` returns `rows`' queries as `other` too, `unmapped`
 * is a row id its mapping throws on.
 */
type StoreProbe = {
	declare?: (self: StoreSelf) => void;
	queries?: WeakRef<object>[];
	swapped?: boolean;
	aliased?: boolean;
	unmapped?: number;
};

function serveStore(h: FacetHost, direction: "asc" | "desc" = "desc", probe: StoreProbe = {}): void {
	h.serve(Store, (_, self) => {
		const table = self.table(Rows);
		probe.declare?.(self);
		const options = {
			map: (row: { readonly id: number; readonly touched: number }) => {
				if (row.id === probe.unmapped) throw new Error("a row the mapping cannot read");
				return { id: row.id, touched: row.touched };
			},
			reads: ["id", "touched"],
		} as const;
		const declareRows = () =>
			self.queries(table, options, {
				// by_group (group, touched): the newest touched first.
				ofGroup: ({ group }: { group: string }) =>
					query(Rows)
						.where((r) => eq(r.group, group))
						.orderBy((r) => r.touched, direction),
				// Another query of the same table, order and arguments: the rows of group "b", whatever is asked.
				ofOther: (_args: { group: string }) =>
					query(Rows)
						.where((r) => eq(r.group, "b"))
						.orderBy((r) => r.touched, direction),
				"of.Group": ({ group }: { group: string }) =>
					query(Rows)
						.where((r) => eq(r.group, group))
						.orderBy((r) => r.touched, direction),
			});
		// A second member with a query of the same name, table and order: the rows of group "b".
		const declareOther = () =>
			self.queries(table, options, {
				ofGroup: (_args: { group: string }) =>
					query(Rows)
						.where((r) => eq(r.group, "b"))
						.orderBy((r) => r.touched, direction),
			});
		let rows: ReturnType<typeof declareRows>;
		let other: ReturnType<typeof declareOther>;
		if (probe.swapped === true) {
			other = declareOther();
			rows = declareRows();
		} else {
			rows = declareRows();
			other = declareOther();
		}
		const rowsOf = self.queries(table, options, {
			Group: (_args: { group: string }) =>
				query(Rows)
					.where((r) => eq(r.group, "b"))
					.orderBy((r) => r.touched, direction),
		});
		probe.queries?.push(new WeakRef(rows.ofGroup));
		return {
			rows,
			other: probe.aliased === true ? rows : other,
			"rows.of": rowsOf,
			write: async (puts, ctx) => {
				await self.tx(async (tx) => {
					for (const { put } of puts) tx.put(table, put);
				}, ctx);
				return null;
			},
			touch: async ({ id, at }, ctx) => {
				await self.tx(async (tx) => tx.update(table, { id }, { touched: at }), ctx);
				return null;
			},
			drop: async (id, ctx) => {
				await self.tx(async (tx) => tx.delete(table, { id }), ctx);
				return null;
			},
			replace: async ({ drop, put }, ctx) => {
				await self.tx(async (tx) => {
					tx.delete(table, { id: drop });
					tx.put(table, put);
				}, ctx);
				return null;
			},
			clear: async (group, ctx) => {
				await self.tx(async (tx) => tx.deleteWhere(table, (r) => eq(r.group, group)), ctx);
				return null;
			},
		};
	});
}

/** The named query a screen lists. */
type Listed = "ofGroup" | "ofOther" | "other.ofGroup" | "rows/of.Group" | "rows.of/Group";

/** A screen's pages: `first` rows each, or the whole list (`self.list` without options). */
type Pages = number | "whole";

function serveScreen(h: FacetHost, first: Pages, probe: Probe, listed: Listed): void {
	h.serve(Screen, (_params, self) => {
		probe.factories++;
		const shown = self.writable("a");
		// "refused": arguments the provider's schema refuses (a number for a string).
		const args = self.derive([shown], ([group]) => ({ group: group === "refused" ? 5 : group }) as { group: string });
		const store = self.get(Store, {});
		const named =
			listed === "other.ofGroup"
				? store.other.ofGroup
				: listed === "rows/of.Group"
					? store.rows["of.Group"]
					: listed === "rows.of/Group"
						? store["rows.of"].Group
						: store.rows[listed];
		// A whole list has no `more`: the screen's answers `null`.
		const list =
			first === "whole"
				? { ...self.list("rows", [[named, args]]), more: async () => null }
				: self.list("rows", [[named, args]], { first });
		return {
			list: list.value,
			more: (ctx) => list.more(ctx),
			show: async (group) => {
				shown.set(group);
				return null;
			},
		};
	});
}

type Plugin = { readonly name: string; readonly facet: ReturnType<typeof defineFacet> };
const storePlugin = (direction?: "asc" | "desc", probe?: StoreProbe): Plugin => ({
	name: "@test/store",
	facet: defineFacet((h) => serveStore(h, direction, probe)),
});
const screenPlugin = (first: Pages, probe: Probe = { factories: 0 }, listed: Listed = "ofGroup"): Plugin => ({
	name: "@test/screen",
	facet: defineFacet((h) => serveScreen(h, first, probe, listed)),
});

/**
 * A host with the store and a screen of pages of `first` rows (or whole) listing `listed`; `seed` rows of group "a"
 * touched at their id.
 */
async function hosted(first: Pages, seed: number, probe?: Probe, storeProbe?: StoreProbe, listed?: Listed) {
	const store: ChordStore = await memoryStore();
	const host: Host = createHost({ store, onError: () => {} });
	const plugins = { store: storePlugin(undefined, storeProbe), screen: screenPlugin(first, probe, listed) };
	await host.load([plugins.store, plugins.screen], context);
	const rows = await host.get(Store, {}, context);
	const all = Array.from({ length: seed }, (_, index) => ({ put: { id: index + 1, group: "a", touched: index + 1 } }));
	if (all.length > 0) await rows.write(all, context);
	const screen = await following(await host.get(Screen, { view: "v" }, context), "list");
	const close = async (): Promise<void> => {
		await host.close(context);
		await store.close(context);
	};
	return { store, host, rows, screen, plugins, close };
}

const ids = (list: { readonly rows: readonly { readonly id: number }[] }): number[] => list.rows.map((row) => row.id);

/** Resolves once the store queued its next commit (the commit's place in the queue is taken). */
function nextCommitQueued(store: ChordStore): Promise<void> {
	const commit = store.commit.bind(store);
	const queued = Promise.withResolvers<void>();
	store.commit = (...args) => {
		store.commit = commit;
		const committed = commit(...args);
		queued.resolve();
		return committed;
	};
	return queued.promise;
}

/** A small deterministic generator (mulberry32). */
function random(seed: number): { int(below: number): number; chance(p: number): boolean } {
	let state = seed >>> 0;
	const next = (): number => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return { int: (below) => Math.floor(next() * below), chance: (p) => next() < p };
}

describe("the invariant", () => {
	for (const seed of [1, 2, 3, 4]) {
		it(`after every frame the value is a gapless prefix of the true order (seed ${seed})`, async () => {
			const first = 5;
			const { rows, screen, close } = await hosted(first, 12);
			const r = random(seed);
			const truth = new Map<number, number>(Array.from({ length: 12 }, (_, index) => [index + 1, index + 1]));
			let clock = 100;
			let nextId = 13;
			/** The true order: newest touched first, ties by id (the key appended to the order). */
			const order = (): number[] => [...truth].sort(([a, at], [b, bt]) => bt - at || b - a).map(([id]) => id);
			const check = (step: string): void => {
				const { rows: shown, moreAfter } = screen.list.value;
				const expected = order();
				expect(ids({ rows: shown }), step).toEqual(expected.slice(0, shown.length));
				if (!moreAfter) expect(shown.length, `${step}: the whole order`).toBe(expected.length);
			};
			for (let step = 0; step < 300; step++) {
				const pending: Promise<unknown>[] = [];
				// One commit, or a group of commits queued together.
				for (let commit = r.chance(0.2) ? 3 : 1; commit > 0; commit--) {
					const kind = r.int(10);
					const live = [...truth.keys()];
					const pick = live[r.int(live.length)];
					if (kind < 4 && pick !== undefined) {
						truth.set(pick, ++clock);
						pending.push(rows.touch({ id: pick, at: clock }, context));
					} else if (kind < 6) {
						const id = nextId++;
						const at = r.chance(0.5) ? ++clock : r.int(50);
						truth.set(id, at);
						pending.push(rows.write([{ put: { id, group: "a", touched: at } }], context));
					} else if (kind < 8 && pick !== undefined) {
						truth.delete(pick);
						pending.push(rows.drop(pick, context));
					} else if (kind === 8) {
						// A bulk write of many pages' rows at once.
						const bulk = Array.from({ length: 4 * first }, () => {
							const id = nextId++;
							const at = r.chance(0.5) ? ++clock : r.int(50);
							truth.set(id, at);
							return { put: { id, group: "a", touched: at } };
						});
						pending.push(rows.write(bulk, context));
					} else pending.push(screen.more(context));
				}
				await Promise.all(pending);
				await flushed();
				check(`seed ${seed}, step ${step}`);
			}
			// Loading to the end shows the whole order.
			for (let page = 0; page < 200 && screen.list.value.moreAfter; page++) await screen.more(context);
			expect(ids(screen.list.value)).toEqual(order());
			await close();
		});
	}
});

describe("pages", () => {
	it("loads a first page, and with more only the next rows: the loaded ones are the same objects", async () => {
		const { screen, close } = await hosted(3, 8);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[8, 7, 6], true]);
		const loaded = screen.list.value.rows;
		const watch = await screen.list.watch(context);
		const calls = changesOf(watch);
		await Promise.all([screen.more(context), screen.more(context)]);
		await delivered();
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
		for (const [index, row] of loaded.entries()) expect(screen.list.value.rows[index]).toBe(row);
		// Two calls at once: both asked as they were called, one load takes both pages, one frame adds their rows.
		expect(calls.map((call) => (call.kind === "value" ? ids(call.value) : call.kind))).toEqual([
			[8, 7, 6, 5, 4, 3, 2, 1],
		]);
		watch.stop();
		await close();
	});

	it("moves a row touched in a later page to the top: one frame, no gap, no duplicate", async () => {
		const { rows, screen, close } = await hosted(3, 9);
		await screen.more(context);
		await screen.more(context);
		const watch = await screen.list.watch(context);
		const calls = changesOf(watch);
		await rows.touch({ id: 2, at: 100 }, context);
		await delivered();
		expect(ids(screen.list.value)).toEqual([2, 9, 8, 7, 6, 5, 4, 3, 1]);
		expect(calls).toHaveLength(1);
		watch.stop();
		await close();
	});

	it("a row moving between two pages sets the list once per page and publishes one frame, diffed from the value before the commit", async () => {
		const { rows, screen, close } = await hosted(3, 9);
		await screen.more(context);
		await screen.more(context);
		const before = screen.list.value as unknown as JsonValue;
		// As a link's provider side follows it: every frame in its batch, none folded (a watch folds them).
		const source = resolveWatchable(screen.list) as Source;
		const calls: WatchCall<JsonValue>[] = [];
		const subscriber: Subscriber = {
			advance: (call) => void calls.push(call),
			end: () => {},
			endAfterDelivery: () => {},
		};
		source.subscribe(subscriber);
		// Row 2 leaves the third page and enters the first: both pages adopt in one commit.
		await rows.touch({ id: 2, at: 100 }, context);
		await flushed();
		expect(calls).toHaveLength(1);
		const [call] = calls;
		if (call?.kind !== "value") throw new Error("no value call");
		expect(ids(call.value as never)).toEqual([2, 9, 8, 7, 6, 5, 4, 3, 1]);
		expect(applyImmutable(before, call.ops)).toEqual(call.value);
		source.unsubscribe(subscriber);
		await close();
	});

	it("over a link, the last row of a second page moving to the top is one state message: no protocol error, the link stays open", async () => {
		const store: ChordStore = await memoryStore();
		const errors: HostError[] = [];
		const server: Host = createHost({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (error) => errors.push(error),
		});
		const board = defineFacet((h) =>
			h.serve(Board, (_params, _principal, self) => {
				const args = self.derive([self.writable("a")], ([group]) => ({ group }));
				const list = self.list("rows", [[self.get(Store, {}).rows.ofGroup, args]], { first: 3 });
				return { list: list.value, more: (ctx) => list.more(ctx) };
			}),
		);
		await server.load([storePlugin(), { name: "@test/board", facet: board }], context);
		const rows = await server.get(Store, {}, context);
		await rows.write(
			[1, 2, 3, 4].map((id) => ({ put: { id, group: "a", touched: id } })),
			context,
		);
		const client: Host = createHost({ onError: (error) => errors.push(error) });
		await client.load([], context);
		const [up, down] = memoryLinkPair();
		server.accept(up, { principal: { kind: "owner" } }, context);
		client.connect(down, { principal: { kind: "server" } }, context);
		const held = await following(await client.get(Board, {}, context), "list");
		await held.more(context);
		await transported();
		expect(ids(held.list.value)).toEqual([4, 3, 2, 1]);
		// The one row of the second page becomes the first row of the first.
		await rows.touch({ id: 1, at: 100 }, context);
		await transported();
		expect(errors).toEqual([]);
		expect(held.state.value).toEqual({ kind: "live" });
		expect(ids(held.list.value)).toEqual([1, 4, 3, 2]);
		held.release();
		await client.close(context);
		await server.close(context);
		await store.close(context);
	});

	it("takes a row behind it while it shows every row (empty, short and exactly full); with an end, it waits", async () => {
		for (const seed of [0, 2, 3]) {
			const { rows, screen, close } = await hosted(3, seed);
			expect([ids(screen.list.value).length, screen.list.value.moreAfter]).toEqual([seed, false]);
			// A row behind everything shown (the order is descending: the oldest touch is last).
			await rows.write([{ put: { id: 50, group: "a", touched: 0 } }], context);
			expect([ids(screen.list.value).at(-1), screen.list.value.moreAfter]).toEqual([50, false]);
			await close();
		}
		// A list with an end: a row behind it is not shown until `more`.
		const { rows, screen, close } = await hosted(3, 4);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[4, 3, 2], true]);
		await rows.write([{ put: { id: 50, group: "a", touched: 0 } }], context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[4, 3, 2], true]);
		await screen.more(context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[4, 3, 2, 1, 50], false]);
		await close();
	});

	it("a stale moreAfter is corrected by a more that loads nothing; from then on every row behind joins", async () => {
		const { rows, screen, close } = await hosted(2, 3);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[3, 2], true]);
		// The row behind the end goes: the list cannot know, and still says more.
		await rows.drop(1, context);
		expect(screen.list.value.moreAfter).toBe(true);
		await screen.more(context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[3, 2], false]);
		// It shows every row now: a row behind joins.
		await rows.write([{ put: { id: 9, group: "a", touched: 0 } }], context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[3, 2, 9], false]);
		await close();
	});

	it("shows every row a bulk write brings into its range in that commit's frame (no cap)", async () => {
		const first = 2;
		const { rows, screen, close } = await hosted(first, 4);
		await screen.more(context);
		const watch = await screen.list.watch(context);
		const calls = changesOf(watch);
		// Twenty rows in front of the end in one write: every one in the one frame, no loaded row gone.
		const bulk = Array.from({ length: 20 }, (_, index) => ({
			put: { id: 100 + index, group: "a", touched: 1000 + index },
		}));
		await rows.write(bulk, context);
		await flushed();
		await delivered();
		const expected = [...bulk.map(({ put }) => put.id).reverse(), 4, 3, 2, 1];
		expect(calls.map((call) => (call.kind === "value" ? ids(call.value) : call.kind))).toEqual([expected]);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([expected, false]);
		watch.stop();
		await close();
	});

	it("is one read of the store however often its rows move, and keeps every loaded row", async () => {
		const first = 4;
		const { rows, screen, store, close } = await hosted(first, 40);
		for (let page = 0; page < 12; page++) await screen.more(context);
		expect(ids(screen.list.value)).toHaveLength(40);
		for (let touch = 0; touch < 400; touch++)
			await rows.touch({ id: 1 + ((touch * 7) % 40), at: 1000 + touch }, context);
		expect(ids(screen.list.value)).toHaveLength(40);
		expect(store.reads.on("app.rows:rows")?.size).toBe(1);
		await close();
	});
});

describe("a whole list over a named query (ERNDL-1411)", () => {
	/** The limits of the selects and the number of keyed statements `read`'s plan makes from now on. */
	function counted(store: ChordStore): { readonly limits: number[]; paired: number } {
		const [read] = [...store.reads.on("app.rows:rows")!];
		const plan = read!.plan;
		const counts = { limits: [] as number[], paired: 0 };
		const select = plan.select.bind(plan);
		plan.select = (range) => {
			counts.limits.push(range.limit);
			return select(range);
		};
		const paired = plan.paired.bind(plan);
		plan.paired = (...args) => {
			counts.paired++;
			return paired(...args);
		};
		return counts;
	}

	it("reads every row in its first run, with no limit: no end, moreAfter false", async () => {
		const limits: number[] = [];
		const select = ReadPlan.prototype.select;
		ReadPlan.prototype.select = function (range) {
			limits.push(range.limit);
			return select.call(this, range);
		};
		try {
			const { screen, close } = await hosted("whole", 60);
			const all = Array.from({ length: 60 }, (_, at) => 60 - at);
			expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([all, false]);
			expect(limits).toEqual([-1]);
			await close();
		} finally {
			ReadPlan.prototype.select = select;
		}
	});

	it("follows a keyed write by its rows: one keyed statement, no run", async () => {
		const { rows, screen, store, close } = await hosted("whole", 60);
		const counts = counted(store);
		await rows.touch({ id: 5, at: 500 }, context);
		await rows.write([{ put: { id: 61, group: "a", touched: 30 } }], context);
		expect(counts).toEqual({ limits: [], paired: 2 });
		const all = Array.from({ length: 60 }, (_, at) => 60 - at).filter((id) => id !== 5);
		all.splice(all.indexOf(30), 0, 61);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[5, ...all], false]);
		await close();
	});

	it("runs whole, with no limit, for a write that names no row and for many written rows", async () => {
		const { rows, screen, store, close } = await hosted("whole", 10);
		await rows.write([{ put: { id: 50, group: "b", touched: 50 } }], context);
		const counts = counted(store);
		const bulk = Array.from({ length: 20 }, (_, at) => ({ put: { id: 100 + at, group: "a", touched: 1000 + at } }));
		await rows.write(bulk, context);
		const expected = [...bulk.map(({ put }) => put.id).reverse(), 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([expected, false]);
		await rows.clear("a", context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[], false]);
		// The twenty: eight followed by key, the ninth past `max(8, rows / 8)` runs it; the bulk delete runs it
		// at once.
		expect(counts).toEqual({ limits: [-1, -1], paired: 8 });
		await close();
	});

	// Round 1 (Astra): an eighth of the rows is followed by key in one step; one written row more runs it whole.
	it("follows up to an eighth of its rows by key in one step, and runs whole past that", async () => {
		const { rows, screen, store, close } = await hosted("whole", 128);
		const counts = counted(store);
		const written = (count: number, touched: number) =>
			Array.from({ length: count }, (_, at) => ({ put: { id: at + 1, group: "a", touched: touched + at } }));
		await rows.write(written(16, 200), context);
		expect(counts).toEqual({ limits: [], paired: 16 });
		await rows.write(written(17, 400), context);
		expect(counts).toEqual({ limits: [-1], paired: 32 });
		const touchedLast = Array.from({ length: 17 }, (_, at) => 17 - at);
		const rest = Array.from({ length: 111 }, (_, at) => 128 - at);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[...touchedLast, ...rest], false]);
		await close();
	});

	// Round 1 (Opus S1, Astra): the whole list's object kept "no end", and a paged successor read every row through it.
	it("keeps no end: its object's successor reading pages opens a first page", async () => {
		const { screen, host, plugins, close } = await hosted("whole", 10);
		expect(ids(screen.list.value)).toHaveLength(10);
		await host.reload([plugins.store, screenPlugin(3)], context);
		await flushed();
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[10, 9, 8], true]);
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([10, 9, 8, 7, 6, 5]);
		await close();
	});

	// Round 2 (Astra must): the end paged code kept was forgotten only once the whole list published a value; one whose
	// first read failed left it to the next paged successor.
	it("forgets an end paged code kept from its declaration, also when its first read fails", async () => {
		// Row 1 sorts last: neither the two pages nor a first page reads it; the whole list's first run does, and
		// fails.
		const { screen, host, plugins, close } = await hosted(2, 10, undefined, { unmapped: 1 });
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([10, 9, 8, 7]);
		expect((await host.reload([plugins.store, screenPlugin("whole")], context)).failed).toEqual([]);
		await flushed();
		expect(screen.state.value.kind).toBe("failed");
		expect((await host.reload([plugins.store, screenPlugin(2)], context)).failed).toEqual([]);
		await flushed();
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[10, 9], true]);
		await close();
	});

	it("forgets an end paged code kept before it: pages, whole, then pages again is a first page", async () => {
		const { screen, host, plugins, close } = await hosted(3, 10);
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([10, 9, 8, 7, 6, 5]);
		await host.reload([plugins.store, screenPlugin("whole")], context);
		await flushed();
		expect(ids(screen.list.value)).toHaveLength(10);
		await host.reload([plugins.store, screenPlugin(3)], context);
		await flushed();
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[10, 9, 8], true]);
		await close();
	});

	it("reads every row when its object's successor reads it whole after pages: the kept end is ignored", async () => {
		const { screen, host, plugins, close } = await hosted(3, 10);
		await screen.more(context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[10, 9, 8, 7, 6, 5], true]);
		await host.reload([plugins.store, screenPlugin("whole")], context);
		await flushed();
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[10, 9, 8, 7, 6, 5, 4, 3, 2, 1], false]);
		await close();
	});
});

describe("arguments that follow a value", () => {
	// Round 3 (Astra 3): a switch's first load was dropped for a commit's run waiting for adoption; the commit was
	// refused, and the list stayed on the old arguments.
	it("switch to the new rows when a commit beside the first load is refused", async () => {
		const { rows, screen, store, close } = await hosted(2, 6);
		await rows.write([{ put: { id: 99, group: "b", touched: 9 } }], context);
		const fetch = Read.prototype.fetch;
		const loading = Promise.withResolvers<void>();
		const load = Promise.withResolvers<void>();
		let first = true;
		Read.prototype.fetch = async function (this: Read, ...args) {
			const run = await fetch.apply(this, args);
			if (!first || this.what.kind !== "window" || args[2]?.kind === "step") return run;
			first = false;
			loading.resolve();
			await load.promise;
			return run;
		};
		const commit = store.commit.bind(store);
		const staged = Promise.withResolvers<void>();
		const refuse = Promise.withResolvers<void>();
		const refused: StagedWrite = {
			order: "write",
			apply: async () => {
				staged.resolve();
				await refuse.promise;
				throw new Error("CHECK constraint failed: refused beside the first load");
			},
		};
		try {
			await screen.show("b", context);
			await loading.promise;
			store.commit = (writes, fence, ctx) => {
				store.commit = commit;
				return commit([...writes, refused], fence, ctx);
			};
			const touched = rows.touch({ id: 99, at: 10 }, context).then(
				() => undefined,
				(error: unknown) => error,
			);
			await flushed();
			load.resolve();
			await staged.promise;
			await flushed();
			refuse.resolve();
			expect(await touched).toBeInstanceOf(Error);
			await flushed();
			expect(ids(screen.list.value)).toEqual([99]);
		} finally {
			load.resolve();
			refuse.resolve();
			store.commit = commit;
			Read.prototype.fetch = fetch;
			await close();
		}
	});

	it('switch in one frame to a first page of the other rows (decision "A list is its query\'s rows through one end")', async () => {
		const { rows, screen, close } = await hosted(2, 5);
		await rows.write(
			[6, 7, 8].map((id) => ({ put: { id, group: "b", touched: id } })),
			context,
		);
		await screen.more(context);
		const watch = await screen.list.watch(context);
		const calls = changesOf(watch);
		await screen.show("b", context);
		await flushed();
		await delivered();
		// Other arguments: a first page, whatever the list had loaded of the old ones.
		expect(calls).toHaveLength(1);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[8, 7], true]);
		watch.stop();
		await close();
	});
});

describe("reload", () => {
	it("of the list's plugin keeps the end: the rows it had, one value, no first-page collapse", async () => {
		const probe: Probe = { factories: 0 };
		const { rows, screen, host, plugins, close } = await hosted(3, 10, probe);
		await screen.more(context);
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2]);
		await host.reload([plugins.store, screenPlugin(3, probe)], context);
		await flushed();
		// The first activation, staging's recording run, and the successor.
		expect(probe.factories).toBe(3);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[10, 9, 8, 7, 6, 5, 4, 3, 2], true]);
		// A write into a reopened range is one update.
		await rows.touch({ id: 5, at: 500 }, context);
		expect(ids(screen.list.value)).toEqual([5, 10, 9, 8, 7, 6, 4, 3, 2]);
		await close();
	});

	it("of the store's plugin does not restart the list: the same rows send nothing, a new order starts again", async () => {
		const probe: Probe = { factories: 0 };
		const { screen, host, plugins, close } = await hosted(3, 10, probe);
		await screen.more(context);
		const watch = await screen.list.watch(context);
		const calls = changesOf(watch);
		await host.reload([storePlugin(), plugins.screen], context);
		await flushed();
		await delivered();
		expect(probe.factories).toBe(1);
		expect(calls).toHaveLength(0);
		expect(ids(screen.list.value)).toEqual([10, 9, 8, 7, 6, 5]);
		// The new builder orders the other way: the bookmarks are of another order, the list starts again.
		await host.reload([storePlugin("asc"), plugins.screen], context);
		await flushed();
		await delivered();
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[1, 2, 3], true]);
		watch.stop();
		await close();
	});

	it("a more called while the store's successor opens waits for it: nothing is read through the retired query, and nothing of it stays", async () => {
		// Code review round 2 (Astra B2, Sol B1), through the public reload: the successor waits in its native's open,
		// after the old attempt's reads retired. `more` used the old tiling: its closed query registered a read of the
		// old code's statement, which stayed in the store's index after the screen was released.
		const old: StoreProbe = { queries: [] };
		const { screen, host, store, plugins, close } = await hosted(2, 4, undefined, old);
		expect(ids(screen.list.value)).toEqual([4, 3]);
		const [opening, opened] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const next = storePlugin("desc", {
			declare: (self) => {
				self.open(
					async () => {
						opening.resolve();
						await opened.promise;
						return null;
					},
					() => {},
				);
			},
		});
		const reloaded = host.reload([next, plugins.screen], context);
		await opening.promise;
		const registered = (): number => store.reads.on("app.rows:rows")?.size ?? 0;
		expect(registered(), "the old provider's reads retired").toBe(0);
		let completed = false;
		const more = screen.more(context).then(() => {
			completed = true;
		});
		await delivered();
		expect({ completed, registered: registered() }).toEqual({ completed: false, registered: 0 });
		opened.resolve();
		await reloaded;
		await more;
		await flushed();
		// Loaded behind the successor's pages, with its statement.
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[4, 3, 2, 1], false]);
		expect(registered()).toBeGreaterThan(0);
		// Nothing keeps the old code's query while the screen still shows the list.
		await expectCollected(old.queries![0]!);
		screen.release();
		await flushed();
		expect(registered()).toBe(0);
		await close();
	});
});

describe("declaration and memory", () => {
	it("refuses a list without a name, a second list of a name, options without a page size, and several sources", async () => {
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		const thrown: string[] = [];
		const Bad = local("app.bad", { version: 1, params: {}, members: { n: int() } });
		const facet = defineFacet((h) => {
			serveStore(h);
			h.serve(Bad, (_, self) => {
				const source = [self.get(Store, {}).rows.ofGroup, { group: "a" }] as const;
				const attempt = (work: () => unknown): void => {
					try {
						work();
					} catch (error) {
						thrown.push((error as Error).message);
					}
				};
				// Plugin code is bundled without type checks.
				attempt(() => self.list("", [source], { first: 3 }));
				attempt(() => self.list("a", [source], {} as never));
				attempt(() => self.list("a", [source, source], { first: 3 }));
				self.list("a", [source], { first: 3 });
				attempt(() => self.list("a", [source], { first: 3 }));
				return { n: self.derive([], () => 1) };
			});
		});
		await host.load([{ name: "@test/bad", facet }], context);
		await host.get(Bad, {}, context);
		expect(thrown).toEqual([
			"app.bad: self.list: a list has a name",
			"app.bad: self.list: { first: n } is a positive integer; omit the options for a whole list",
			"app.bad: self.list: a reference's ordered member, or one source, [[namedQuery, args]]",
			'app.bad: list "a" is declared twice',
		]);
		await host.close(context);
		await store.close(context);
	});

	it("keeps nothing of a list once its object ended: its window leaves the store's index", async () => {
		const lists = instancesOf(List, "read");
		const { screen, store, close } = await hosted(3, 10);
		await screen.more(context);
		const list = lists.at(-1)!;
		expect(store.reads.on("app.rows:rows")?.size).toBeGreaterThan(0);
		screen.release();
		await flushed();
		await close();
		await expectCollected(list);
	});
});

describe("a failed run", () => {
	// Round 2 (Fable): a window's end was kept only in its last good run; after a failed one the next run was a first
	// page (or went through the end the window was opened from), and the rows `more` had loaded were gone.
	it("heals to the rows through the list's end, not to a first page", async () => {
		const { rows, screen, store, close } = await hosted(2, 6);
		await screen.more(context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[6, 5, 4, 3], true]);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const follow = read!.refresh.bind(read);
		read!.refresh = async () => {
			read!.refresh = follow;
			return { kind: "failed", error: new Error("run failure") };
		};
		await rows.touch({ id: 4, at: 10 }, context);
		expect(() => screen.list.value).toThrow("run failure");
		await rows.touch({ id: 5, at: 11 }, context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[5, 4, 6, 3], true]);
		await close();
	});

	// Round 2 (Opus M1): a list that showed everything after two `more` calls healed to a first page with `moreAfter`.
	it("heals a list that showed everything to every row: no loaded row leaves, moreAfter stays false", async () => {
		const { rows, screen, store, close } = await hosted(2, 6);
		await screen.more(context);
		await screen.more(context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[6, 5, 4, 3, 2, 1], false]);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const follow = read!.refresh.bind(read);
		read!.refresh = async () => {
			read!.refresh = follow;
			return { kind: "failed", error: new Error("once") };
		};
		await rows.touch({ id: 1, at: 100 }, context);
		expect(() => screen.list.value).toThrow("once");
		await rows.write([{ put: { id: 50, group: "a", touched: 50 } }], context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[1, 50, 6, 5, 4, 3, 2], false]);
		await close();
	});

	// Round 2 (Astra 4): a statement that fails once (a table missing for one run) healed to the first page.
	it("heals after a failed statement through the end the list had", async () => {
		const { rows, screen, store, close } = await hosted(2, 8);
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const paired = read!.plan.paired.bind(read!.plan);
		read!.plan.paired = () => {
			read!.plan.paired = paired;
			return { sql: "SELECT 1 FROM missing_once", params: [] };
		};
		await rows.touch({ id: 8, at: 9 }, context);
		expect(() => screen.list.value).toThrow(/missing_once/);
		await rows.touch({ id: 8, at: 10 }, context);
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		await close();
	});

	// Round 3 (Astra 4): in one commit group, a step that took a `more`, a step whose run failed, and a step after it:
	// the third started from the last adopted end and lost the page the first had taken.
	it("in a commit group keeps the page an earlier step took across a later step's failure", async () => {
		const { screen, store, host, close } = await hosted(2, 8);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const table = read!.plan.table;
		const transactions = new Set<unknown>();
		const frames: unknown[] = [];
		const paired = read!.plan.paired.bind(read!.plan);
		const commit = (id: number, at: number, failing: boolean): Promise<number> => {
			const refresh = new ReadRefresh(
				store.reads,
				[table],
				() => [{ table, kind: "update", key: { id }, assigned: ["touched"] }],
				context,
			);
			const write: StagedWrite = {
				order: "write",
				apply: async (step) => {
					transactions.add(step.executor);
					await step.executor.run(`UPDATE "${table}" SET touched = ? WHERE id = ?`, at, id);
					if (failing) {
						read!.plan.paired = () => {
							read!.plan.paired = paired;
							return { sql: "SELECT * FROM missing_once", params: [] };
						};
					}
					return [];
				},
			};
			const adopt = (): void => {
				// The store's commit adopts inside its host's batch, as a transaction's staged refresh is adopted.
				(host as unknown as AnyHost).batch.within(() => refresh.adopt(), context);
				try {
					frames.push(ids(screen.list.value));
				} catch {
					frames.push("failed");
				}
			};
			return store.commit([write, refresh.write], { admit: () => true, adopt }, context);
		};
		// A request no queued load takes (its load failed: D86), so the group's first step takes it (D77).
		const fetch = read!.fetch.bind(read);
		read!.fetch = async () => {
			read!.fetch = fetch;
			return { kind: "failed", error: new Error("a failed load") };
		};
		await expect(screen.more(context)).rejects.toThrow("a failed load");
		// Held in its step: the three commits behind it form one group.
		const blocker = holdNextCommit(store);
		const blocked = store.commit([], { admit: () => true, adopt: () => {} }, context);
		await blocker.entered;
		const steps = [commit(8, 9, false), commit(8, 10, true), commit(1, 6, false)];
		await flushed();
		blocker.release();
		await Promise.all([blocked, ...steps]);
		await flushed();
		expect(transactions.size).toBe(1);
		expect(frames).toEqual([[8, 7, 6, 5], "failed", [8, 7, 6, 1, 5]]);
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 1, 5]);
		await close();
	});

	it("in a restarted list heals through the end it has now, not the one it was opened from", async () => {
		const { rows, screen, store, host, plugins, close } = await hosted(2, 6);
		await host.reload([plugins.store, screenPlugin(2)], context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[6, 5], true]);
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([6, 5, 4, 3]);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const follow = read!.refresh.bind(read);
		read!.refresh = async () => {
			read!.refresh = follow;
			return { kind: "failed", error: new Error("run failure") };
		};
		await rows.touch({ id: 4, at: 10 }, context);
		await rows.touch({ id: 5, at: 11 }, context);
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[5, 4, 6, 3], true]);
		await close();
	});
});

describe("more beside a commit", () => {
	// Round 2 (Astra 1): the commit committed after its step and before its adoption; the load read meanwhile and was
	// overtaken by the adoption, which had not taken the request: `more` resolved without its page. A load now runs
	// between commits: it reads once the commit was adopted.
	it("a more asked while a commit is in its step reads after that commit's adoption and loads its page", async () => {
		const { rows, screen, store, close } = await hosted(2, 6);
		const held = holdNextCommit(store);
		const touched = rows.touch({ id: 6, at: 7 }, context);
		await held.entered;
		const read = store.read.bind(store);
		let early = false;
		let released = false;
		store.read = (run, ctx) => {
			early ||= !released;
			return read(run, ctx);
		};
		const more = screen.more(context);
		await flushed();
		released = true;
		held.release();
		await Promise.all([more, touched]);
		store.read = read;
		expect([early, ids(screen.list.value), screen.list.value.moreAfter]).toEqual([false, [6, 5, 4, 3], true]);
		await close();
	});

	// Round 2 (Fable): the commit's step had followed its writes before `more` was asked; its adoption overtook the
	// load (one read now carries both), the load's run was dropped, and nothing was loaded until a later commit.
	it("a more asked while a commit that already followed its writes is in its step loads its page", async () => {
		const { rows, screen, store, close } = await hosted(2, 6);
		const held = holdNextCommit(store);
		const touched = rows.touch({ id: 6, at: 10 }, context);
		await held.entered;
		const more = screen.more(context);
		await flushed();
		held.release();
		await Promise.all([touched, more]);
		await flushed();
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[6, 5, 4, 3], true]);
		await close();
	});
});

describe("more", () => {
	// Round 5 (Astra 2): a page the mapping failed on saved its end but not its request; a provider reload then opened
	// through that end and asked the same page again.
	it("whose rows the mapping failed on is asked once by a provider reload, not twice", async () => {
		const { screen, host, plugins, close } = await hosted(2, 10, undefined, { unmapped: 8 });
		expect(ids(screen.list.value)).toEqual([10, 9]);
		await expect(screen.more(context)).rejects.toThrow("a row the mapping cannot read");
		await host.reload([storePlugin(), plugins.screen], context);
		await flushed();
		expect(ids(screen.list.value)).toEqual([10, 9, 8, 7]);
		await close();
	});

	// Round 5 (Astra 3): a last page the mapping fails on has no end; a second `more` resolved as if nothing followed.
	it("on a last page the mapping fails on rejects again", async () => {
		const { screen, close } = await hosted(2, 4, undefined, { unmapped: 2 });
		await expect(screen.more(context)).rejects.toThrow("a row the mapping cannot read");
		expect(() => screen.list.value).toThrow("a row the mapping cannot read");
		await expect(screen.more(context)).rejects.toThrow("a row the mapping cannot read");
		await close();
	});

	// Round 5 (Astra 3): a `more` asked while a new target's first run waited resolved (or lost its request) when that
	// run failed; it is the new window's request now, and the run that heals the list takes it.
	it("asked of a new target whose first run fails rejects, and the healing run loads its page", async () => {
		const { screen, rows, close } = await hosted(2, 6);
		await rows.write(
			[5, 4, 3, 2, 1].map((n) => ({ put: { id: 10 + n, group: "b", touched: n } })),
			context,
		);
		const fetch = Read.prototype.fetch;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		Read.prototype.fetch = async function (this: Read) {
			Read.prototype.fetch = fetch;
			entered.resolve();
			await release.promise;
			return { kind: "failed", error: new Error("the new target's first run") };
		};
		try {
			await screen.show("b", context);
			await entered.promise;
			const outcome = screen.more(context).then(
				() => "shown",
				(error: unknown) => (error as Error).message,
			);
			await flushed();
			release.resolve();
			expect(await outcome).toBe("the new target's first run");
			await rows.touch({ id: 15, at: 6 }, context);
			expect(ids(screen.list.value)).toEqual([15, 14, 13, 12]);
		} finally {
			release.resolve();
			Read.prototype.fetch = fetch;
			await close();
		}
	});

	// Round 5: a `more` asked of a new target while its first run read: that run took no request (it read before),
	// so the window loads the page once it ran.
	it("asked of a new target while its first run reads loads its page once that run is adopted", async () => {
		const { screen, rows, close } = await hosted(2, 6);
		await rows.write(
			[5, 4, 3, 2, 1].map((n) => ({ put: { id: 10 + n, group: "b", touched: n } })),
			context,
		);
		const fetch = Read.prototype.fetch;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		Read.prototype.fetch = async function (this: Read, ...args) {
			Read.prototype.fetch = fetch;
			const run = await fetch.apply(this, args);
			entered.resolve();
			await release.promise;
			return run;
		};
		try {
			await screen.show("b", context);
			await entered.promise;
			const more = screen.more(context);
			await flushed();
			release.resolve();
			await more;
			expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[15, 14, 13, 12], true]);
		} finally {
			release.resolve();
			Read.prototype.fetch = fetch;
			await close();
		}
	});

	// Round 5 (Astra 3): the new target's first run read its rows; the mapping failed on one, and the `more` resolved.
	it("asked of a new target whose first rows the mapping fails on rejects", async () => {
		const { screen, rows, close } = await hosted(2, 6, undefined, { unmapped: 12 });
		await rows.write(
			[2, 1].map((n) => ({ put: { id: 10 + n, group: "b", touched: n } })),
			context,
		);
		const fetch = Read.prototype.fetch;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		Read.prototype.fetch = async function (this: Read, ...args) {
			Read.prototype.fetch = fetch;
			const run = await fetch.apply(this, args);
			entered.resolve();
			await release.promise;
			return run;
		};
		try {
			await screen.show("b", context);
			await entered.promise;
			const outcome = screen.more(context).then(
				() => "shown",
				(error: unknown) => (error as Error).message,
			);
			await flushed();
			release.resolve();
			expect(await outcome).toBe("a row the mapping cannot read");
		} finally {
			release.resolve();
			Read.prototype.fetch = fetch;
			await close();
		}
	});

	// Round 5 (Astra 3): a warm page whose load failed once; a second `more` loads both pages.
	it("after a rejected warm page loads both pages", async () => {
		const { screen, store, close } = await hosted(2, 8);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const fetch = read!.fetch.bind(read);
		let calls = 0;
		read!.fetch = async (...args) => {
			if (++calls === 1) return { kind: "failed", error: new Error("one bad run") };
			return fetch(...args);
		};
		await expect(screen.more(context)).rejects.toThrow("one bad run");
		await screen.more(context);
		expect([ids(screen.list.value), calls]).toEqual([[8, 7, 6, 5, 4, 3], 2]);
		await close();
	});

	// Round 5 (Astra 4): a `more` asked again while the list healed from a failed commit's run rejected with that old
	// failure (the list was failed when it was asked) and never asked for its page. Round 9 (D86): the load queued for the
	// rejected call takes nothing; the next commit's run heals the list and takes its request.
	it("asked again while a commit heals the list from a failed run waits for its page", async () => {
		const { rows, screen, store, close } = await hosted(2, 8);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const paired = read!.plan.paired.bind(read!.plan);
		read!.plan.paired = () => {
			read!.plan.paired = paired;
			return { sql: "SELECT * FROM missing_once", params: [] };
		};
		const failing = holdNextCommit(store);
		const touched = rows.touch({ id: 8, at: 10 }, context);
		await failing.entered;
		const first = screen.more(context).then(
			() => "shown",
			(error: unknown) => (error as Error).message,
		);
		await flushed();
		failing.release();
		await touched;
		expect(await first).toContain("missing_once");
		expect(() => screen.list.value).toThrow("missing_once");
		const healing = holdNextCommit(store);
		const healed = rows.touch({ id: 1, at: 1 }, context);
		await healing.entered;
		const again = screen.more(context).then(
			() => "shown",
			(error: unknown) => (error as Error).message,
		);
		await flushed();
		healing.release();
		await healed;
		expect(await again).toBe("shown");
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5, 4, 3]);
		await close();
	});

	it("waiting while the arguments switch to ones the provider refuses rejects, and so does a later one", async () => {
		const { screen, store, close } = await hosted(2, 6);
		const parts = store.export(context);
		try {
			await parts.next();
			const outcome = screen.more(context).then(
				() => "shown",
				(error: unknown) => (error as Error).message,
			);
			await flushed();
			await screen.show("refused", context);
			await flushed();
			expect(() => screen.list.value).toThrow(/args/);
			expect(await outcome).toMatch(/args/);
			await expect(screen.more(context)).rejects.toThrow(/args/);
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});
	// Round 4 (Astra 3): the request was served before the rows were decoded; a mapping that throws on a loaded row
	// failed the list and `more` resolved.
	it("rejects when a row it loaded cannot be mapped; the list heals through its end", async () => {
		const { rows, screen, close } = await hosted(2, 6, undefined, { unmapped: 4 });
		expect(ids(screen.list.value)).toEqual([6, 5]);
		const outcome = await screen.more(context).then(
			() => "shown",
			(error: unknown) => (error as Error).message,
		);
		expect(outcome).toBe("a row the mapping cannot read");
		expect(() => screen.list.value).toThrow("a row the mapping cannot read");
		await rows.drop(4, context);
		expect(ids(screen.list.value)).toEqual([6, 5, 3]);
		await close();
	});

	// Round 4 (Astra 3): a `more` waiting for a new target's first run resolved when that run failed.
	it("waiting for a new target's first run rejects when that run fails", async () => {
		const { rows, screen, close } = await hosted(2, 6);
		await rows.write(
			[4, 3, 2, 1].map((n) => ({ put: { id: 10 + n, group: "b", touched: n } })),
			context,
		);
		const fetch = Read.prototype.fetch;
		const release = Promise.withResolvers<void>();
		Read.prototype.fetch = async function (this: Read, ...args) {
			if (this.what.kind !== "window" || args[2]?.kind === "step") return fetch.apply(this, args);
			Read.prototype.fetch = fetch;
			await release.promise;
			return { kind: "failed", error: new Error("the new target's first run") };
		};
		try {
			await screen.show("b", context);
			const outcome = screen.more(context).then(
				() => "resolved",
				(error: unknown) => (error as Error).message,
			);
			await flushed();
			release.resolve();
			expect(await outcome).toBe("the new target's first run");
		} finally {
			release.resolve();
			Read.prototype.fetch = fetch;
			await close();
		}
	});

	// Round 3 (Astra 2): a load that read the rows behind the end before a delete of one of them showed it.
	it("shows no row deleted while its load read: the load runs between commits", async () => {
		const { rows, screen, store, close } = await hosted(2, 4);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const fetch = read!.fetch.bind(read);
		const read_ = Promise.withResolvers<void>();
		const deliver = Promise.withResolvers<void>();
		read!.fetch = async (...args) => {
			const run = await fetch(...args);
			if (args[2]?.kind === "step") return run;
			read!.fetch = fetch;
			read_.resolve();
			await deliver.promise;
			return run;
		};
		try {
			const more = screen.more(context);
			await read_.promise;
			const dropped = rows.drop(2, context);
			await flushed();
			deliver.resolve();
			await Promise.all([more, dropped]);
			await flushed();
			// Either order (more then delete, delete then more) leaves these rows, the whole order.
			expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[4, 3, 1], false]);
		} finally {
			deliver.resolve();
			await close();
		}
	});

	// Round 3 (Astra 7): a load's run that was dropped (its window replaced while it read) stayed reachable, with the
	// rows it extended.
	it("keeps nothing of a load's run that was dropped", async () => {
		const { screen, store, close } = await hosted(50, 2000);
		for (let page = 0; page < 19; page++) await screen.more(context);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const fetch = read!.fetch.bind(read);
		const loaded = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		let dropped: WeakRef<object> | undefined;
		read!.fetch = async (...args) => {
			read!.fetch = fetch;
			const run = await fetch(...args);
			dropped = new WeakRef(run);
			loaded.resolve();
			await go.promise;
			return run;
		};
		try {
			const more = screen.more(context).catch(() => {});
			await loaded.promise;
			// Other arguments: the window the load extends is replaced, its run is dropped.
			await screen.show("b", context);
			go.resolve();
			await more;
			await flushed();
			expect(screen.list.value.rows).toHaveLength(0);
			await expectCollected(dropped!);
		} finally {
			go.resolve();
			await close();
		}
	});

	// Round 3 (Astra 6): a commit's run that failed released the waiting `more` as if its rows were shown.
	it("rejects with a failed run's error; its request stays, and the run that heals the list takes it", async () => {
		const { rows, screen, store, close } = await hosted(2, 6);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const follow = read!.refresh.bind(read);
		read!.refresh = async () => {
			read!.refresh = follow;
			return { kind: "failed", error: new Error("a failed run") };
		};
		const held = holdNextCommit(store);
		const touched = rows.touch({ id: 6, at: 8 }, context);
		await held.entered;
		const more = screen.more(context).then(
			() => "shown",
			(error: unknown) => (error as Error).message,
		);
		await flushed();
		held.release();
		await touched;
		expect(await more).toBe("a failed run");
		await flushed();
		// D86: the load queued for the rejected call takes nothing; the list stays failed until a new trigger.
		expect(() => screen.list.value).toThrow("a failed run");
		await rows.touch({ id: 1, at: 1 }, context);
		await flushed();
		expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[6, 5, 4, 3], true]);
		await close();
	});

	// Round 2 (Astra 7): a warm `more` read every loaded row again, then the page: quadratic over a scroll.
	it("reads only the next page and its witness beside no commit", async () => {
		const { screen, store, close } = await hosted(50, 2000);
		for (let page = 0; page < 19; page++) await screen.more(context);
		expect(screen.list.value.rows).toHaveLength(1000);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const select = read!.plan.select.bind(read!.plan);
		const limits: number[] = [];
		read!.plan.select = (range) => {
			limits.push(range.limit);
			return select(range);
		};
		await screen.more(context);
		expect(screen.list.value.rows).toHaveLength(1050);
		expect(limits).toEqual([51]);
		await close();
	});

	// Round 2 (Astra 3): a switch's load still running when the next switch replaced it failed late; its error reached
	// the store's guard and stopped the store.
	it("of a window another switch replaced, failing late, is no failure of the store", async () => {
		const { rows, screen, store, close } = await hosted(2, 4);
		await rows.write([{ put: { id: 99, group: "c", touched: 10 } }], context);
		const fetch = Read.prototype.fetch;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		let gate = true;
		Read.prototype.fetch = async function (this: Read, ...args) {
			const run = await fetch.apply(this, args);
			if (this.what.kind !== "window" || !gate) return run;
			gate = false;
			entered.resolve();
			await release.promise;
			throw new Error("a late failure of the old statement");
		};
		try {
			await screen.show("b", context);
			await entered.promise;
			await screen.show("c", context);
			// The replaced window's load fails late (aborted: no failure of the store); the new one's first load shows c.
			release.resolve();
			await flushed();
			expect(() => store.assertUsable()).not.toThrow();
			expect(ids(screen.list.value)).toEqual([99]);
			await rows.touch({ id: 1, at: 12 }, context);
			expect(ids(screen.list.value)).toEqual([99]);
		} finally {
			release.resolve();
			Read.prototype.fetch = fetch;
			await close();
		}
	});
});

describe("restart", () => {
	// Round 5 (Astra 1): one declaration exposed by two members took the name of the last one checked; when the
	// provider stopped sharing it, the unchanged member's query lost its end, and the other member's took it.
	it("keeps an unchanged member's end when another member stops sharing its declaration", async () => {
		const { screen, host, plugins, close } = await hosted(2, 8, undefined, { aliased: true });
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		await host.reload([storePlugin(), plugins.screen], context);
		await flushed();
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		await close();
	});

	it("into the other member of a shared declaration that the provider splits, opens a first page", async () => {
		const { rows, screen, host, close } = await hosted(2, 2, undefined, { aliased: true });
		expect(screen.list.value.moreAfter).toBe(false);
		await rows.write(
			Array.from({ length: 100 }, (_, at) => ({ put: { id: 10 + at, group: "b", touched: 10 + at } })),
			context,
		);
		await host.reload([storePlugin(), screenPlugin(2, undefined, "other.ofGroup")], context);
		await flushed();
		expect([screen.list.value.rows.length, screen.list.value.moreAfter]).toEqual([2, true]);
		await close();
	});

	// Round 5 (Astra 1): member `rows` with query "of.Group" and member "rows.of" with query "Group" joined to one name.
	it("into a member and query whose names join to the same text opens a first page", async () => {
		const { rows, screen, host, plugins, close } = await hosted(2, 2, undefined, undefined, "rows/of.Group");
		expect(screen.list.value.moreAfter).toBe(false);
		await rows.write(
			Array.from({ length: 100 }, (_, at) => ({ put: { id: 10 + at, group: "b", touched: 10 + at } })),
			context,
		);
		await host.reload([plugins.store, screenPlugin(2, undefined, "rows.of/Group")], context);
		await flushed();
		expect([screen.list.value.rows.length, screen.list.value.moreAfter]).toEqual([2, true]);
		await close();
	});
	// Round 4 (Astra 1): a named query's identity was the number of its `self.queries` call; a provider that declared
	// its members in another order gave the same query another identity (and another query its identity).
	it("of a provider that declares its queries members in another order keeps the end of the same query", async () => {
		const { screen, host, plugins, close } = await hosted(2, 8);
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		await host.reload([storePlugin(undefined, { swapped: true }), plugins.screen], context);
		await flushed();
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		await close();
	});

	it("into another member's query, the provider declaring its members in another order, opens a first page", async () => {
		const { rows, screen, host, close } = await hosted(2, 2);
		expect(screen.list.value.moreAfter).toBe(false);
		await rows.write(
			Array.from({ length: 100 }, (_, at) => ({ put: { id: 10 + at, group: "b", touched: 10 + at } })),
			context,
		);
		await host.reload(
			[storePlugin(undefined, { swapped: true }), screenPlugin(2, undefined, "other.ofGroup")],
			context,
		);
		await flushed();
		expect([screen.list.value.rows.length, screen.list.value.moreAfter]).toEqual([2, true]);
		await close();
	});

	// Round 3 (Astra 5): two members' queries of one name, table and order shared an identity (owner and name).
	it("into another member's query of the same name opens a first page", async () => {
		const { rows, screen, host, plugins, close } = await hosted(2, 2);
		expect(screen.list.value.moreAfter).toBe(false);
		await rows.write(
			Array.from({ length: 100 }, (_, at) => ({ put: { id: 10 + at, group: "b", touched: 10 + at } })),
			context,
		);
		await host.reload([plugins.store, screenPlugin(2, undefined, "other.ofGroup")], context);
		await flushed();
		expect([screen.list.value.rows.length, screen.list.value.moreAfter]).toEqual([2, true]);
		await close();
	});

	// Round 3 (Astra, restore.ts): the first run of a window opened from a kept end fails; the next one restores it.
	it("whose first run through the kept end fails restores the end with the next run", async () => {
		const { rows, screen, host, plugins, close } = await hosted(2, 8);
		await screen.more(context);
		expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		const fetch = Read.prototype.fetch;
		const failed = Promise.withResolvers<void>();
		Read.prototype.fetch = async function (this: Read, ...args) {
			if (this.what.kind !== "window" || this.what.from.kind !== "end") return fetch.apply(this, args);
			Read.prototype.fetch = fetch;
			failed.resolve();
			return { kind: "failed", error: new Error("the restoring statement") };
		};
		try {
			const reloaded = host.reload([plugins.store, screenPlugin(2)], context);
			await failed.promise;
			await flushed();
			await rows.touch({ id: 8, at: 9 }, context);
			await reloaded;
			await flushed();
			expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		} finally {
			Read.prototype.fetch = fetch;
			await close();
		}
	});

	// Round 3 (Astra 1): a provider's retirement closed the window's query without aborting its load, whose late
	// failure stopped the store.
	it("of the provider aborts the window's load running then: its late failure is no failure of the store", async () => {
		const { screen, host, plugins, store, close } = await hosted(2, 6);
		const fetch = Read.prototype.fetch;
		const began = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const retire = store.reads.retire.bind(store.reads);
		let gated = false;
		let signal: AbortSignal | undefined;
		let atRetire: boolean | undefined;
		Read.prototype.fetch = async function (this: Read, ...args) {
			const run = await fetch.apply(this, args);
			if (gated || this.what.kind !== "window") return run;
			gated = true;
			signal = args[1].abortSignal;
			began.resolve();
			await release.promise;
			throw new Error("a late failure of the retired provider's statement");
		};
		store.reads.retire = (owner) => {
			retire(owner);
			if (atRetire !== undefined) return;
			atRetire = signal?.aborted;
			release.resolve();
		};
		try {
			await screen.show("b", context);
			await began.promise;
			await host.reload([storePlugin(), plugins.screen], context).catch((error: unknown) => error);
			await flushed();
			expect(atRetire).toBe(true);
			expect(() => store.assertUsable()).not.toThrow();
		} finally {
			release.resolve();
			Read.prototype.fetch = fetch;
			store.reads.retire = retire;
			await close();
		}
	});
	// Round 2 (Astra 5): a successor reading another named query of the same table, order and arguments got the
	// depth of the old one (every row) instead of a first page.
	it("into another named query opens a first page", async () => {
		const { rows, screen, host, plugins, close } = await hosted(2, 2);
		expect(screen.list.value.moreAfter).toBe(false);
		await rows.write(
			Array.from({ length: 100 }, (_, at) => ({ put: { id: 10 + at, group: "b", touched: 10 + at } })),
			context,
		);
		await host.reload([plugins.store, screenPlugin(2, undefined, "ofOther")], context);
		await flushed();
		expect([screen.list.value.rows.length, screen.list.value.moreAfter]).toEqual([2, true]);
		await close();
	});
});

describe("a rolled-back commit", () => {
	// Round 2 (Astra 8): a refused step's run (every row it read) and the keys the index filed by it stayed until the
	// next write to the window.
	it("keeps nothing of the run its step made", async () => {
		const { rows, screen, store, close } = await hosted(2, 2);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const commit = store.commit.bind(store);
		const refused: StagedWrite = {
			order: "write",
			apply: async () => {
				throw new Error("CHECK constraint failed: refused after the reads' refresh");
			},
		};
		store.commit = (writes, fence, ctx) => commit([...writes, refused], fence, ctx);
		const many = Array.from({ length: 1000 }, (_, at) => ({ put: { id: at + 3, group: "a", touched: at + 3 } }));
		await expect(rows.write(many, context)).rejects.toThrow();
		store.commit = commit;
		expect(ids(screen.list.value)).toEqual([2, 1]);
		expect(read!.kept()?.map((keys) => [...keys.keys()].length)).toEqual([2]);
		await close();
	});
});

describe("an exists query", () => {
	// Round 2 (Opus S2): a window over a query gated by `exists` follows every gate write (the "always ask" branch of
	// `followWindow`): a gate added or removed, both with a row in one transaction, an ungated row touched.
	const GateSet = defineColumns("gate.columns", { columns: { id: int() }, key: ["id"] });
	const Gate = defineTable("gate", { version: 1, columns: { ...GateSet.columns }, key: ["id"], exposes: GateSet });
	const Data = defineTable("data", { version: 1, columns: { id: int(), touched: int() }, key: ["id"] });
	const Entry = obj({ id: int() });
	const Gated = local("app.gated", {
		version: 1,
		params: {},
		members: {
			rows: queries(Entry, { all: obj({}) }),
			write: method(obj({ put: opt(arr(obj({ id: int(), touched: int() }))), gate: opt(arr(int())) })),
			ungate: method(arr(int())),
		},
	});
	// With params: an object without any is activated when its plugin loads, before the rows are written.
	const Shown = local("app.shown", {
		version: 1,
		params: { view: str() },
		members: { list: listOf(Entry), more: method() },
	});
	const facet = defineFacet((h) => {
		h.serve(Gated, (_, self) => {
			const data = self.table(Data);
			const gates = self.table(Gate);
			return {
				rows: self.queries(
					data,
					{ map: (row) => ({ id: row.id }) },
					{
						all: (_args: Record<string, never>) =>
							query(Data)
								.where((r) => exists(GateSet, { id: r.id }))
								.orderBy((r) => r.touched, "desc"),
					},
				),
				write: async ({ put = [], gate = [] }, ctx) => {
					await self.tx(async (tx) => {
						for (const row of put) tx.put(data, row);
						for (const id of gate) tx.put(gates, { id });
					}, ctx);
					return null;
				},
				ungate: async (ids, ctx) => {
					await self.tx(async (tx) => {
						for (const id of ids) tx.delete(gates, { id });
					}, ctx);
					return null;
				},
			};
		});
		h.serve(Shown, (_, self) => {
			const list = self.list("rows", [[self.get(Gated, {}).rows.all, {}]], { first: 2 });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		});
	});

	it("follows gates added, removed and written with their rows, and ignores ungated rows", async () => {
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		await host.load([{ name: "@test/gated", facet }], context);
		const gated = await host.get(Gated, {}, context);
		const touched = new Map([1, 2, 3, 4, 5, 6].map((id) => [id, id]));
		const gates = new Set([1, 2, 3, 4, 5]);
		await gated.write({ put: [...touched].map(([id, at]) => ({ id, touched: at })), gate: [...gates] }, context);
		const screen = await following(await host.get(Shown, { view: "v" }, context), "list");
		const shown = (): [number[], boolean] => [
			screen.list.value.rows.map((row) => row.id),
			screen.list.value.moreAfter,
		];
		expect(shown()).toEqual([[5, 4], true]);
		await gated.write({ gate: [6] }, context);
		expect(shown()).toEqual([[6, 5, 4], true]);
		await gated.ungate([5], context);
		expect(shown()).toEqual([[6, 4], true]);
		await gated.write({ put: [{ id: 7, touched: 7 }], gate: [7] }, context);
		expect(shown()).toEqual([[7, 6, 4], true]);
		// An ungated row in front, a gated one behind the end: neither is shown.
		await gated.write(
			{
				put: [
					{ id: 8, touched: 100 },
					{ id: 1, touched: 0 },
				],
			},
			context,
		);
		expect(shown()).toEqual([[7, 6, 4], true]);
		await screen.more(context);
		await screen.more(context);
		expect(shown()).toEqual([[7, 6, 4, 3, 2, 1], false]);
		await gated.ungate([2], context);
		await gated.write({ gate: [8] }, context);
		expect(shown()).toEqual([[8, 7, 6, 4, 3, 1], false]);
		await host.close(context);
		await store.close(context);
	});
});

describe("the commit queue", () => {
	// Round 4 (Fable): a window's first load waited in the commit queue; an export holding the queue (a session's
	// snapshot upload) kept every object with a list from going live until it ended (`readyTimeout`).
	it("a list opens while an export holds the commit queue; its more waits for the export", async () => {
		const { store, host, screen, close } = await hosted(2, 6);
		const parts = store.export(context);
		expect((await parts.next()).value?.kind).toBe("manifest");
		const other = await following(await host.get(Screen, { view: "w" }, context, { readyTimeout: 1_000 }), "list");
		expect([ids(other.list.value), other.list.value.moreAfter]).toEqual([[6, 5], true]);
		let loaded = false;
		const more = screen.more(context).then(() => {
			loaded = true;
		});
		await flushed();
		expect([loaded, ids(screen.list.value)]).toEqual([false, [6, 5]]);
		await parts.return?.(undefined);
		await more;
		expect(ids(screen.list.value)).toEqual([6, 5, 4, 3]);
		await close();
	});

	// Round 4 (Astra 2): a commit queued after a `more`'s load joined a group queued before it and ran first: a delete
	// asked after the `more` was applied before its page was read, and the page ended elsewhere.
	it("a commit queued after a more's load runs after it: a later delete is applied to the loaded page", async () => {
		const { screen, rows, store, close } = await hosted(2, 6);
		const parts = store.export(context);
		await parts.next();
		const inLine = store.inLine.bind(store);
		const queued = Promise.withResolvers<void>();
		store.inLine = (work) => {
			store.inLine = inLine;
			const turn = inLine(work);
			queued.resolve();
			return turn;
		};
		try {
			const earlier = store.commit(
				[{ order: "write", apply: async () => [] }],
				{ admit: () => true, adopt: () => {} },
				context,
			);
			const more = screen.more(context);
			await queued.promise;
			const dropped = rows.drop(4, context);
			await flushed();
			await parts.return?.(undefined);
			await Promise.all([earlier, more, dropped]);
			// `more` read 4 and 3, then 4 left.
			expect(ids(screen.list.value)).toEqual([6, 5, 3]);
		} finally {
			store.inLine = inLine;
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 4 (Astra 4): the windows of switches made while an export held the queue stayed reachable through their
	// queued loads until the export ended.
	it("keeps no window another switch replaced while an export holds the queue", async () => {
		const { screen, store, close } = await hosted(2, 6);
		const windows = instancesOf(ListWindow, "open");
		const parts = store.export(context);
		try {
			await parts.next();
			for (let n = 0; n < 16; n++) await screen.show(`g${n}`, context);
			await flushed();
			expect(windows).toHaveLength(16);
			screen.release();
			await flushed();
			await expectCollected(...windows.slice(0, -1));
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});
	// Round 5 (Astra 5): a window whose `more` waited in the queue behind an export stayed reachable through that queued
	// turn after a switch replaced it, until the export ended.
	it("keeps no window replaced while its more waited behind an export", async () => {
		const { screen, rows, store, close } = await hosted(2, 6);
		await rows.write(
			[4, 3, 2, 1].map((n) => ({ put: { id: 10 + n, group: "b", touched: n } })),
			context,
		);
		const windows = instancesOf(ListWindow, "more");
		const parts = store.export(context);
		const inLine = store.inLine.bind(store);
		let queued = Promise.withResolvers<void>();
		store.inLine = (work) => {
			const turn = inLine(work);
			queued.resolve();
			return turn;
		};
		try {
			await parts.next();
			for (let n = 0; n < 16; n++) {
				queued = Promise.withResolvers<void>();
				const more = screen.more(context);
				await queued.promise;
				await screen.show(n % 2 === 0 ? "b" : "a", context);
				await more;
				await flushed();
			}
			expect(windows).toHaveLength(16);
			screen.release();
			await flushed();
			await expectCollected(...windows);
		} finally {
			store.inLine = inLine;
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 5 (Astra, should): a new window's first load reads once, outside the queue; the commit queued before it
	// that touches its rows follows it by key, no second full read.
	it("a switch's first load reads once while an export holds the queue; the commit behind it follows by key", async () => {
		const { rows, screen, store, close } = await hosted(2, 6);
		await rows.write([{ put: { id: 10, group: "b", touched: 10 } }], context);
		const parts = store.export(context);
		const fetch = Read.prototype.fetch;
		const fetched: string[] = [];
		try {
			await parts.next();
			const commit = store.commit.bind(store);
			const queued = Promise.withResolvers<void>();
			store.commit = (...args) => {
				store.commit = commit;
				const done = commit(...args);
				queued.resolve();
				return done;
			};
			const touched = rows.touch({ id: 10, at: 11 }, context);
			await queued.promise;
			Read.prototype.fetch = async function (this: Read, ...args) {
				if (this.what.kind === "window") fetched.push(args[2]?.kind === "step" ? "step" : "load");
				return fetch.apply(this, args);
			};
			await screen.show("b", context);
			await flushed();
			await parts.return?.(undefined);
			await touched;
			await store.settled();
			expect([ids(screen.list.value), screen.list.value.rows[0]?.touched, fetched]).toEqual([[10], 11, ["load"]]);
		} finally {
			Read.prototype.fetch = fetch;
			await parts.return?.(undefined);
			await close();
		}
	});
});

describe("requests across windows", () => {
	/** Rows 15 to 11 of group "b", touched at their id. */
	const bRows = (rows: Awaited<ReturnType<typeof hosted>>["rows"]) =>
		rows.write(
			[15, 14, 13, 12, 11].map((id) => ({ put: { id, group: "b", touched: id } })),
			context,
		);

	/** Holds the next run of any read once it read its rows, until `release`. */
	const holdNextRun = () => {
		const fetch = Read.prototype.fetch;
		const entered = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		Read.prototype.fetch = async function (this: Read, ...args) {
			Read.prototype.fetch = fetch;
			const run = await fetch.apply(this, args);
			entered.resolve();
			await go.promise;
			return run;
		};
		return {
			entered: entered.promise,
			release: () => {
				go.resolve();
				Read.prototype.fetch = fetch;
			},
		};
	};

	// Round 6 (Astra 1): requests were counted for the whole list and restored by the kept end: one asked of a pending
	// B extended A when the arguments went back to A.
	it("asked of a pending window is dropped when the list reads another read: A, then B, then A", async () => {
		const { screen, rows, close } = await hosted(2, 6);
		await bRows(rows);
		const held = holdNextRun();
		try {
			await screen.show("b", context);
			await held.entered;
			const more = screen.more(context);
			await flushed();
			await screen.show("a", context);
			await more;
			held.release();
			await flushed();
			expect(ids(screen.list.value)).toEqual([6, 5]);
		} finally {
			held.release();
			await close();
		}
	});

	// Round 6 (Astra 1): a provider restart with the same query before B's first frame dropped B's request (the kept end
	// was A's).
	it("asked of a pending window stays its read's across a provider restart before that window ran", async () => {
		const { screen, host, plugins, rows, close } = await hosted(2, 6);
		await bRows(rows);
		const held = holdNextRun();
		try {
			await screen.show("b", context);
			await held.entered;
			const more = screen.more(context);
			await flushed();
			await host.reload([storePlugin(), plugins.screen], context);
			await more;
			held.release();
			await flushed();
			expect(ids(screen.list.value)).toEqual([15, 14, 13, 12]);
		} finally {
			held.release();
			await close();
		}
	});

	// Round 6 (Astra 1): B's first rows could not be mapped (the call rejected); a provider reload that fixes the mapping
	// healed B to its first page only.
	it("rejected on a pending window's rows stays its read's through the provider reload that heals it", async () => {
		const { screen, host, plugins, rows, close } = await hosted(2, 6, undefined, { unmapped: 15 });
		await bRows(rows);
		const held = holdNextRun();
		try {
			await screen.show("b", context);
			await held.entered;
			const outcome = screen.more(context).then(
				() => "shown",
				(error: unknown) => (error as Error).message,
			);
			await flushed();
			held.release();
			expect(await outcome).toBe("a row the mapping cannot read");
			await host.reload([storePlugin(), plugins.screen], context);
			await flushed();
			expect(ids(screen.list.value)).toEqual([15, 14, 13, 12]);
		} finally {
			held.release();
			await close();
		}
	});

	// Round 6 (Astra 3, Fable S1): refused arguments rejected the waiting call and dropped its request; the same read
	// back again showed no more rows. The request stays for a window of the same read.
	it("rejected by refused arguments stays for the same read when the arguments come back", async () => {
		const { screen, store, close } = await hosted(2, 6);
		const parts = store.export(context);
		try {
			await parts.next();
			const outcome = screen.more(context).then(
				() => "shown",
				(error: unknown) => (error as Error).message,
			);
			await flushed();
			await screen.show("refused", context);
			expect(await outcome).toMatch(/args/);
			await screen.show("a", context);
			await parts.return?.(undefined);
			await flushed();
			expect(ids(screen.list.value)).toEqual([6, 5, 4, 3]);
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 7 (Astra M3): `more` calls ran one after another, each choosing its window when its turn came: two calls
	// asked of A while an export held the queue were A's and B's once the arguments switched to B, and B loaded a page
	// nobody asked of it.
	it("asked twice of A while a load waits are A's: a switch to B drops both", async () => {
		const { screen, rows, store, close } = await hosted(2, 6);
		await bRows(rows);
		const parts = store.export(context);
		try {
			await parts.next();
			const asked = [screen.more(context), screen.more(context)];
			await flushed();
			await screen.show("b", context);
			await flushed();
			await parts.return?.(undefined);
			await Promise.all(asked);
			await flushed();
			expect(ids(screen.list.value)).toEqual([15, 14]);
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});

	it("asked twice of A while a load waits stay A's through refused arguments: both pages load when A comes back", async () => {
		const { screen, store, close } = await hosted(2, 6);
		const parts = store.export(context);
		try {
			await parts.next();
			const outcomes = [screen.more(context), screen.more(context)].map((call) =>
				call.then(
					() => "shown",
					(error: unknown) => (error as Error).message,
				),
			);
			await flushed();
			await screen.show("refused", context);
			expect((await Promise.all(outcomes)).every((outcome) => /args/.test(outcome))).toBe(true);
			await screen.show("a", context);
			await parts.return?.(undefined);
			await flushed();
			expect(ids(screen.list.value)).toEqual([6, 5, 4, 3, 2, 1]);
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 6 (Astra 2): a `more` asked while the provider restarted was counted as the retired window's; the successor's
	// other order dropped it.
	it("asked while the provider restarts is the successor's, whatever it reads", async () => {
		const { screen, host, plugins, close } = await hosted(2, 6);
		const opening = Promise.withResolvers<void>();
		const open = Promise.withResolvers<void>();
		try {
			const successor = storePlugin("asc", {
				declare: (self) =>
					self.open(
						async () => {
							opening.resolve();
							await open.promise;
							return null;
						},
						() => {},
					),
			});
			const reloaded = host.reload([successor, plugins.screen], context);
			await opening.promise;
			const more = screen.more(context);
			await flushed();
			open.resolve();
			await reloaded;
			await more;
			await flushed();
			expect(ids(screen.list.value)).toEqual([1, 2, 3, 4]);
		} finally {
			open.resolve();
			await close();
		}
	});

	// Round 6 (Astra 4): a `more` asked while a new window's first run read the whole target waited for a load behind
	// an export, though its list already showed everything.
	it("asked while a window's first run reads every row resolves when it shows them, export or not", async () => {
		const { screen, rows, store, close } = await hosted(2, 6);
		await rows.write([{ put: { id: 11, group: "b", touched: 11 } }], context);
		const parts = store.export(context);
		const held = holdNextRun();
		try {
			await parts.next();
			await screen.show("b", context);
			await held.entered;
			let done = false;
			const more = screen.more(context).then(() => {
				done = true;
			});
			await flushed();
			held.release();
			await flushed();
			const shown = [ids(screen.list.value), screen.list.value.moreAfter, done];
			await parts.return?.(undefined);
			await more;
			expect(shown).toEqual([[11], false, true]);
		} finally {
			held.release();
			await parts.return?.(undefined);
			await close();
		}
	});
});

describe("page requests in the commit queue", () => {
	/** Counts the loads (a window's runs in the commit queue) that read, until `stop`. */
	const countLoads = () => {
		const fetch = Read.prototype.fetch;
		const counted = { loads: 0, stop: () => {} };
		Read.prototype.fetch = function (this: Read, ...args) {
			if (args[2]?.kind === "load") counted.loads++;
			return fetch.apply(this, args);
		};
		counted.stop = () => {
			Read.prototype.fetch = fetch;
		};
		return counted;
	};

	// Round 8 (Astra M1): the load queued for the first `more` took the second one too, though a delete was queued
	// between them; it read the second page before the delete (the list kept 3 and lost 2).
	it("a more asked after a delete was queued behind a waiting load takes its page after the delete", async () => {
		const { screen, rows, store, close } = await hosted(2, 8);
		const parts = store.export(context);
		try {
			await parts.next();
			const first = screen.more(context);
			await flushed();
			const queued = nextCommitQueued(store);
			const deletion = rows.drop(4, context);
			await queued;
			const second = screen.more(context);
			await flushed();
			await parts.return?.(undefined);
			await Promise.all([first, deletion, second]);
			// The first page read [6, 5] before the delete; the second, after it, [3, 2].
			expect(ids(screen.list.value)).toEqual([8, 7, 6, 5, 3, 2]);
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 8 (Astra M1): a `more` asked while the first load read queued nothing; the delete queued after it came
	// first, and the commit's run read the second page after the delete (an extra row 2).
	it("a more asked while a load reads takes its page before a delete queued after it", async () => {
		const { screen, rows, store, close } = await hosted(2, 8);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const fetch = read!.fetch.bind(read);
		const reading = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		read!.fetch = async (...args) => {
			read!.fetch = fetch;
			const run = await fetch(...args);
			reading.resolve();
			await release.promise;
			return run;
		};
		try {
			const first = screen.more(context);
			await reading.promise;
			const second = screen.more(context);
			await flushed();
			const queued = nextCommitQueued(store);
			const deletion = rows.drop(4, context);
			await queued;
			release.resolve();
			await Promise.all([first, second, deletion]);
			// The second page [4, 3] was read before the delete, which then took 4 out.
			expect(ids(screen.list.value)).toEqual([8, 7, 6, 5, 3]);
		} finally {
			release.resolve();
			await close();
		}
	});

	it("two calls with nothing queued between them share one load", async () => {
		const { screen, store, close } = await hosted(2, 8);
		const parts = store.export(context);
		const counted = countLoads();
		try {
			await parts.next();
			const first = screen.more(context);
			await flushed();
			const second = screen.more(context);
			await flushed();
			await parts.return?.(undefined);
			await Promise.all([first, second]);
			expect([ids(screen.list.value), counted.loads]).toEqual([[8, 7, 6, 5, 4, 3], 1]);
		} finally {
			counted.stop();
			await parts.return?.(undefined);
			await close();
		}
	});

	// D77: anything queued after a waiting load closes it to later requests: the request after it gets a load of its
	// own behind that entry. After a commit, the commit's run takes it (the first test here); after an export or an
	// outbox switch its own load does. (Series and replays close it too: store.test.ts.)
	const between: [string, (store: ChordStore) => Promise<unknown>][] = [
		["an outbox switch", async (store) => store.setOutbox(true, context)],
		[
			"another export",
			async (store) => {
				const parts = store.export(context);
				return parts.next().then(() => parts.return?.(undefined));
			},
		],
	];
	for (const [what, enqueue] of between) {
		it(`a more asked after ${what} was queued behind a waiting load gets a load of its own`, async () => {
			const { screen, store, close } = await hosted(2, 8);
			const parts = store.export(context);
			const counted = countLoads();
			try {
				await parts.next();
				const first = screen.more(context);
				await flushed();
				const queued = enqueue(store);
				await flushed();
				const second = screen.more(context);
				await flushed();
				await parts.return?.(undefined);
				await Promise.all([first, queued, second]);
				expect([ids(screen.list.value), counted.loads]).toEqual([[8, 7, 6, 5, 4, 3], 2]);
			} finally {
				counted.stop();
				await parts.return?.(undefined);
				await close();
			}
		});
	}

	// Round 8 (Astra M2): a `more` asked from the failure call while the failed load had not returned joined it and
	// queued nothing: it never settled.
	it("a more asked from the watch's failure call gets a load of its own, which loads the failed page too", async () => {
		const { screen, store, close } = await hosted(2, 8);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const fetch = read!.fetch.bind(read);
		let runs = 0;
		read!.fetch = async (...args) =>
			++runs === 1 ? { kind: "failed", error: new Error("one bad run") } : fetch(...args);
		const watch = await screen.list.watch(context);
		const retried = Promise.withResolvers<void>();
		watch.start(async (call) => {
			if (call.kind !== "failed") return;
			await screen.more(context);
			retried.resolve();
		});
		try {
			await expect(screen.more(context)).rejects.toThrow("one bad run");
			await retried.promise;
			expect([ids(screen.list.value), runs]).toEqual([[8, 7, 6, 5, 4, 3], 2]);
		} finally {
			watch.stop();
			await close();
		}
	});

	// Round 9 (Astra M1): the call asked after an export queued behind a commit resolved while that export still held the
	// queue: the commit's run took its request.
	it("a more asked after an export queued behind a commit waits for that export", async () => {
		const { screen, rows, store, close } = await hosted(2, 8);
		const first = store.export(context);
		const second = store.export(context);
		try {
			await first.next();
			const queued = nextCommitQueued(store);
			const edited = rows.touch({ id: 8, at: 9 }, context);
			await queued;
			const holding = second.next();
			await flushed();
			let done = false;
			const more = screen.more(context).then(() => {
				done = true;
			});
			await flushed();
			await first.return?.(undefined);
			await edited;
			await holding;
			await flushed();
			expect([done, ids(screen.list.value)]).toEqual([false, [8, 7]]);
			await second.return?.(undefined);
			await more;
			expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		} finally {
			await first.return?.(undefined);
			await second.return?.(undefined);
			await close();
		}
	});

	// Round 9 (Astra M2, D86): a load queued before a failure ran after it rejected its call and healed the list with no
	// new request and no commit.
	it("a load queued for a call a failed load rejected takes nothing", async () => {
		const { screen, store, close } = await hosted(2, 8);
		const parts = store.export(context);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const fetch = read!.fetch.bind(read);
		let runs = 0;
		read!.fetch = async (...args) =>
			++runs === 1 ? { kind: "failed", error: new Error("one bad page") } : fetch(...args);
		try {
			await parts.next();
			const rejected = (call: Promise<null>) =>
				call.then(
					() => false,
					() => true,
				);
			const first = rejected(screen.more(context));
			await flushed();
			const switched = store.setOutbox(true, context);
			const second = rejected(screen.more(context));
			await flushed();
			await parts.return?.(undefined);
			expect(await Promise.all([first, second])).toEqual([true, true]);
			await switched;
			// Every load queued before has had its turn.
			await store.inLine(async () => {}).done;
			expect(runs).toBe(1);
			expect(() => screen.list.value).toThrow("one bad page");
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});

	it("a load queued for a call rejected by rows the mapping cannot read takes nothing", async () => {
		const probe: StoreProbe = { unmapped: 6 };
		const { screen, store, close } = await hosted(2, 8, undefined, probe);
		const parts = store.export(context);
		const watch = await screen.list.watch(context);
		// The failure's watcher makes the rows readable again, and asks for nothing.
		watch.start(async (call) => {
			if (call.kind === "failed") probe.unmapped = undefined;
		});
		try {
			await parts.next();
			const rejected = (call: Promise<null>) =>
				call.then(
					() => false,
					() => true,
				);
			const first = rejected(screen.more(context));
			await flushed();
			const switched = store.setOutbox(true, context);
			const second = rejected(screen.more(context));
			await flushed();
			await parts.return?.(undefined);
			expect(await Promise.all([first, second])).toEqual([true, true]);
			await switched;
			await store.inLine(async () => {}).done;
			expect(() => screen.list.value).toThrow("a row the mapping cannot read");
		} finally {
			watch.stop();
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 9 (Astra, should): a window's adoption looked for a queued load covering its requests by walking every queued
	// load: quadratic with two screens' interleaved loads. The newest queued load says it.
	for (const n of [8, 16]) {
		it(`finds whether a queued load covers its requests without walking two screens' ${n} queued loads`, async () => {
			const { screen, store, host, close } = await hosted(1, 2 * n);
			const other = await following(await host.get(Screen, { view: "second" }, context), "list");
			const parts = store.export(context);
			const calls: Promise<unknown>[] = [];
			const iterate = Set.prototype[Symbol.iterator];
			try {
				await parts.next();
				for (let i = 0; i < n; i++) {
					calls.push(screen.more(context));
					await flushed();
					calls.push(other.more(context));
					await flushed();
				}
				// Counts the queued loads visited through a set's iteration.
				let visits = 0;
				Set.prototype[Symbol.iterator] = function* (this: Set<unknown>) {
					for (const value of iterate.call(this)) {
						if (typeof value === "object" && value !== null && "upTo" in value && "from" in value) visits++;
						yield value;
					}
				} as typeof iterate;
				await parts.return?.(undefined);
				await Promise.all(calls);
				Set.prototype[Symbol.iterator] = iterate;
				expect([ids(screen.list.value).length, ids(other.list.value).length]).toEqual([n + 1, n + 1]);
				expect(visits).toBeLessThanOrEqual(2 * n);
			} finally {
				Set.prototype[Symbol.iterator] = iterate;
				await parts.return?.(undefined);
				await close();
			}
		});
	}

	// Round 10: a window's first load took a request whose own load waits behind a commit; that commit's whole run starts
	// from the first run and must take no fewer requests than it took (it read every row behind the end).
	it("a commit's whole run after a first load took a queued load's request reads no further than that request", async () => {
		const { screen, rows, store, close } = await hosted(2, 6);
		await rows.write(
			[15, 14, 13, 12, 11].map((id) => ({ put: { id, group: "b", touched: id } })),
			context,
		);
		const parts = store.export(context);
		const fetch = Read.prototype.fetch;
		const opening = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		Read.prototype.fetch = async function (this: Read, ...args) {
			if (this.what.kind === "window" && args[2].kind === "between") {
				Read.prototype.fetch = fetch;
				opening.resolve();
				await go.promise;
			}
			return fetch.apply(this, args);
		};
		try {
			await parts.next();
			// A bulk write: the window runs whole at its step.
			const queued = nextCommitQueued(store);
			const cleared = rows.clear("c", context);
			await queued;
			await screen.show("b", context);
			await opening.promise;
			// Asked before the first load read: it takes it; its own load is queued behind the bulk write.
			const more = screen.more(context);
			await flushed();
			go.resolve();
			await flushed();
			expect(ids(screen.list.value)).toEqual([15, 14, 13, 12]);
			await parts.return?.(undefined);
			await Promise.all([cleared, more]);
			expect([ids(screen.list.value), screen.list.value.moreAfter]).toEqual([[15, 14, 13, 12], true]);
		} finally {
			Read.prototype.fetch = fetch;
			go.resolve();
			await parts.return?.(undefined);
			await close();
		}
	});

	it("queues no second load for requests a queued load takes when a commit's run is adopted before it", async () => {
		const { screen, rows, store, close } = await hosted(2, 8);
		const parts = store.export(context);
		const inLine = store.inLine.bind(store);
		let loads = 0;
		store.inLine = (work) => {
			loads++;
			return inLine(work);
		};
		try {
			await parts.next();
			// A commit the window follows (a loaded row touched to the top), queued before the request: its run is adopted
			// while the request is its queued load's, which reads the page after it; no other load is queued for it.
			const queued = nextCommitQueued(store);
			const touched = rows.touch({ id: 7, at: 70 }, context);
			await queued;
			const more = screen.more(context);
			await flushed();
			// Something queued after the load: a load queued now would be another.
			const switched = store.setOutbox(true, context);
			await parts.return?.(undefined);
			await Promise.all([more, touched, switched]);
			expect([ids(screen.list.value), loads]).toEqual([[7, 8, 6, 5], 1]);
		} finally {
			store.inLine = inLine;
			await parts.return?.(undefined);
			await close();
		}
	});

	/**
	 * Commits of another owner of the rows' table (the store's own object would wait for its earlier transaction):
	 * `sql` in the step, the keyed change the refresh follows, adopted in the host's batch.
	 */
	const writer = (store: ChordStore, host: Host) => {
		const table = [...store.reads.on("app.rows:rows")!][0]!.plan.table;
		const commit = (sql: string, params: SqliteValue[], kind: KeyedChange["kind"], id: number): Promise<number> => {
			const change: KeyedChange = {
				table,
				kind,
				key: { id },
				assigned: kind === "update" ? ["touched"] : undefined,
			};
			const refresh = new ReadRefresh(store.reads, [table], () => [change], context);
			const write: StagedWrite = {
				order: "write",
				apply: async (step) => {
					await step.executor.run(sql.replaceAll("$table", `"${table}"`), ...params);
					return [];
				},
			};
			const adopt = (): void => (host as unknown as AnyHost).batch.within(() => refresh.adopt(), context);
			return store.commit([write, refresh.write], { admit: () => true, adopt }, context);
		};
		return {
			touch: (id: number, touched: number) =>
				commit("UPDATE $table SET touched = ? WHERE id = ?", [touched, id], "update", id),
			drop: (id: number) => commit("DELETE FROM $table WHERE id = ?", [id], "delete", id),
		};
	};

	// Round 10 (Astra, D89): a failure and the commit that heals it, in one group or in two, give the same list: the load
	// queued for the request the failure rejected is suspended, still covers it, and reads at its place once a commit
	// healed the list (one group's later step cannot know an earlier step's adoption will fail).
	const failures = {
		"rows the mapping cannot read": (probe: StoreProbe, other: ReturnType<typeof writer>) => ({
			// Row 1 touched to the top: its row cannot be mapped; touched back behind the end, the list heals.
			fail: () => {
				probe.unmapped = 1;
				return other.touch(1, 100);
			},
			heal: () => other.touch(1, 0),
			error: "a row the mapping cannot read",
		}),
		"a failed run": (_probe: StoreProbe, other: ReturnType<typeof writer>, store: ChordStore) => ({
			fail: () => {
				const [read] = [...store.reads.on("app.rows:rows")!];
				const refresh = read!.refresh.bind(read);
				read!.refresh = async () => {
					read!.refresh = refresh;
					return { kind: "failed", error: new Error("a failed run") };
				};
				return other.touch(8, 9);
			},
			heal: () => other.touch(1, 1),
			error: "a failed run",
		}),
	};
	for (const [what, failure] of Object.entries(failures)) {
		for (const grouped of [true, false]) {
			it(`a request rejected by ${what} is read at its load's place once a commit healed the list (${grouped ? "one group" : "two groups"})`, async () => {
				const probe: StoreProbe = {};
				const { screen, store, host, close } = await hosted(2, 8, undefined, probe);
				const other = writer(store, host);
				const { fail, heal, error } = failure(probe, other, store);
				const first = store.export(context);
				const barrier = store.export(context);
				try {
					await first.next();
					// C1 fails the list at its adoption; C2 heals it.
					const failed = fail();
					if (!grouped) void store.setOutbox(true, context);
					const healed = heal();
					const held = barrier.next();
					await flushed();
					// Asked after the barrier was queued: its load is queued behind it; then C3 takes 6 out.
					const more = screen.more(context).then(
						() => "shown",
						(rejected: Error) => rejected.message,
					);
					await flushed();
					const dropped = other.drop(6);
					await first.return?.(undefined);
					await Promise.all([failed, healed, held]);
					expect(await more).toBe(error);
					// Healed, the page waits for its load behind the barrier.
					expect(ids(screen.list.value)).toEqual([8, 7]);
					await barrier.return?.(undefined);
					await dropped;
					await store.inLine(async () => {}).done;
					// The load read [6, 5] at its place; C3 then took 6 out.
					expect(ids(screen.list.value)).toEqual([8, 7, 5]);
				} finally {
					await first.return?.(undefined);
					await barrier.return?.(undefined);
					await close();
				}
			});
		}
	}

	it("a load suspended by a failure, resumed by a heal, is suspended again by a failure before its turn", async () => {
		const probe: StoreProbe = {};
		const { screen, store, host, close } = await hosted(2, 8, undefined, probe);
		const other = writer(store, host);
		const parts = store.export(context);
		const fetch = Read.prototype.fetch;
		let loads = 0;
		Read.prototype.fetch = function (this: Read, ...args) {
			if (args[2].kind === "load") loads++;
			return fetch.apply(this, args);
		};
		try {
			await parts.next();
			probe.unmapped = 1;
			// One group of another owner: row 1 to the top (its row cannot be mapped), back behind the end, to the top again.
			const writes = [other.touch(1, 100), other.touch(1, 0), other.touch(1, 100)];
			// Asked after them: its load is queued behind the group, which fails, heals and fails the list before it.
			const more = screen.more(context).then(
				() => "shown",
				(rejected: Error) => rejected.message,
			);
			await flushed();
			await parts.return?.(undefined);
			await Promise.all(writes);
			await store.inLine(async () => {}).done;
			expect([await more, loads]).toEqual(["a row the mapping cannot read", 0]);
			expect(() => screen.list.value).toThrow("a row the mapping cannot read");
		} finally {
			Read.prototype.fetch = fetch;
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 11 (D89): a request asked after a failure (here from the failure call) must not join the load the failure
	// suspended, though that load is still queued last: it would take nothing while the list stays failed.
	it("a more asked from the failure call while a suspended load is queued last gets a load of its own", async () => {
		const { screen, rows, store, close } = await hosted(2, 8);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const refresh = read!.refresh.bind(read);
		read!.refresh = async () => {
			read!.refresh = refresh;
			return { kind: "failed", error: new Error("a failed run") };
		};
		const watch = await screen.list.watch(context);
		let retried: string | undefined;
		watch.start(async (call) => {
			if (call.kind !== "failed" || retried !== undefined) return;
			retried = "asked";
			retried = await screen.more(context).then(
				() => "shown",
				(rejected: Error) => rejected.message,
			);
		});
		const parts = store.export(context);
		try {
			await parts.next();
			// C, whose run fails; then a `more`, its load queued last behind C.
			const queued = nextCommitQueued(store);
			const touched = rows.touch({ id: 8, at: 9 }, context);
			await queued;
			const first = screen.more(context).then(
				() => "shown",
				(rejected: Error) => rejected.message,
			);
			await flushed();
			await parts.return?.(undefined);
			await touched;
			expect(await first).toBe("a failed run");
			await flushed();
			await store.inLine(async () => {}).done;
			await store.inLine(async () => {}).done;
			expect(retried).toBe("shown");
			expect(ids(screen.list.value)).toEqual([8, 7, 6, 5, 4, 3]);
		} finally {
			watch.stop();
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 11 (Astra): suspension forgot the load queued last; once a heal resumed it, the next request on the healed
	// list queued a second load though nothing was queued between them (two frames instead of D77's one).
	it("a request on the healed list joins the resumed load queued last: one load, one frame", async () => {
		const probe: StoreProbe = {};
		const { screen, store, host, close } = await hosted(2, 8, undefined, probe);
		const other = writer(store, host);
		const first = store.export(context);
		const barrier = store.export(context);
		const fetch = Read.prototype.fetch;
		let loads = 0;
		Read.prototype.fetch = function (this: Read, ...args) {
			if (args[2].kind === "load") loads++;
			return fetch.apply(this, args);
		};
		try {
			await first.next();
			// C1: row 1 to the top, its row cannot be mapped; C2: back behind the end, the list heals.
			probe.unmapped = 1;
			const failed = other.touch(1, 100);
			const healed = other.touch(1, 0);
			const held = barrier.next();
			await flushed();
			const asked = screen.more(context).then(
				() => "shown",
				(rejected: Error) => rejected.message,
			);
			await flushed();
			await first.return?.(undefined);
			await Promise.all([failed, healed, held]);
			expect(await asked).toBe("a row the mapping cannot read");
			expect(ids(screen.list.value)).toEqual([8, 7]);
			// Healed, A's load is resumed, still last and waiting: B, asked now, joins it.
			const watch = await screen.list.watch(context);
			const frames = changesOf(watch);
			const more = screen.more(context);
			await flushed();
			await barrier.return?.(undefined);
			await more;
			await delivered();
			expect(frames.map((call) => (call.kind === "value" ? ids(call.value) : call.kind))).toEqual([
				[8, 7, 6, 5, 4, 3],
			]);
			expect(loads).toBe(1);
			watch.stop();
		} finally {
			Read.prototype.fetch = fetch;
			await first.return?.(undefined);
			await barrier.return?.(undefined);
			await close();
		}
	});

	it("a group rolled back after a step's failed run suspends no load and rejects no call", async () => {
		const { screen, store, host, close } = await hosted(2, 8);
		const other = writer(store, host);
		const [read] = [...store.reads.on("app.rows:rows")!];
		const refresh = read!.refresh.bind(read);
		read!.refresh = async () => {
			read!.refresh = refresh;
			return { kind: "failed", error: new Error("a failed run") };
		};
		const parts = store.export(context);
		try {
			await parts.next();
			// One group: a touch whose run fails, then a commit whose write throws: the group rolls back, each applies
			// again alone (the touch's run succeeds then), and nothing published the failure.
			const touched = other.touch(1, 1);
			const refused = store.commit(
				[
					{
						order: "write",
						apply: async () => {
							throw new Error("refused");
						},
					},
				],
				{ admit: () => true, adopt: () => {} },
				context,
			);
			// Asked after the group: its load comes after it, and nothing suspended it.
			const more = screen.more(context).then(
				() => "shown",
				(rejected: Error) => rejected.message,
			);
			await flushed();
			await parts.return?.(undefined);
			await touched;
			await expect(refused).rejects.toThrow("refused");
			expect(await more).toBe("shown");
			expect(ids(screen.list.value)).toEqual([8, 7, 6, 5]);
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});

	it("keeps no closed window through the loads it queued behind an export", async () => {
		const { screen, rows, store, close } = await hosted(2, 8);
		await rows.write([{ put: { id: 20, group: "b", touched: 20 } }], context);
		const windows = instancesOf(ListWindow, "more");
		const parts = store.export(context);
		try {
			await parts.next();
			const asked = [screen.more(context)];
			await flushed();
			const queued = nextCommitQueued(store);
			const touched = rows.touch({ id: 1, at: 0 }, context);
			await queued;
			asked.push(screen.more(context));
			await flushed();
			// Two loads wait behind the export; the switch closes their window.
			await screen.show("b", context);
			await Promise.all(asked);
			// Both calls were the closed window's.
			expect(windows.map((window) => window.deref())).toEqual([windows[0]!.deref(), windows[0]!.deref()]);
			await expectCollected(...windows);
			await parts.return?.(undefined);
			await touched;
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});
});

// Round 9 (Opus M1): a commit that runs the window (a gate write: the window runs at every write of its `exists` table
// while a `more` is asked), queued before a delete of another owner, took a `more` asked after the delete was queued and
// read its page before the delete: the page lost a row (D77: a request asked after a commit was queued is read after it).
describe("a page request asked after two queued commits", () => {
	const GateSet = defineColumns("gated.columns", { columns: { id: int() }, key: ["id"] });
	const Gate = defineTable("gated.gate", {
		version: 1,
		columns: { ...GateSet.columns },
		key: ["id"],
		exposes: GateSet,
	});
	const Data = defineTable("gated.data", { version: 1, columns: { id: int(), touched: int() }, key: ["id"] });
	const Entry = obj({ id: int() });
	const Owner = local("gated.owner", {
		version: 1,
		params: {},
		members: {
			rows: queries(Entry, { all: obj({}) }),
			put: method(arr(int())),
			drop: method(int()),
		},
	});
	const Gates = local("gated.gates", { version: 1, params: {}, members: { gate: method(arr(int())) } });
	const Shown = local("gated.shown", {
		version: 1,
		params: { view: str() },
		members: { list: listOf(Entry), more: method() },
	});
	const facet = defineFacet((h) => {
		h.serve(Owner, (_, self) => {
			const data = self.table(Data);
			return {
				rows: self.queries(
					data,
					{ map: (row) => ({ id: row.id }) },
					{
						all: (_args: Record<string, never>) =>
							query(Data)
								.where((r) => exists(GateSet, { id: r.id }))
								.orderBy((r) => r.touched, "desc"),
					},
				),
				put: async (ids, ctx) => {
					await self.tx(async (tx) => {
						for (const id of ids) tx.put(data, { id, touched: id });
					}, ctx);
					return null;
				},
				drop: async (id, ctx) => {
					await self.tx(async (tx) => tx.delete(data, { id }), ctx);
					return null;
				},
			};
		});
		h.serve(Gates, (_, self) => {
			const gates = self.table(Gate);
			return {
				gate: async (ids, ctx) => {
					await self.tx(async (tx) => {
						for (const id of ids) tx.put(gates, { id });
					}, ctx);
					return null;
				},
			};
		});
		h.serve(Shown, (_, self) => {
			const list = self.list("rows", [[self.get(Owner, {}).rows.all, {}]], { first: 2 });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		});
	});
	for (const grouped of [true, false]) {
		it(`is read after the later commit (${grouped ? "one group" : "two groups"})`, async () => {
			const store = await memoryStore();
			const host = createHost({ store, onError: () => {} });
			await host.load([{ name: "@test/gated", facet }], context);
			const owner = await host.get(Owner, {}, context);
			const gates = await host.get(Gates, {}, context);
			const all = [1, 2, 3, 4, 5, 6, 7, 8];
			await owner.put(all, context);
			await gates.gate(all, context);
			const screen = await following(await host.get(Shown, { view: "v" }, context), "list");
			expect(screen.list.value.rows.map((row) => row.id)).toEqual([8, 7]);
			const parts = store.export(context);
			try {
				await parts.next();
				const first = screen.more(context);
				await flushed();
				// C: a gate write, which the window follows by running (a more was asked than its runs took).
				let queued = nextCommitQueued(store);
				const gated = gates.gate([100], context);
				await queued;
				if (!grouped) {
					store.setOutbox(true, context).catch(() => {});
					await flushed();
				}
				// D: a delete of a row behind the end, queued after C.
				queued = nextCommitQueued(store);
				const deletion = owner.drop(4, context);
				await queued;
				// Asked after D was queued: its page must be read after D.
				const second = screen.more(context);
				await flushed();
				await parts.return?.(undefined);
				await Promise.all([first, gated, deletion, second]);
				expect(screen.list.value.rows.map((row) => row.id)).toEqual([8, 7, 6, 5, 3, 2]);
			} finally {
				await parts.return?.(undefined);
				await host.close(context);
				await store.close(context);
			}
		});
	}

	// Round 10 (D88): a request carried into a new window (here by a binding change of the query's column set) is read at
	// that window's first run, wherever it falls: the switch reads the target again. The pending window's read is
	// registered at the rebind; the first commit after it (C) runs it whole, with the carried page, before D.
	it("after a rebind, the carried request is read at the new window's first run, wherever it falls", async () => {
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		await host.load([{ name: "@test/gated", facet }], context);
		const owner = await host.get(Owner, {}, context);
		const gates = await host.get(Gates, {}, context);
		const all = [1, 2, 3, 4, 5, 6, 7, 8];
		await owner.put(all, context);
		await gates.gate(all, context);
		const screen = await following(await host.get(Shown, { view: "v" }, context), "list");
		const parts = store.export(context);
		const fetch = Read.prototype.fetch;
		const opened = Promise.withResolvers<void>();
		const open = Promise.withResolvers<void>();
		try {
			await parts.next();
			// C: a gate write the window runs at while a request is not taken; D: a delete inside the next page.
			let queued = nextCommitQueued(store);
			const gated = gates.gate([100], context);
			await queued;
			queued = nextCommitQueued(store);
			const deletion = owner.drop(5, context);
			await queued;
			// Asked after D was queued: its load is queued after D.
			const more = screen.more(context);
			await flushed();
			// The pending window's first load (outside the queue) waits, so a commit's run is its first run.
			Read.prototype.fetch = async function (this: Read, ...args) {
				if (this.what.kind === "window" && args[2].kind === "between") {
					Read.prototype.fetch = fetch;
					opened.resolve();
					await open.promise;
				}
				return fetch.apply(this, args);
			};
			// The set bound again (a successor owner of the same table): the query compiles again, its read is registered
			// anew, and the list opens a pending window.
			store.reads.bind(GateSet.name, store.reads.get(GateSet.name)!, {});
			await opened.promise;
			await parts.return?.(undefined);
			await Promise.all([gated, deletion]);
			await store.inLine(async () => {}).done;
			// C ran the new window first: it read the carried page [6, 5] at C, and D then took 5 out.
			expect(screen.list.value.rows.map((row) => row.id)).toEqual([8, 7, 6]);
			open.resolve();
			await more;
			expect(screen.list.value.rows.map((row) => row.id)).toEqual([8, 7, 6]);
		} finally {
			Read.prototype.fetch = fetch;
			open.resolve();
			await parts.return?.(undefined);
			await host.close(context);
			await store.close(context);
		}
	});
});

// Round 10 (Astra): a binding change or a ready table registers the displayed window's read anew while another target
// is pending (its join's table held): the old window keeps making the list's value, and its new registration must keep
// the queued load's place (the window carry), or the next commit's run takes the page early. D88 concerns the new window
// only; this is the old, still displayed one.
describe("a displayed window registered anew while another target waits", () => {
	const SetA = defineColumns("survivor.a", { columns: { id: int() }, key: ["id"] });
	const SetB = defineColumns("survivor.b", { columns: { id: int() }, key: ["id"] });
	const TableA = defineTable("survivor-a", { version: 1, columns: { id: int() }, key: ["id"], exposes: SetA });
	const TableB = defineTable("survivor-b", { version: 1, columns: { id: int() }, key: ["id"], exposes: SetB });
	const Data = defineTable("survivor-data", {
		version: 1,
		columns: { id: int(), title: str(), touched: int() },
		key: ["id"],
	});
	const Entry = obj({ id: int(), title: str() });
	const Owner = local("survivor.owner", {
		version: 1,
		params: {},
		members: {
			rows: queries(Entry, { of: obj({ team: str() }) }),
			seed: method(int()),
			rename: method(obj({ id: int(), title: str() })),
		},
	});
	const View = local("survivor.view", {
		version: 1,
		params: { view: str() },
		members: { list: listOf(Entry), more: method(), show: method(str()) },
	});
	const facet = defineFacet((h) => {
		h.serve(Owner, (_, self) => {
			const data = self.table(Data);
			const [a, b] = [self.table(TableA), self.table(TableB)];
			return {
				rows: self.queries(
					data,
					{ map: (row) => ({ id: row.id, title: row.title }) },
					{
						// Team "t" joins table A's set, team "u" table B's.
						of: ({ team }: { team: string }) =>
							query(Data)
								.where((r) => exists(team === "t" ? SetA : SetB, { id: r.id }))
								.orderBy((r) => r.touched, "desc"),
					},
				),
				seed: async (count, ctx) => {
					await self.tx(async (tx) => {
						for (let id = 1; id <= count; id++) {
							tx.put(data, { id, title: "old", touched: id });
							tx.put(a, { id });
							tx.put(b, { id });
						}
					}, ctx);
					return null;
				},
				rename: async ({ id, title }, ctx) => {
					await self.tx(async (tx) => tx.update(data, { id }, { title }), ctx);
					return null;
				},
			};
		});
		h.serve(View, (_, self) => {
			const team = self.writable("t");
			const args = self.derive([team], ([name]) => ({ team: name }));
			const list = self.list("rows", [[self.get(Owner, {}).rows.of, args]], { first: 2 });
			return {
				list: list.value,
				more: (ctx) => list.more(ctx),
				show: async (name) => {
					team.set(name);
					return null;
				},
			};
		});
	});

	it("keeps the queued page out of a commit's run of its new registration", async () => {
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		await host.load([{ name: "@test/survivor", facet }], context);
		const owner = await host.get(Owner, {}, context);
		await owner.seed(8, context);
		const view = await following(await host.get(View, { view: "v" }, context), "list");
		const shown = () => view.list.value.rows.map((row) => `${row.id}/${row.title}`);
		expect(shown()).toEqual(["8/old", "7/old"]);
		const [a, b] = [store.reads.get(SetA.name)!.table, store.reads.get(SetB.name)!.table];
		const first = store.export(context);
		const second = store.export(context);
		try {
			await first.next();
			// C: a rename of a shown row; then a barrier export; then a `more`, its load queued behind the barrier.
			const queued = nextCommitQueued(store);
			const renamed = owner.rename({ id: 8, title: "renamed" }, context);
			await queued;
			const barrier = second.next();
			await flushed();
			const more = view.more(context);
			await flushed();
			// Team "u"'s window waits: its join's table is held (a migration). Team "t"'s window stays displayed.
			store.reads.hold(b);
			await view.show("u", context);
			await flushed();
			expect(shown()).toEqual(["8/old", "7/old"]);
			// Table A ready again: the displayed window's read is registered anew (its rebound leaves it: "u" is pending).
			store.reads.hold(a);
			store.reads.ready(a);
			await first.return?.(undefined);
			await barrier;
			await renamed;
			// C ran on the new registration: the rename shows, the page waits behind the barrier for its load.
			expect(shown()).toEqual(["8/renamed", "7/old"]);
			await second.return?.(undefined);
			store.reads.ready(b);
			await more;
		} finally {
			store.reads.ready(a);
			store.reads.ready(b);
			await first.return?.(undefined);
			await second.return?.(undefined);
			await host.close(context);
			await store.close(context);
		}
	});
});

describe("host data", () => {
	const Labels = defineTable("labels", {
		version: 1,
		columns: { session: host(Session), label: str() },
		key: ["session", "label"],
	});
	const LabelStore = local("app.labels", {
		version: 1,
		params: {},
		members: { labels: queries(str(), { of: obj({ id: str() }) }), add: method(str()) },
	});
	const LabelView = local("app.label-view", {
		version: 1,
		params: { view: str() },
		members: { list: listOf(str()), show: method(str()) },
	});

	/** A host whose sessions have labels, and a screen listing one session's (`show` switches it). */
	async function labelled() {
		const store = await memoryStore();
		const h = createHost({ store, onError: () => {} });
		const facet = defineFacet((f) => {
			f.serve(LabelStore, (_, self) => {
				const table = self.table(Labels);
				return {
					labels: self.queries(
						table,
						{ map: (row) => row.label },
						{ of: ({ id }: { id: string }) => query(Labels).where((r) => eq(r.session, Session({ id }))) },
					),
					add: async (id, ctx) => {
						await self.tx(async (tx) => tx.put(table, { session: Session({ id }), label: "one" }), ctx);
						return null;
					},
				};
			});
			f.serve(LabelView, (_, self) => {
				const shown = self.writable("s0");
				const args = self.derive([shown], ([id]) => ({ id }));
				const list = self.list("labels", [[self.get(LabelStore, {}).labels.of, args]], { first: 2 });
				return {
					list: list.value,
					show: async (id) => {
						shown.set(id);
						return null;
					},
				};
			});
		});
		await h.load([{ name: "@test/labels", facet }], context);
		const labels = await h.get(LabelStore, {}, context);
		await labels.add("s1", context);
		const view = await following(await h.get(LabelView, { view: "v" }, context), "list");
		const close = async () => {
			await h.close(context);
			await store.close(context);
		};
		return { store, h, view, close };
	}

	// Keeper round 7 (S2): no list test went through a host data change, which runs the window through its end.
	it("a host data delete runs a list of its rows through its end: the rows go", async () => {
		const { h, view, close } = await labelled();
		await view.show("s1", context);
		await flushed();
		expect(view.list.value.rows).toEqual(["one"]);
		expect(await h.deleteHostData(Session({ id: "s1" }), context)).toMatchObject({ rows: 1 });
		await flushed();
		expect(view.list.value.rows).toEqual([]);
		await close();
	});

	// Round 7 (Astra M2): the delete chose its reads when it was queued; a list switched to the session while the delete
	// waited behind an export opened its first page outside the queue and kept the deleted row.
	it("a host data delete queued behind an export also runs a list that switched to its rows meanwhile", async () => {
		const { store, h, view, close } = await labelled();
		const parts = store.export(context);
		const commit = store.commit.bind(store);
		const queued = Promise.withResolvers<void>();
		try {
			await parts.next();
			store.commit = (...args) => {
				store.commit = commit;
				const committed = commit(...args);
				queued.resolve();
				return committed;
			};
			const deletion = h.deleteHostData(Session({ id: "s1" }), context);
			await queued.promise;
			await view.show("s1", context);
			await flushed();
			expect(view.list.value.rows).toEqual(["one"]);
			await parts.return?.(undefined);
			expect(await deletion).toMatchObject({ rows: 1 });
			await flushed();
			expect(view.list.value.rows).toEqual([]);
		} finally {
			store.commit = commit;
			await parts.return?.(undefined);
			await close();
		}
	});

	// Round 8 (Astra M3): a refused import left its whole run of the list as the window's tentative run: the rows it
	// imported stayed filed under the list (a candidate of every write of them) and retained, until another run.
	it("a refused host data import lets go of its runs: the rows it would have imported are not filed under the list", async () => {
		const { store, h, view, close } = await labelled();
		try {
			const archive = [];
			for await (const part of h.exportHostData(Session({ id: "s1" }), context)) archive.push(part);
			const [read] = [...store.reads.on("app.labels:labels")!];
			const into = Session({ id: "s0" });
			const seq = store.lastSeq;
			// The commit's last statement fails after its writes and reads ran: the transaction rolls back, the store goes on.
			await store.maintain((db) =>
				db.exec(
					"CREATE TEMP TRIGGER refuse BEFORE UPDATE OF last_seq ON chord_meta BEGIN SELECT RAISE(ABORT, 'refused'); END",
				),
			);
			await expect(h.importHostData(archive, context, { address: into })).rejects.toThrow(/refused/);
			await store.maintain((db) => db.exec("DROP TRIGGER refuse"));
			expect([store.lastSeq, view.list.value.rows]).toEqual([seq, []]);
			const table = "app.labels:labels";
			const change = {
				table,
				kind: "delete" as const,
				key: { session: into.key, label: "one" },
				assigned: undefined,
			};
			const candidates = await store.reads.candidates([table], [change], {} as never);
			expect(candidates.has(read!)).toBe(false);
			expect(read!.kept()?.map((keys) => [...keys.keys()])).toEqual([[]]);
		} finally {
			await close();
		}
	});
});

describe("the frame of a followed commit", () => {
	/** The ops of the frames `screen`'s list sends while `write` runs. */
	async function framed(screen: Awaited<ReturnType<typeof hosted>>["screen"], write: () => Promise<unknown>) {
		const source = resolveWatchable(screen.list) as Source;
		const calls: WatchCall<JsonValue>[] = [];
		const subscriber: Subscriber = { advance: (call) => void calls.push(call), end() {}, endAfterDelivery() {} };
		source.subscribe(subscriber);
		try {
			await write();
			await delivered();
		} finally {
			source.unsubscribe(subscriber);
		}
		return calls.map((call) => (call.kind === "value" ? call.ops : call.kind));
	}
	const put = (id: number, touched: number) => ({ put: { id, group: "a", touched } });

	// Round 7 (Astra M4): adjacent rows replaced where they stand made one splice of several rows out and in, sent as a
	// splice of whole rows: also when nothing changed in them, and as whole rows where two fields changed.
	it("sends nothing for rows written again unchanged next to each other", async () => {
		const { rows, screen, close } = await hosted(4, 6);
		const before = screen.list.value;
		expect(await framed(screen, () => rows.write([put(5, 5), put(4, 4)], context))).toEqual([]);
		expect(screen.list.value).toEqual(before);
		await close();
	});

	it("sends each field edit of rows replaced where they stand next to each other at its row", async () => {
		const { rows, screen, close } = await hosted(4, 0);
		await rows.write([put(3, 30), put(2, 20), put(1, 10)], context);
		expect(await framed(screen, () => rows.write([put(3, 31), put(2, 21)], context))).toEqual([
			[
				["s", ["rows", 0, "touched"], 31],
				["s", ["rows", 1, "touched"], 21],
			],
		]);
		await close();
	});

	// Round 7 (Fable): a row put where another went out in one transaction was sent as a field diff of the other row.
	it("sends a row put where a row of another key went out as a splice, not as the other row's diff", async () => {
		const { rows, screen, close } = await hosted(4, 0);
		await rows.write([put(3, 30), put(2, 20), put(1, 10)], context);
		const frames = await framed(screen, () =>
			rows.replace({ drop: 2, put: { id: 7, group: "a", touched: 20 } }, context),
		);
		expect(frames).toEqual([[["p", ["rows"], 1, 1, [{ id: 7, touched: 20 }]]]]);
		expect(ids(screen.list.value)).toEqual([3, 7, 1]);
		await close();
	});

	// Round 8: the rows a splice spans that keep their order stay (the most of them); a row moved past rows written again
	// unchanged sent those rows whole when it moved behind them.
	it("sends a row moved past rows written again unchanged as one out and one in, nothing for the rows it passed", async () => {
		const { rows, screen, close } = await hosted(4, 0);
		await rows.write([put(3, 30), put(2, 20), put(1, 10)], context);
		const behind = await framed(screen, () => rows.write([put(3, 5), put(2, 20), put(1, 10)], context));
		expect(behind).toEqual([
			[
				["p", ["rows"], 0, 1, []],
				["p", ["rows"], 2, 0, [{ id: 3, touched: 5 }]],
			],
		]);
		expect(ids(screen.list.value)).toEqual([2, 1, 3]);
		const front = await framed(screen, () => rows.write([put(3, 40), put(2, 20), put(1, 10)], context));
		expect(front).toEqual([
			[
				["p", ["rows"], 0, 0, [{ id: 3, touched: 40 }]],
				["p", ["rows"], 3, 1, []],
			],
		]);
		expect(ids(screen.list.value)).toEqual([3, 2, 1]);
		await close();
	});

	it("sends a row moved within the rows a splice spans as one out and one in, and the rows next to it as edits", async () => {
		const { rows, screen, close } = await hosted(4, 0);
		await rows.write([put(4, 40), put(3, 30), put(2, 20), put(1, 10)], context);
		// One transaction: 3 edited where it stands, 2 moved in front of 3 (one splice spans rows 3 and 2).
		const frames = await framed(screen, () => rows.write([put(3, 31), put(2, 35)], context));
		expect(ids(screen.list.value)).toEqual([4, 2, 3, 1]);
		const replayed = frames.reduce<JsonValue>((value, ops) => applyImmutable(value, ops as never), {
			rows: [40, 30, 20, 10].map((touched, at) => ({ id: 4 - at, touched })),
			moreAfter: false,
		});
		expect(replayed).toEqual(screen.list.value);
		await close();
	});
});

describe("what a failed list keeps", () => {
	// Round 7 (Astra M5): the value's baseline (the window it was made from, its rows) stayed after the window closed:
	// refused arguments kept the closed window, a replacement that failed kept the retired provider's query.
	// Round 8 (Astra, should): the decoder's rows are the window's stored rows; a list that kept its decoding kept them
	// after the window went.
	it("keeps no closed window after refused arguments, nor its rows, only its last value's failure", async () => {
		const windows = instancesOf(ListWindow, "open");
		const { screen, store, close } = await hosted(2, 6);
		const old = windows.at(-1)!;
		/** A stored row of `window`: taken here, so nothing of the test's frame holds it. */
		const storedRow = (window: WeakRef<ListWindow>) => new WeakRef(window.deref()!.rows()[0]!);
		const row = storedRow(old);
		const parts = store.export(context);
		try {
			await parts.next();
			const outcome = screen.more(context).catch((error: Error) => error.message);
			await flushed();
			await screen.show("refused", context);
			expect(await outcome).toMatch(/args/);
			await expectCollected(old, row);
			expect(() => screen.list.value).toThrow(/args/);
		} finally {
			await parts.return?.(undefined);
			await close();
		}
	});

	it("keeps no retired provider's query after its successor's first rows cannot be mapped", async () => {
		const previous: StoreProbe = { queries: [] };
		const { screen, host, plugins, close } = await hosted(2, 6, undefined, previous);
		const old = previous.queries![0]!;
		await host.reload([storePlugin("desc", { unmapped: 6 }), plugins.screen], context);
		await flushed();
		expect(() => screen.list.value).toThrow("a row the mapping cannot read");
		await expectCollected(old);
		await close();
	});
});

describe("a list nobody follows (ERNDL-1242; list design D3)", () => {
	/** The world's store with `count` notes of board "b" (ids 1 to `count`, the last the newest), and the server's board. */
	async function filled(count: number) {
		const world = await followedWorld();
		const store = await world.server.get(FollowedStore, {}, context);
		for (let id = 1; id <= count; id++) await store.add({ board: "b", id, author: "ann" }, context);
		const board = await world.server.get(FollowedBoard, { board: "b" }, context);
		return { world, store, board };
	}

	/** The reads of the notes table in the store's index. */
	const notesReads = (world: Awaited<ReturnType<typeof followedWorld>>) =>
		world.store.reads.on("followed.store:notes")?.size ?? 0;

	/** Lets the queued pause checks run. */
	const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

	it("has no window until followed, a first page then; nothing followed, its reads leave the index and it starts over", async () => {
		const { world, board } = await filled(5);
		expect(notesReads(world)).toBe(0);
		const watch = await board.list.watch(context);
		expect(board.list.value.rows.map(({ id }) => id)).toEqual([5, 4]);
		await board.more(context);
		expect(board.list.value.rows.map(({ id }) => id)).toEqual([5, 4, 3, 2]);
		expect(notesReads(world)).toBeGreaterThan(0);
		await watch.stop();
		await settled();
		expect(notesReads(world)).toBe(0);
		expect(() => board.list.value).toThrow("a followed member has a value only while something follows it");
		const again = await board.list.watch(context);
		expect([again.value.rows.map(({ id }) => id), again.value.moreAfter]).toEqual([[5, 4], true]);
		await world.close();
	});

	it("answers a `more` still waiting when it pauses with null, without waiting for its load; the next follow is a first page", async () => {
		const { world, board } = await filled(6);
		const watch = await board.list.watch(context);
		// A store export holds the commit queue: the `more` waits for its load.
		const exporting = world.store.export(context);
		await exporting.next();
		let answer: unknown = "waiting";
		const more = board.more(context).then((value) => {
			answer = value;
		});
		await flushed();
		expect(answer).toBe("waiting");
		await watch.stop();
		await settled();
		expect(answer).toBeNull();
		await exporting.return?.(undefined);
		await more;
		const again = await board.list.watch(context);
		expect(again.value.rows.map(({ id }) => id)).toEqual([6, 5]);
		await world.close();
	});

	it("has a watch waiting for its first value wait through its first run's failure, directly and through a derive, until cancelled", async () => {
		const world = await followedWorld();
		const Bad = local("list.bad", {
			version: 1,
			params: {},
			members: {
				direct: listOf(obj({ id: int(), at: int(), author: str() })),
				derived: listOf(obj({ id: int(), at: int(), author: str() })),
			},
		});
		await world.server.reload(
			[
				{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
				{
					name: "@test/bad",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(Bad, (_params, self) => {
							const notes = self.get(FollowedStore, {}).notes.of;
							// Arguments its schema refuses: each list's first run fails.
							const direct = self.list("direct", [[notes, { board: 7 as never }]], { first: 2 });
							const derived = self.list("derived", [[notes, { board: 8 as never }]], { first: 2 });
							return { direct: direct.value, derived: self.derive([derived.value], ([value]) => value) };
						}),
					),
				},
			],
			context,
		);
		await world.server.get(FollowedStore, {}, context);
		const bad = await world.server.get(Bad, {}, context);
		const cancelled = withCancel(context);
		const outcomes: string[] = [];
		const watching = [bad.direct, bad.derived].map((member) =>
			member.watch(cancelled.context).then(
				() => void outcomes.push("opened"),
				(error: Error) => void outcomes.push(error.message),
			),
		);
		await settled();
		// Followed by the waiting watches, both lists ran and failed: the watches wait for a value (ERNDL-1797).
		expect(outcomes).toEqual([]);
		expect(() => bad.direct.value).toThrow(expect.objectContaining({ code: "invalid" }));
		expect(() => bad.derived.value).toThrow(expect.objectContaining({ code: "invalid" }));
		cancelled.cancel(new Error("cancelled"));
		await Promise.all(watching);
		expect(outcomes).toEqual(["cancelled", "cancelled"]);
		await world.close();
	});

	it("answers `more` with null and loads nothing while nobody follows it", async () => {
		const { world, board } = await filled(5);
		const runs = world.runs();
		expect(await board.more(context)).toBeNull();
		await settled();
		expect([world.runs() - runs, notesReads(world)]).toEqual([0, 0]);
		await world.close();
	});

	it("keeps none of its rows once paused (GC)", async () => {
		const { world, board } = await filled(3);
		// The watch goes with its scope: a stopped watch's own value is the test's to keep or drop.
		const row = await (async () => {
			const watch = await board.list.watch(context);
			const first = new WeakRef(board.list.value.rows[0]!);
			await watch.stop();
			return first;
		})();
		await settled();
		await expectCollected(row);
		await world.close();
	});

	it("of a restarted object comes back with the rows it had for a holder that follows it: one frame, no failure", async () => {
		const { world, board } = await filled(5);
		const watch = await board.list.watch(context);
		await board.more(context);
		const calls = changesOf(watch);
		await world.server.reload(
			[{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) }],
			context,
		);
		await flushed();
		expect(board.list.value.rows.map(({ id }) => id)).toEqual([5, 4, 3, 2]);
		expect(calls.filter((call) => call.kind === "failed")).toEqual([]);
		await world.close();
	});
});
