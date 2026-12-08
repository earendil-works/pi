// A list's window on an ordered source (`ordered-window.ts`; ERNDL-1317, design §11 "Lists over an ordered source"):
// the source's rows from the start through one end. Top-level splices in ascending order are clipped to the window and
// a row of a key put back sends its own diff; any other op takes the rows through the end whole; a change outside the
// window copies nothing and sends nothing; `more` reads the source's current rows; `moreAfter` is exact. The window
// is driven here by a stub source; the list over a real one: `ordered-list.test.ts`. Over a source of the owner's
// values (ERNDL-1381) it projects only the values it shows, the first past its end and a search's probes, each counted
// as it is made, and keeps no other projection. Its source's new input (ERNDL-1399) starts it again as a first page.
// A whole list's window (ERNDL-1411) is every row from its first value, with no end.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { endOf } from "../../src/contracts/internal.ts";
import { applyImmutable, type Op } from "../../src/delta/index.ts";
import { type FollowAttach, sortedSplices } from "../../src/host/index.ts";
import {
	ascendingSplices,
	OrderedSource,
	type OrderedStart,
	type Projection,
	type RowsListener,
	type SourceSplice,
} from "../../src/host/ordered-source.ts";
import {
	type OrderedChange,
	type OrderedFrom,
	OrderedWindow,
	type WindowFailure,
} from "../../src/host/ordered-window.ts";
import type { JsonValue } from "../../src/json.ts";
import { Batch } from "../../src/state/internal.ts";
import { chordMetrics } from "../../src/telemetry.ts";
import { expectCollected, flushed, following, metered } from "../support.ts";
import { fixed, idsOf, type Row, Rows, Runtime, row, rowsOf, Screen, sorted } from "./fixtures/ordered.ts";
import { projectedWorld, Records } from "./fixtures/records.ts";

/** A stub source: rows given by the test, a start it answers. */
class StubSource {
	rows: Row[];
	start: OrderedStart;
	listener: RowsListener | undefined;
	closed = 0;

	constructor(rows: Row[], start?: OrderedStart) {
		this.rows = rows;
		this.start = start ?? { kind: "rows", rows };
	}

	open(listener: RowsListener): OrderedStart {
		this.listener = listener;
		return this.start;
	}

	close(): void {
		this.closed++;
	}

	/** The rows become `next` (sorted), told by `sortedSplices`' ops, or by `ops` when given. */
	set(next: Row[], ops?: Op[]): void {
		const after = sorted(next);
		this.change(after, ops ?? sortedSplices(this.rows, after, Rows));
	}

	/** The rows become `next` (as given), told with `ops` read as a source reads them (`ascendingSplices`). */
	change(next: Row[], ops: Op[]): void {
		this.tell(next, ascendingSplices(ops, next));
	}

	/** The rows become `next`, told with `splices` as given (any splices of the rows before in ascending order). */
	tell(next: Row[], splices: readonly SourceSplice[] | undefined): void {
		this.rows = next;
		this.listener!.sourceChanged(next, splices);
	}
}

/**
 * A window of pages of `first` (or of the whole list) over `source`, its list's value kept by the changes it is told
 * (checked by its ops).
 */
async function windowOn(source: StubSource, first: number | "whole", from: OrderedFrom = { kind: "first" }, asked = 0) {
	const { context, counts } = await metered();
	const told: OrderedChange[] = [];
	let value: { rows: Row[]; moreAfter: boolean } | undefined;
	const failures: unknown[] = [];
	let retired = 0;
	const window: OrderedWindow = new OrderedWindow(
		source as unknown as OrderedSource,
		{ kind: "ordered", provider: "app.source(g)", member: "rows", order: Rows.data, input: undefined },
		first === "whole" ? { kind: "whole" } : { kind: "pages", first },
		from,
		asked,
		{
			shown: (shown, change) => {
				told.push(change);
				// The window's rows are the source's, `Row`s.
				const next = { rows: shown.rows! as Row[], moreAfter: shown.moreAfter };
				if (change.kind === "ops") expect(applyImmutable(value as unknown as JsonValue, change.ops)).toEqual(next);
				value = next;
			},
			failed: (_window, { error }) => void failures.push(error),
			retired: () => void retired++,
			restarted: () => {},
		},
		context,
	);
	window.open();
	return {
		window,
		told,
		failures,
		counts,
		get value() {
			return value!;
		},
		get retired() {
			return retired;
		},
	};
}

