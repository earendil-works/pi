// Lists over an ordered source of the owner's values (`self.ordered(attach, { project })`, ERNDL-1381; design §11
// "Lists over an ordered source"): the source's array holds records, kept in the order of their projections (a row's
// order fields are its record's and the viewer's marks), spliced in place and told inside a batch or outside one. A list
// over it shows what the same list over a plain source of the projected rows shows, through every change, `more`, kept
// end and restart; it projects only the records its windows show (and those it compares with an end), keeps no other
// projection, and a projection changed by a mark is told as a splice of that record. A plain source still coalesces
// the calls of one turn into one batch.

import { describe, expect, it, vi } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import type { Op } from "../../src/delta/index.ts";
import {
	createHost,
	defineFacet,
	type FollowAttach,
	type FollowAttachment,
	type FollowObserver,
	type HostError,
} from "../../src/host/index.ts";
import { OrderedSource, type Projection } from "../../src/host/ordered-source.ts";
import { OrderedWindow } from "../../src/host/ordered-window.ts";
import { Batch } from "../../src/state/internal.ts";
import { chordMetrics } from "../../src/telemetry.ts";
import { valuesOf as callValues, changesOf, expectCollected, flushed, following, metered } from "../support.ts";
import { idsOf, type Row, Rows, Runtime, Screen, Source } from "./fixtures/ordered.ts";

/** A record of the owner's: what its array holds (its row's `hidden` is the viewer's mark, not the record's). */
type Item = { readonly id: string; readonly name: string };

/**
 * The owner's values kept in place, in the order of their projections: records, their marks, and the observers it
 * tells each splice of its array (in the batch running, or outside one: `outside`).
 */
class Records {
	/** Its array: spliced in place, never replaced. */
	readonly values: Item[] = [];
	readonly marks = new Map<string, boolean>();
	readonly #observers = new Set<FollowObserver<unknown>>();
	/** Every row `project` made, by the id of its record (weakly: a projection nobody holds goes). */
	readonly made: { readonly id: string; readonly row: WeakRef<Row> }[] = [];
	/** Whether `made` records the projections. */
	recording = false;
	/** Whether a move is told out first, then in (not ascending for a record moving up: the whole-array path). */
	outFirst = false;
	/** The records whose projection throws (an owner's bug a test makes). */
	readonly refused = new Set<string>();

	/** The member's row of `item`: its order fields its name and its mark. */
	readonly project = (item: Item): Row => {
		if (this.refused.has(item.id)) throw new Error(`no row for ${item.id}`);
		const row = { id: item.id, name: item.name, hidden: this.marks.get(item.id) === true };
		if (this.recording) this.made.push({ id: item.id, row: new WeakRef(row) });
		return row;
	};