describe("the first value", () => {
	it("is a first page, the end its last row, moreAfter exact", async () => {
		const w = await windowOn(new StubSource(rowsOf("abcdefg")), 3);
		expect(idsOf(w.value)).toBe("abc");
		expect(w.window.end).toEqual(endOf(Rows.data, row("c")));
		expect(w.value.moreAfter).toBe(true);
		const small = await windowOn(new StubSource(rowsOf("ab")), 3);
		expect(idsOf(small.value)).toBe("ab");
		expect(small.window.end).toBeUndefined();
		expect(small.value.moreAfter).toBe(false);
		// Exactly a page: no end (nothing behind it), as a named query's first run.
		const page = await windowOn(new StubSource(rowsOf("abc")), 3);
		expect(page.window.end).toBeUndefined();
	});

	it("opens through a kept end exactly, and a page for each request carried over", async () => {
		const source = new StubSource(rowsOf("abcdefgh"));
		const kept = await windowOn(source, 2, { kind: "end", end: endOf(Rows.data, row("d")) });
		expect(idsOf(kept.value)).toBe("abcd");
		// The row it was taken from gone: the end is a position, the rows through it shown.
		const gone = await windowOn(new StubSource(rowsOf("abcefgh")), 2, {
			kind: "end",
			end: endOf(Rows.data, row("d")),
		});
		expect(idsOf(gone.value)).toBe("abc");
		const asked = await windowOn(source, 2, { kind: "end", end: endOf(Rows.data, row("b")) }, 2);
		expect(idsOf(asked.value)).toBe("abcdef");
		expect(asked.window.took).toBe(2);
		// A kept end of nothing (it showed every row): every row.
		const all = await windowOn(source, 2, { kind: "end", end: undefined });
		expect(idsOf(all.value)).toBe("abcdefgh");
	});

	it("waits for a source with no rows yet, and is told its failure and its retirement", async () => {
		const waiting = await windowOn(new StubSource([], { kind: "none" }), 2);
		expect(waiting.told).toEqual([]);
		expect(waiting.window.current).toBe(false);
		const failed = await windowOn(new StubSource([], { kind: "failed", error: "down" }), 2);
		expect(failed.failures).toEqual(["down"]);
		const retired = await windowOn(new StubSource([], { kind: "retired" }), 2);
		expect(retired.retired).toBe(1);
		expect(retired.window.retired).toBe(true);
	});
});

describe("a change of the source", () => {
	it("clips splices to the window: rows in front and between join, behind the end they do not", async () => {
		const source = new StubSource(rowsOf("bdfhj"));
		const w = await windowOn(source, 3);
		expect(idsOf(w.value)).toBe("bdf");
		source.set([...source.rows, row("a"), row("e"), row("i")]);
		expect(idsOf(w.value)).toBe("abdef");
		expect(w.told.at(-1)).toEqual({
			kind: "ops",
			ops: [
				["p", ["rows"], 0, 0, [row("a")]],
				["p", ["rows"], 3, 0, [row("e")]],
			],
		});
	});

	it("takes a row out before the end, and one moving behind the end out", async () => {
		const source = new StubSource(rowsOf("abcdef"));
		const w = await windowOn(source, 3);
		source.set(rowsOf("acdef"));
		expect(idsOf(w.value)).toBe("ac");
		expect(w.value.moreAfter).toBe(true);
		const moved = { ...row("a"), name: "z" };
		source.set([moved, ...rowsOf("cdef")]);
		expect(idsOf(w.value)).toBe("c");
	});

	it("joins rows put in right at the end of the window that sort before its end", async () => {
		const source = new StubSource([row("a"), row("c"), row("e")]);
		const w = await windowOn(source, 2, { kind: "end", end: endOf(Rows.data, row("d")) });
		expect(idsOf(w.value)).toBe("ac");
		// "cc" sorts after c and before the end d, at the window's length: it joins.
		source.set([...source.rows, row("cc")]);
		expect(idsOf(w.value)).toBe("accc");
	});

	it("takes in a row put in where a removal across its end stopped: no unchanged row past the end separates it", async () => {
		const source = new StubSource(rowsOf("abcd"));
		const w = await windowOn(source, 2);
		expect(idsOf(w.value)).toBe("ab");
		// b and c out at 1, then aa in at 3 of the rows before (where c was, behind the window's rows), yet it sorts
		// before the end b; told as two splices (a source reads touching ones as one, the window takes either).
		const after = [row("a"), row("aa"), row("d")];
		source.tell(after, [
			{ at: 1, removed: 2, inserted: [] },
			{ at: 3, removed: 0, inserted: [row("aa")] },
		]);
		expect(idsOf(w.value)).toBe("aaa");
		expect(w.value.moreAfter).toBe(true);
	});

	it("walks on past a row put in beyond its end while a later splice still takes its rows out", async () => {
		const source = new StubSource(rowsOf("abcd"));
		const w = await windowOn(source, 3);
		// z in at 1 (past the end c), then b, c and d out: the window keeps a alone; told as two splices.
		const after = [row("a"), row("z")];
		source.tell(after, [
			{ at: 1, removed: 0, inserted: [row("z")] },
			{ at: 1, removed: 3, inserted: [] },
		]);
		expect(idsOf(w.value)).toBe("a");
		expect(w.value.moreAfter).toBe(true);
	});

	it("compares one row and stops at the next splice for a run put in at its end past it: the rest is past it too", async () => {
		const source = new StubSource(rowsOf("abz"));
		const w = await windowOn(source, 2);
		let reads = 0;
		const run = Array.from(
			{ length: 62 },
			(_, at) =>
				new Proxy(row(`c${String(at).padStart(3, "0")}`), {
					get(target, key, receiver) {
						if (key === "name") reads++;
						return Reflect.get(target, key, receiver);
					},
				}),
		);
		// Each row in as a splice of its own at 2 of the rows before, the window's length (a source would read them as
		// one; the window bounds its walk for any splices).
		const splices: SourceSplice[] = run.map((each) => ({ at: 2, removed: 0, inserted: [each] }));
		const [a, b, z] = source.rows;
		const after = [a!, b!, ...run, z!];
		let visits = 0;
		const counted = new Proxy(splices, {
			get(target, key) {
				if (typeof key === "string" && /^\d+$/.test(key)) visits++;
				return Reflect.get(target, key);
			},
		});
		source.tell(after, counted);
		expect(idsOf(w.value)).toBe("ab");
		expect(reads).toBe(1);
		// The first splice (its first row past the end), and the next, where the walk stops.
		expect(visits).toBeLessThanOrEqual(2);
	});

	it("sends a row of a key changed in its place as its own diff, nothing for equal rows", async () => {
		const source = new StubSource([row("a"), { id: "b", name: "b", hidden: false }, row("c")]);
		const w = await windowOn(source, 3);
		// Equal rows, new objects: `sortedSplices` puts the old ones back, nothing is sent.
		source.set(source.rows.map((each) => ({ ...each })));
		expect(w.told).toHaveLength(1);
		// Renamed but still between a and c: one row of its key out and in at its place, sent as its own diff.
		source.set([row("a"), { id: "b", name: "bb", hidden: false }, row("c")]);
		expect(w.told.at(-1)).toEqual({ kind: "ops", ops: [["a", ["rows", 1, "name"], "b"]] });
	});

	it("copies nothing and sends nothing for a change behind the window; only moreAfter flips", async () => {
		const source = new StubSource(rowsOf("abcd"));
		const w = await windowOn(source, 2);
		const rows = w.window.rows;
		const copied = w.counts()["chord.ordered.rows_copied"];
		source.set(rowsOf("abcde"));
		expect(w.window.rows).toBe(rows);
		expect(w.told).toHaveLength(1);
		expect(w.counts()["chord.ordered.rows_copied"]).toBe(copied);
		source.set(rowsOf("ab"));
		expect(w.window.rows).toBe(rows);
		expect(w.told.at(-1)).toEqual({ kind: "ops", ops: [["s", ["moreAfter"], false]] });
		expect(w.counts()["chord.ordered.rows_copied"]).toBe(copied);
	});

	it("walks a change's splices only up to the first one past its rows", async () => {
		const source = new StubSource(rowsOf("abcdefghijklmnopqrstuvwxyz"));
		const w = await windowOn(source, 2);
		const splices = Array.from({ length: 20 }, (_, at) => ({ at: 4 + at, removed: 1, inserted: [] }));
		let visits = 0;
		const counted = new Proxy(splices, {
			get(target, key) {
				if (typeof key === "string" && /^\d+$/.test(key)) visits++;
				return Reflect.get(target, key);
			},
		});
		w.window.sourceChanged(source.rows.slice(0, 6), counted);
		expect(visits).toBe(1);
	});

	it("copies the window once for a change inside it", async () => {
		const source = new StubSource(rowsOf("abcdefgh"));
		const w = await windowOn(source, 5);
		const copied = w.counts()["chord.ordered.rows_copied"]!;
		source.set([...source.rows, row("A"), row("Ba")]);
		expect(w.counts()["chord.ordered.rows_copied"]).toBe(copied + 7);
	});

	it("shows everything while it has no end: every row joins", async () => {
		const source = new StubSource(rowsOf("bd"));
		const w = await windowOn(source, 5);
		expect(w.window.end).toBeUndefined();
		source.set([...source.rows, row("z"), row("a")]);
		expect(idsOf(w.value)).toBe("abdz");
		expect(w.value.moreAfter).toBe(false);
	});

	it("takes any other ops whole from the new value: the rows through its end", async () => {
		const source = new StubSource(rowsOf("abcdef"));
		const w = await windowOn(source, 3);
		source.set(rowsOf("Aabcdef"), [["r", rowsOf("Aabcdef")]]);
		expect(w.told.at(-1)).toEqual({ kind: "whole" });
		expect(idsOf(w.value)).toBe("Aabc");
		// Splices out of order are taken whole too.
		const next = rowsOf("Aabcdefg");
		source.change(next, [
			["p", [], 7, 0, [row("g")]],
			["p", [], 0, 0, []],
		]);
		expect(w.told.at(-1)).toEqual({ kind: "whole" });
		expect(idsOf(w.value)).toBe("Aabc");
		// An in-row op.
		source.change(next, [["s", [1, "name"], "a"]]);
		expect(w.told.at(-1)).toEqual({ kind: "whole" });
	});

	it("is told a failure, and takes the next value whole", async () => {
		const source = new StubSource(rowsOf("abcdef"));
		const w = await windowOn(source, 2);
		w.window.sourceFailed("down");
		expect(w.failures).toEqual(["down"]);
		expect(w.window.current).toBe(false);
		w.window.ask();
		source.set(rowsOf("Xabcdef"));
		expect(w.told.at(-1)).toEqual({ kind: "whole" });
		// The kept end and the page asked while it was failed.
		expect(idsOf(w.value)).toBe("Xabcd");
		expect(w.window.took).toBe(1);
	});

	it("follows a random sequence of changes: its rows are always the source's through its end", async () => {
		let seed = 11;
		const random = () => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return seed / 2147483648;
		};
		const source = new StubSource(rowsOf("acegikmoqsuwy"));
		const w = await windowOn(source, 3);
		for (let round = 0; round < 300; round++) {
			if (random() < 0.15) w.window.ask();
			const next = source.rows
				.filter(() => random() > 0.15)
				.map((each) => (random() < 0.08 ? { ...each, name: `${each.name}${round}` } : each));
			for (let add = 0; add < 2; add++)
				next.push(row(`${String.fromCharCode(97 + Math.floor(random() * 26))}${round}.${add}`));
			source.set(next);
			const end = w.window.end;
			const through =
				end === undefined ? source.rows : source.rows.filter((each) => Rows.compare(each, rowOf(end)) <= 0);
			expect(idsOf(w.value)).toBe(idsOf({ rows: through }));
			expect(w.value.moreAfter).toBe(through.length < source.rows.length);
		}
	});

	it("follows a random sequence of changes told in split forms: each row out or in as its own splice", async () => {
		let seed = 23;
		const random = () => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return seed / 2147483648;
		};
		const source = new StubSource(rowsOf("acegikmoqsuwy"));
		const w = await windowOn(source, 3);
		for (let round = 0; round < 300; round++) {
			if (random() < 0.15) w.window.ask();
			const next = source.rows
				.filter(() => random() > 0.2)
				.map((each) => (random() < 0.08 ? { ...each, name: `${each.name}${round}` } : each));
			for (let add = 0; add < 3; add++)
				next.push(row(`${String.fromCharCode(97 + Math.floor(random() * 26))}${round}.${add}`));
			const after = sorted(next);
			const ops = splitForms(sortedSplices(source.rows, after, Rows), random);
			expect(applyImmutable(source.rows, ops)).toEqual(after);
			expect(ascendingSplices(ops, after)).toBeDefined();
			source.change(after, ops);
			const end = w.window.end;
			const through = end === undefined ? after : after.filter((each) => Rows.compare(each, rowOf(end)) <= 0);
			expect(idsOf(w.value)).toBe(idsOf({ rows: through }));
			expect(w.value.moreAfter).toBe(through.length < after.length);
		}
	});
});