	readonly attach = async (
		observer: FollowObserver<unknown>,
		_context: Context,
	): Promise<FollowAttachment<Item[]> | undefined> => {
		this.#observers.add(observer);
		return { value: this.values, detach: () => this.#observers.delete(observer) };
	};

	/** The rows its values project to, in order: what a plain source of the same member holds. */
	rows(): Row[] {
		return this.values.map((item) => ({ id: item.id, name: item.name, hidden: this.marks.get(item.id) === true }));
	}

	/** Puts `item` (in place of its id's record, at its place now): one call of its splices. */
	put(item: Item): void {
		this.#move(item.id, item);
	}

	/** Takes out the record of `id`. */
	drop(id: string): void {
		this.#move(id, undefined);
	}

	/** Marks `id` hidden or not: its projection changes, so its record is taken out and put back at its place now. */
	mark(id: string, hidden: boolean): void {
		const item = this.values.find((each) => each.id === id);
		this.marks.set(id, hidden);
		if (item !== undefined) this.#move(id, item);
	}

	/**
	 * The record of `id` becomes `item` (`undefined`: none), at its place now, told as ascending splices: a record moving
	 * up is put in first, then taken out behind.
	 */
	#move(id: string, item: Item | undefined): void {
		const from = this.values.findIndex((each) => each.id === id);
		if (from !== -1) this.values.splice(from, 1);
		const ops: Op[] = [];
		if (item === undefined) {
			if (from !== -1) ops.push(["p", [], from, 1, []]);
		} else {
			const row = this.#rowOf(item);
			let to = 0;
			while (to < this.values.length && Rows.compare(this.#rowOf(this.values[to]!), row) < 0) to++;
			this.values.splice(to, 0, item);
			if (from === -1) ops.push(["p", [], to, 0, [item]]);
			else if (to <= from && !this.outFirst) ops.push(["p", [], to, 0, [item]], ["p", [], from + 1, 1, []]);
			// Out, then in (`outFirst`): for a record moving up no ascending splices, its windows read the array whole.
			else if (to <= from) ops.push(["p", [], from, 1, []], ["p", [], to, 0, [item]]);
			else ops.push(["p", [], from, 1, []], ["p", [], to, 0, [item]]);
		}
		this.#tell(ops);
	}

	/** A value's row for the owner's own sorting (not counted as Chord's projections). */
	#rowOf(item: Item): Row {
		return { id: item.id, name: item.name, hidden: this.marks.get(item.id) === true };
	}

	/** A failure call: the source fails (its runtime's). */
	fail(error: unknown): void {
		for (const observer of [...this.#observers]) observer.advance({ kind: "failed", error }, context);
	}

	#tell(ops: Op[]): void {
		if (ops.length === 0) return;
		for (const observer of [...this.#observers]) {
			observer.advance({ kind: "value", value: this.values, ops, retired: false }, context);
		}
	}
}

/** The plugins: group "records" over `records` (projected), group "plain" over `plain` (its rows as they are). */
function plugins(records: Records, plain: Runtime, first: number) {
	const source = () => ({
		name: "@test/source",
		facet: defineFacet((h) =>
			h.serve(Source, ({ group }, self) => ({
				rows:
					group === "records"
						? self.ordered(records.attach, { project: records.project })
						: self.ordered<Row>(plain.attach),
				touch: async () => null,
			})),
		),
	});
	const screens = () => ({
		name: "@test/screen",
		facet: defineFacet((h) =>
			h.serve(Screen, ({ group }, self) => {
				const list = self.list("rows", self.get(Source, { group }).rows, { first });
				return { list: list.value, more: (ctx) => list.more(ctx) };
			}),
		),
	});
	return { source, screens };
}

/** A host of both sources and their screens (pages of `first`), the owner's records and the plain runtime mirroring them. */
async function world(first: number) {
	const records = new Records();
	const plain = new Runtime();
	const { source, screens } = plugins(records, plain, first);
	const errors: HostError[] = [];
	const meter = await metered();
	const host = createHost({ telemetry: meter.telemetry, onError: (error) => errors.push(error) });
	await host.load([source(), screens()], context);
	/** A screen of each group, followed. */
	const pair = async (view: string) => {
		const of = async (group: string) => following(await host.get(Screen, { view, group }, context), "list");
		return { records: await of("records"), plain: await of("plain") };
	};
	/** The plain runtime takes the records' rows (`sortedSplices` of the rows before): the same member, plainly. */
	const mirror = (): void => {
		plain.set(records.rows());
	};
	const projected = () => meter.counts()["chord.ordered.projected"] ?? 0;
	return {
		host,
		errors,
		records,
		plain,
		pair,
		mirror,
		projected,
		restartSource: () => host.reload([source(), screens()], context),
		restartScreens: (fresh = screens()) => host.reload([source(), fresh], context),
	};
}

/** The values of a pair of screens: each list's rows and whether more follow. */
function valuesOf(pair: Awaited<ReturnType<Awaited<ReturnType<typeof world>>["pair"]>>) {
	return { records: pair.records.list.value, plain: pair.plain.list.value };
}

/** A seeded generator of numbers in [0, 1) (mulberry32). */
function generator(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

describe("a list over the owner's records", () => {
	for (const seed of [3, 11, 29]) {
		it(`shows what the same list over the projected rows shows, through random changes, more and restarts (seed ${seed})`, async () => {
			const random = generator(seed);
			const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
			const w = await world(3);
			const ids = [..."abcdefghijklmnop"];
			for (const id of ids.slice(0, 8)) w.records.put({ id, name: id });
			w.mirror();
			const screens = [await w.pair("one"), await w.pair("two")];
			await flushed();
			for (let at = 0; at < 120; at++) {
				const id = pick(ids);
				switch (pick(["put", "put", "drop", "mark", "mark", "more", "restart"] as const)) {
					case "put":
						w.records.put({ id, name: pick(["a", "f", "k", "p", "z"]) + id });
						break;
					case "drop":
						w.records.drop(id);
						break;
					case "mark":
						w.records.mark(id, random() < 0.5);
						break;
					case "more": {
						const screen = pick(screens);
						await screen.records.more(context);
						await screen.plain.more(context);
						break;
					}
					case "restart":
						await (random() < 0.5 ? w.restartSource() : w.restartScreens());
						break;
				}
				w.mirror();
				await flushed();
				for (const screen of screens) {
					const { records, plain } = valuesOf(screen);
					expect(records, `seed ${seed}, step ${at}`).toEqual(plain);
				}
			}
			expect(w.errors).toEqual([]);
			await w.host.close(context);
		});
	}

	it("keeps every window exact when a mark changes a row's projection, told as a splice of its record", async () => {
		const w = await world(2);
		for (const id of "abcde") w.records.put({ id, name: id });
		w.mirror();
		const [one, two] = [await w.pair("one"), await w.pair("two")];
		await two.records.more(context);
		await two.plain.more(context);
		await flushed();
		expect([idsOf(one.records.list.value), idsOf(two.records.list.value)]).toEqual(["ab", "abcd"]);
		// "a" hidden: its row sorts last now (shown rows first), behind both windows' ends.
		w.records.mark("a", true);
		w.mirror();
		await flushed();
		for (const pair of [one, two]) expect(valuesOf(pair).records).toEqual(valuesOf(pair).plain);
		expect([idsOf(one.records.list.value), idsOf(two.records.list.value)]).toEqual(["b", "bcd"]);
		// "d" hidden too, then "a" shown again: back in front.
		w.records.mark("d", true);
		w.records.mark("a", false);
		w.mirror();
		await flushed();
		for (const pair of [one, two]) expect(valuesOf(pair).records).toEqual(valuesOf(pair).plain);
		expect([idsOf(one.records.list.value), idsOf(two.records.list.value)]).toEqual(["ab", "abc"]);
		await w.host.close(context);
	});
});

describe("projections", () => {
	it("are made only for the records a window shows, the first past its end and a search's probes", async () => {
		const w = await world(3);
		const ids = Array.from({ length: 1000 }, (_, at) => `r${String(at).padStart(4, "0")}`);
		for (const id of ids) w.records.put({ id, name: id });
		const screen = await following(await w.host.get(Screen, { view: "v", group: "records" }, context), "list");
		const { list } = screen;
		await flushed();
		// The first page: three records.
		expect([idsOf(list.value), w.projected()]).toEqual(["r0000r0001r0002", 3]);
		// A change behind the window projects nothing; one inside it projects the record put in.
		w.records.put({ id: "r0500", name: "r0500x" });
		await flushed();
		expect(w.projected()).toBe(3);
		w.records.put({ id: "r0001", name: "r0001x" });
		await flushed();
		expect([idsOf(list.value), w.projected()]).toEqual(["r0000r0001r0002", 4]);
		// A record put in right behind the window's last row: compared with the end, one projection, not shown.
		w.records.put({ id: "r0002a", name: "r0002a" });
		await flushed();
		expect([idsOf(list.value), w.projected()]).toEqual(["r0000r0001r0002", 5]);
		// A more: the next three.
		await screen.more(context);
		expect([list.value.rows.length, w.projected()]).toEqual([6, 8]);
		// The screens' restart opens through the kept end: its rows, and the probes of one binary search.
		const before = w.projected();
		await w.restartScreens();
		await flushed();
		const probes = w.projected() - before - 6;
		expect(probes).toBeGreaterThan(0);
		expect(probes).toBeLessThanOrEqual(Math.ceil(Math.log2(ids.length + 2)));
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});

	it("are one for a record moving up into the window, told as ascending splices, and none for one moving out", async () => {
		const w = await world(3);
		const ids = Array.from({ length: 1000 }, (_, at) => `r${String(at).padStart(4, "0")}`);
		for (const id of ids) w.records.put({ id, name: id });
		const { list } = await following(await w.host.get(Screen, { view: "v", group: "records" }, context), "list");
		await flushed();
		const before = w.projected();
		// r0500 renamed to sort second: in at 1 first, then out at 501 behind the window; it joins before the kept end.
		w.records.put({ id: "r0500", name: "r0000a" });
		await flushed();
		expect([idsOf(list.value), w.projected() - before]).toEqual(["r0000r0500r0001r0002", 1]);
		// r0500 renamed to sort last: out of the window, in behind it; nothing projected.
		w.records.put({ id: "r0500", name: "r9999" });
		await flushed();
		expect([idsOf(list.value), w.projected() - before]).toEqual(["r0000r0001r0002", 1]);
		await w.host.close(context);
	});

	it("are the window's rows and a search's probes when a move up is told out first: no ascending splices", async () => {
		const w = await world(3);
		const ids = Array.from({ length: 1000 }, (_, at) => `r${String(at).padStart(4, "0")}`);
		for (const id of ids) w.records.put({ id, name: id });
		const { list } = await following(await w.host.get(Screen, { view: "v", group: "records" }, context), "list");
		await flushed();
		const before = w.projected();
		w.records.outFirst = true;
		w.records.put({ id: "r0500", name: "r0000a" });
		await flushed();
		const projected = w.projected() - before;
		expect(idsOf(list.value)).toBe("r0000r0500r0001r0002");
		// The rows through its kept end, read whole: its four rows and the probes of one binary search.
		expect(projected).toBeGreaterThan(4);
		expect(projected).toBeLessThanOrEqual(4 + Math.ceil(Math.log2(ids.length + 2)));
		await w.host.close(context);
	});

	it("are held only for the rows windows show: the source keeps none, and what a comparison made goes", async () => {
		const w = await world(3);
		const ids = Array.from({ length: 200 }, (_, at) => `r${String(at).padStart(4, "0")}`);
		for (const id of ids) w.records.put({ id, name: id });
		const { list } = await following(await w.host.get(Screen, { view: "v", group: "records" }, context), "list");
		await flushed();
		w.records.recording = true;
		// A comparison with the end (a record put in right behind the window), and a restart's search through it.
		w.records.put({ id: "r0002a", name: "r0002a" });
		await flushed();
		await w.restartScreens();
		await flushed();
		w.records.recording = false;
		const shown = new Set(list.value.rows.map(({ id }) => id));
		const unshown = w.records.made.filter(({ id }) => !shown.has(id)).map(({ row }) => row);
		expect(unshown.length).toBeGreaterThan(0);
		await expectCollected(...unshown);
		await w.host.close(context);
	});
});

describe("an array spliced in place", () => {
	it("is applied at once outside a batch: a page asked right after a splice reads the array as its window knows it", async () => {
		const records = new Records();
		for (const id of "bdfh") records.put({ id, name: id });
		const batch = new Batch(() => {}, undefined);
		const owner = { label: "app.source", context, metrics: chordMetrics(undefined), report: () => {}, batch };
		const source = new OrderedSource(records.attach as FollowAttach<unknown[]>, owner, records.project as Projection);
		const read = { kind: "ordered", provider: "app.source(g)", member: "rows", order: Rows.data } as const;
		const none = { shown: () => {}, failed: () => {}, retired: () => {} };
		const window = new OrderedWindow(source, read, 2, { kind: "first" }, 0, none, context);
		batch.within(() => window.open(), context);
		await flushed();
		const ids = () => idsOf({ rows: window.rows as Row[] });
		expect(ids()).toBe("bd");
		// Outside any batch: "a" put in front, its window takes it at once; then "c", and a page in the same turn (queued,
		// the page would read "c" and "d" again from the array that moved on).
		records.put({ id: "a", name: "a" });
		expect(ids()).toBe("abd");
		records.put({ id: "c", name: "c" });
		batch.within(() => window.ask(), context);
		expect([ids(), window.moreAfter]).toEqual(["abcdfh", false]);
		source.detach();
	});

	it("tells its windows each call outside a batch at once, where a plain source's calls of one turn are one batch", async () => {
		const records = new Records();
		const plain = new Runtime();
		for (const id of "bdf") records.put({ id, name: id });
		plain.set(records.rows());
		const batch = new Batch(() => {}, undefined);
		const owner = { label: "app.source", context, metrics: chordMetrics(undefined), report: () => {}, batch };
		const read = { kind: "ordered", provider: "app.source(g)", member: "rows", order: Rows.data } as const;
		const windowOf = (source: OrderedSource) => {
			const shown = { count: 0 };
			const window = new OrderedWindow(
				source,
				read,
				5,
				{ kind: "first" },
				0,
				{ shown: () => shown.count++, failed: () => {}, retired: () => {} },
				context,
			);
			batch.within(() => window.open(), context);
			return { window, shown };
		};
		const projected = new OrderedSource(
			records.attach as FollowAttach<unknown[]>,
			owner,
			records.project as Projection,
		);
		const plainSource = new OrderedSource(plain.attach as FollowAttach<unknown[]>, owner);
		const [inPlace, copied] = [windowOf(projected), windowOf(plainSource)];
		await flushed();
		inPlace.shown.count = 0;
		copied.shown.count = 0;
		const commits = vi.spyOn(batch, "commit");
		for (const id of "ac") records.put({ id, name: id });
		// Each splice in place in a commit of its own, at once.
		expect([inPlace.shown.count, commits.mock.calls.length]).toEqual([2, 2]);
		plain.set([...records.rows().slice(0, 2), ...plain.rows.slice(1)]);
		plain.set(records.rows());
		expect(copied.shown.count).toBe(0);
		await flushed();
		// The plain source's two calls: one commit, on the next microtask.
		expect([copied.shown.count, commits.mock.calls.length]).toEqual([2, 3]);
		expect(inPlace.window.rows).toEqual(copied.window.rows);
		projected.detach();
		plainSource.detach();
	});
});

describe("a project that throws", () => {
	/** The messages of `w`'s host errors of `kind`. */
	const reports = (errors: readonly HostError[], kind: string) =>
		errors.filter((error) => error.kind === kind).map((error) => (error as { error: Error }).error.message);

	it("fails the list whose window it fills, keeping its last rows, reported once per episode; the next value heals it", async () => {
		const w = await world(2);
		for (const id of "bdf") w.records.put({ id, name: id });
		const narrow = await following(await w.host.get(Screen, { view: "narrow", group: "records" }, context), "list");
		const wide = await w.host.get(Screen, { view: "wide", group: "records" }, context);
		const calls = changesOf(await wide.list.watch(context));
		await wide.more(context);
		await flushed();
		expect([idsOf(narrow.list.value), idsOf(wide.list.value)]).toEqual(["bd", "bdf"]);
		// "e", named to sort behind "f", enters only the wide window (the narrow one's splices stop before it): its
		// projection throws there, twice: one failure episode, one report.
		w.records.refused.add("e");
		w.records.put({ id: "e", name: "g" });
		w.records.put({ id: "e", name: "h" });
		await flushed();
		const told = callValues(calls);
		expect(told.at(-1)).toEqual({ failed: "no row for e" });
		expect(told.at(-2)).toMatchObject({ rows: [{ id: "b" }, { id: "d" }, { id: "f" }] });
		expect(idsOf(narrow.list.value)).toBe("bd");
		expect(reports(w.errors, "query_failed")).toEqual(["no row for e"]);
		// Fixed, the next value heals it, taken whole.
		w.records.refused.delete("e");
		w.records.put({ id: "a", name: "a" });
		await flushed();
		expect([idsOf(wide.list.value), idsOf(narrow.list.value)]).toEqual(["abdfe", "abd"]);
		// Throwing again is a new episode: reported again.
		w.records.refused.add("c");
		w.records.put({ id: "c", name: "i" });
		await flushed();
		expect(reports(w.errors, "query_failed")).toEqual(["no row for e", "no row for c"]);
		expect(reports(w.errors, "follow_failed")).toEqual([]);
		await w.host.close(context);
	});

	it("rejects a more whose page it fills and leaves the window as it was; the healed value reads its page", async () => {
		const w = await world(2);
		for (const id of "bdfh") w.records.put({ id, name: id });
		const screen = await w.host.get(Screen, { view: "v", group: "records" }, context);
		const calls = changesOf(await screen.list.watch(context));
		await flushed();
		expect(idsOf(screen.list.value)).toBe("bd");
		w.records.refused.add("f");
		await expect(screen.more(context)).rejects.toThrow(/no row for f/);
		await flushed();
		// Its one call: the failure (no rows changed before it).
		expect(callValues(calls)).toEqual([{ failed: "no row for f" }]);
		w.records.refused.delete("f");
		w.records.put({ id: "a", name: "a" });
		await flushed();
		// The page asked while it failed is read by the value that heals it.
		expect(idsOf(screen.list.value)).toBe("abdfh");
		expect(reports(w.errors, "query_failed")).toEqual(["no row for f"]);
		await w.host.close(context);
	});

	it("leaves a source's failure to the source: reported once as its own, its lists quiet", async () => {
		const w = await world(2);
		for (const id of "bdf") w.records.put({ id, name: id });
		const one = await following(await w.host.get(Screen, { view: "one", group: "records" }, context), "list");
		const two = await w.host.get(Screen, { view: "two", group: "records" }, context);
		const calls = changesOf(await two.list.watch(context));
		await flushed();
		w.records.fail(new Error("the view is down"));
		await flushed();
		expect(callValues(calls).at(-1)).toEqual({ failed: "the view is down" });
		expect(() => one.list.value).toThrow(/the view is down/);
		expect([reports(w.errors, "follow_failed"), reports(w.errors, "query_failed")]).toEqual([
			["the view is down"],
			[],
		]);
		await w.host.close(context);
	});
});

describe("self.ordered's options", () => {
	it("are refused unless project is a function, when the factory runs", async () => {
		const plain = new Runtime();
		const errors: HostError[] = [];
		const host = createHost({ onError: (error) => errors.push(error) });
		const { failed } = await host.load(
			[
				{
					name: "@test/source",
					facet: defineFacet((h) =>
						h.serve(Source, (_, self) => ({
							rows: self.ordered(plain.attach, { project: 1 } as never),
							touch: async () => null,
						})),
					),
				},
			],
			context,
		);
		expect(failed).toEqual([]);
		await expect(host.get(Source, { group: "g" }, context)).rejects.toThrow(
			/self\.ordered\(attach, \{ project \}\): project is a function/,
		);
		await host.close(context);
	});
});