describe("a whole list's window (ERNDL-1411)", () => {
	it("is every row from its first value, with no end, whatever pages were asked", async () => {
		const w = await windowOn(new StubSource(rowsOf("abcdefg")), "whole");
		expect([w.value, w.window.end]).toEqual([{ rows: rowsOf("abcdefg"), moreAfter: false }, undefined]);
		const asked = await windowOn(new StubSource(rowsOf("abcdefg")), "whole", { kind: "first" }, 2);
		expect([asked.value, asked.window.end]).toEqual([{ rows: rowsOf("abcdefg"), moreAfter: false }, undefined]);
	});

	it("takes every row a change brings, in front, between and behind, and a row taken out anywhere", async () => {
		const source = new StubSource(rowsOf("bdf"));
		const w = await windowOn(source, "whole");
		source.set([...source.rows, row("a"), row("c"), row("z")]);
		expect(w.value).toEqual({ rows: rowsOf("abcdfz"), moreAfter: false });
		source.set(source.rows.filter((each) => each.id !== "z"));
		expect(w.value).toEqual({ rows: rowsOf("abcdf"), moreAfter: false });
		expect(w.window.end).toBeUndefined();
	});

	it("takes every row of the value after a failure", async () => {
		const source = new StubSource(rowsOf("ab"));
		const w = await windowOn(source, "whole");
		w.window.sourceFailed("down");
		expect(w.failures).toEqual(["down"]);
		source.set(rowsOf("abcdefgh"));
		expect(w.value).toEqual({ rows: rowsOf("abcdefgh"), moreAfter: false });
	});
});

describe("more", () => {
	it("reads the next page from the source's rows now, the end moved or gone", async () => {
		const source = new StubSource(rowsOf("abcdefg"));
		const w = await windowOn(source, 3);
		w.window.ask();
		expect(idsOf(w.value)).toBe("abcdef");
		expect(w.told.at(-1)).toEqual({ kind: "ops", ops: [["p", ["rows"], 3, 0, rowsOf("def")]] });
		w.window.ask();
		expect(idsOf(w.value)).toBe("abcdefg");
		expect(w.window.end).toBeUndefined();
		expect(w.value.moreAfter).toBe(false);
		expect(w.window.took).toBe(2);
		// Showing everything now, a row behind joins.
		source.set([...source.rows, row("z")]);
		expect(idsOf(w.value)).toBe("abcdefgz");
	});

	it("lets the end go with no row behind it: the value stays, rows arriving later join", async () => {
		const source = new StubSource(rowsOf("abcd"));
		const w = await windowOn(source, 2, { kind: "end", end: endOf(Rows.data, row("z")) });
		expect(w.value.moreAfter).toBe(false);
		const told = w.told.length;
		w.window.ask();
		expect(w.told).toHaveLength(told);
		expect(w.window.end).toBeUndefined();
		source.set([...source.rows, row("zz")]);
		expect(idsOf(w.value)).toBe("abcdzz");
	});

	it("reads every page asked before its first value with one copy, and serves requests past the source's end", async () => {
		const source = new StubSource([], { kind: "none" });
		const w = await windowOn(source, 2);
		for (let ask = 0; ask < 10; ask++) w.window.ask();
		source.rows = rowsOf("abcdefghijklmnopqrstuvwxyz");
		w.window.sourceChanged(source.rows, undefined);
		expect(w.window.rows).toHaveLength(22);
		expect(w.counts()["chord.ordered.rows_copied"]).toBe(22);
		expect(w.window.took).toBe(10);
		// Past the source's end: every request served, the end gone, one copy still.
		const short = new StubSource([], { kind: "none" });
		const all = await windowOn(short, 2);
		for (let ask = 0; ask < 10; ask++) all.window.ask();
		short.rows = rowsOf("abcde");
		all.window.sourceChanged(short.rows, undefined);
		expect([idsOf(all.value), all.value.moreAfter, all.window.end, all.window.took]).toEqual([
			"abcde",
			false,
			undefined,
			10,
		]);
		expect(all.counts()["chord.ordered.rows_copied"]).toBe(5);
	});

	it("knows its kept end before its first value, so a request kept while it failed is read behind it", async () => {
		const end = endOf(Rows.data, row("d"));
		const source = new StubSource([], { kind: "failed", error: "down" });
		const w = await windowOn(source, 2, { kind: "end", end });
		expect(w.window.end).toEqual(end);
		w.window.ask();
		source.rows = rowsOf("abcdefgh");
		w.window.sourceChanged(source.rows, undefined);
		expect(idsOf(w.value)).toBe("abcdef");
	});

	it("waits for the first value when asked before it", async () => {
		const source = new StubSource([], { kind: "none" });
		const w = await windowOn(source, 2);
		w.window.ask();
		source.start = { kind: "rows", rows: rowsOf("abcdef") };
		source.rows = rowsOf("abcdef");
		w.window.sourceChanged(source.rows, undefined);
		expect(idsOf(w.value)).toBe("abcd");
		expect(w.window.took).toBe(1);
	});
});

describe("a new input (ERNDL-1399)", () => {
	it("starts again as a first page of the new read: no rows, no end, the pages asked meanwhile read with it", async () => {
		const source = new StubSource(rowsOf("abcdefgh"));
		const w = await windowOn(source, 2, { kind: "end", end: endOf(Rows.data, row("f")) });
		expect(idsOf(w.value)).toBe("abcdef");
		const read = { ...w.window.read, input: {} };
		w.window.restart(read, 0);
		expect([w.window.read, w.window.rows, w.window.end, w.window.opening, w.window.current]).toEqual([
			read,
			undefined,
			undefined,
			true,
			false,
		]);
		w.window.ask();
		source.rows = rowsOf("stuvwxyz");
		w.window.sourceChanged(source.rows, undefined);
		expect([idsOf(w.value), w.value.moreAfter, w.window.took, w.told.at(-1)]).toEqual([
			"stuv",
			true,
			1,
			{ kind: "whole" },
		]);
	});

	it("starts again after a failure with no failure of its own: the new input's first value is its value", async () => {
		const source = new StubSource(rowsOf("abcd"));
		const w = await windowOn(source, 2);
		w.window.sourceFailed("down");
		expect(w.window.opening).toBe(false);
		w.window.restart({ ...w.window.read, input: {} }, 0);
		expect(w.window.opening).toBe(true);
		w.window.sourceChanged(rowsOf("xyz"), undefined);
		expect([idsOf(w.value), w.window.current]).toEqual(["xy", true]);
	});
});

describe("closing", () => {
	it("lets its source go of it", async () => {
		const source = new StubSource(rowsOf("ab"));
		const w = await windowOn(source, 2);
		w.window.close();
		expect(source.closed).toBe(1);
	});
});

describe("cost: the splices a window visits, of a change a real source read", () => {
	const run = Array.from({ length: 62 }, (_, at) => row(`c${String(at).padStart(3, "0")}`));

	/**
	 * Ten windows showing a first page of 2 over a real source of `before`; the change to `after` by `ops`. What the
	 * windows show then, and how many splices they visited in all (each window's walk counted on what it was told).
	 */
	async function visited(before: Row[], after: Row[], ops: Op[]) {
		expect(applyImmutable(before, ops)).toEqual(after);
		const runtime = new Runtime(before);
		const { context } = await metered();
		const owner = { label: "app.source", context, metrics: chordMetrics(undefined), report: () => {} };
		const source = new OrderedSource(fixed(runtime.attach), { ...owner, batch: new Batch(() => {}, undefined) });
		let visits = 0;
		const windows: OrderedWindow[] = [];
		for (let at = 0; at < 10; at++) {
			// The window reads the source through a listener counting the splices it reads.
			const counting = {
				open: (window: RowsListener) =>
					source.open({
						sourceChanged: (rows, splices) =>
							window.sourceChanged(
								rows,
								splices &&
									new Proxy(splices, {
										get(target, key) {
											if (typeof key === "string" && /^\d+$/.test(key)) visits++;
											return Reflect.get(target, key);
										},
									}),
							),
						sourceFailed: (error) => window.sourceFailed(error),
						sourceRetired: () => window.sourceRetired(),
						sourceRestarted: () => window.sourceRestarted(),
					}),
				get rows() {
					return source.rows;
				},
			};
			const window = new OrderedWindow(
				counting as unknown as OrderedSource,
				{ kind: "ordered", provider: "app.source(g)", member: "rows", order: Rows.data, input: undefined },
				{ kind: "pages", first: 2 },
				{ kind: "first" },
				0,
				{ shown: () => {}, failed: () => {}, retired: () => {}, restarted: () => {} },
				context,
			);
			window.open();
			windows.push(window);
		}
		await flushed();
		runtime.change(after, ops);
		await flushed();
		const shown = windows.map((window) => idsOf({ rows: window.rows as Row[] }));
		source.detach();
		return { shown, visits };
	}

	it("visits one splice per window for a run of rows taken out one by one behind every window", async () => {
		const ops: Op[] = run.map(() => ["p", [], 2, 1, []]);
		const { shown, visits } = await visited([row("a"), row("b"), ...run, row("z")], rowsOf("abz"), ops);
		expect(new Set(shown)).toEqual(new Set(["ab"]));
		expect(visits).toBeLessThanOrEqual(10);
	});

	it("visits no splice for ops that change nothing", async () => {
		const ops: Op[] = run.map(() => ["p", [], 1, 0, []]);
		const { shown, visits } = await visited(rowsOf("abz"), rowsOf("abz"), ops);
		expect(new Set(shown)).toEqual(new Set(["ab"]));
		expect(visits).toBe(0);
	});

	it("visits the splices that reach a window and one more for rows put in past its end before one taken out", async () => {
		// Each c in after a (past the end b), then b out: every window shows a alone.
		const ops: Op[] = [...run.map((each, at): Op => ["p", [], 1 + at, 0, [each]]), ["p", [], 63, 1, []]];
		const { shown, visits } = await visited(rowsOf("abz"), [row("a"), ...run, row("z")], ops);
		expect(new Set(shown)).toEqual(new Set(["a"]));
		expect(visits).toBeLessThanOrEqual(2 * 10);
	});
});

/** A row at an end's position (the end's values: hidden, name, id). */
function rowOf(end: readonly unknown[]): Row {
	return { hidden: end[0] as boolean, name: end[1] as string, id: end[2] as string };
}

/**
 * `ops` (top-level splices in ascending order) told in other legal forms, at random: each splice whole, its rows taken
 * out one by one and then put in one by one, or its rows put in and then those it takes out.
 */
function splitForms(ops: readonly Op[], random: () => number): Op[] {
	const split: Op[] = [];
	for (const op of ops) {
		const [, , at, removed, inserted] = op as ["p", [], number, number, JsonValue[]];
		const form = random();
		if (form < 0.4) {
			for (let out = 0; out < removed; out++) split.push(["p", [], at, 1, []]);
			for (const [put, each] of inserted.entries()) split.push(["p", [], at + put, 0, [each]]);
		} else if (form < 0.7) {
			if (inserted.length > 0) split.push(["p", [], at, 0, inserted]);
			if (removed > 0) split.push(["p", [], at + inserted.length, removed, []]);
		} else {
			split.push(op);
		}
	}
	return split;
}

describe("projections of a source over the owner's values (ERNDL-1381)", () => {
	it("are made only for the records a window shows, the first past its end and a search's probes", async () => {
		const w = await projectedWorld(3);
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
		const w = await projectedWorld(3);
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
		const w = await projectedWorld(3);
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
		const w = await projectedWorld(3);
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

	it("count each projection as it is made: a page that fails on its second row counts both", async () => {
		const w = await projectedWorld(3);
		for (const id of "abcdefg") w.records.put({ id, name: id });
		const screen = await following(await w.host.get(Screen, { view: "v", group: "records" }, context), "list");
		await flushed();
		const made = { before: w.records.calls, counted: w.projected() };
		w.records.refused.add("e");
		await expect(screen.more(context)).rejects.toThrow(/no row for e/);
		expect([w.records.calls - made.before, w.projected() - made.counted]).toEqual([2, 2]);
		await w.host.close(context);
	});

	it("shows a first page once it heals when its first page's projection threw", async () => {
		const records = new Records();
		for (const id of "bdfh") records.put({ id, name: id });
		records.refused.add("d");
		const batch = new Batch(() => {}, undefined);
		const owner = { label: "app.source", context, metrics: chordMetrics(undefined), report: () => {}, batch };
		const source = new OrderedSource(
			fixed(records.attach as FollowAttach<unknown[]>),
			owner,
			records.project as Projection,
		);
		const read = {
			kind: "ordered",
			provider: "app.source(g)",
			member: "rows",
			order: Rows.data,
			input: undefined,
		} as const;
		const failures: string[] = [];
		const failed = (_window: OrderedWindow, { error }: WindowFailure) => void failures.push((error as Error).message);
		const window = new OrderedWindow(
			source,
			read,
			{ kind: "pages", first: 2 },
			{ kind: "first" },
			0,
			{ shown() {}, failed, retired() {}, restarted() {} },
			context,
		);
		batch.within(() => window.open(), context);
		await flushed();
		expect([failures, window.rows]).toEqual([["no row for d"], undefined]);
		records.refused.delete("d");
		records.put({ id: "a", name: "a" });
		expect([idsOf({ rows: window.rows as Row[] }), window.moreAfter]).toEqual(["ab", true]);
		source.detach();
	});
});
