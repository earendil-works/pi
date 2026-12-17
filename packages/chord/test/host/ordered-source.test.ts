// Ordered sources (`self.ordered`, `ordered-source.ts`; ERNDL-1317, D232 4): attached while a window reads them and a
// microtask after the last one went no more; calls applied inside a running batch or in one of their own; a failure
// told to the windows (reported once per episode) and healed by the next value; an attachment that fails attached
// again after follow-over's backoff; a runtime's end; the attempt's end; a change's ops read once as splices; neither a
// pending settlement nor a kept observer holds a source let go of. A source over the owner's values (`project`,
// ERNDL-1381) applies every call at once, read against the array and the projections as they are at that call. A
// source over a changing input (ERNDL-1399) attaches for the value its writable holds, and starts again at each new
// one.

import { describe, expect, it, vi } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { applyImmutable, type Op } from "../../src/delta/index.ts";
import type {
	FollowAttach,
	FollowAttachment,
	FollowObserver,
	OrderedValueAttach,
	OrderedValueObserver,
	OrderedValueOp,
} from "../../src/host/index.ts";
import { createHost, defineFacet, type HostError } from "../../src/host/index.ts";
import {
	ascendingSplices,
	type OrderedOwner,
	OrderedSource,
	type RowsListener,
	type SourceSplice,
} from "../../src/host/ordered-source.ts";
import { OrderedWindow } from "../../src/host/ordered-window.ts";
import type { JsonValue } from "../../src/json.ts";
import { Batch, WritableSource } from "../../src/state/internal.ts";
import { chordMetrics } from "../../src/telemetry.ts";
import { expectCollected, fakeTimers, flushed, following, metered } from "../support.ts";
import {
	fixed,
	idsOf,
	type Row,
	Rows,
	Runtime,
	row,
	rowsOf,
	Screen,
	Source,
	screenPlugin,
	slicesOf,
} from "./fixtures/ordered.ts";
import { projectedPlugins, Records } from "./fixtures/records.ts";

/** What a window was told, in order. */
type Told =
	| { kind: "rows"; ids: string; splices: readonly SourceSplice[] | undefined }
	| { kind: "failed"; error: unknown }
	| { kind: "retired" }
	| { kind: "restarted" };

/** A window recording what it is told, and whether each call came inside a batch. */
function listener(batch: Batch): RowsListener & { readonly told: Told[]; readonly outside: number } {
	const told: Told[] = [];
	let outside = 0;
	const check = () => {
		if (!batch.running) outside++;
	};
	return {
		told,
		get outside() {
			return outside;
		},
		sourceChanged: (rows, splices) => {
			check();
			told.push({ kind: "rows", ids: idsOf({ rows: rows as never }), splices });
		},
		sourceFailed: (error) => {
			check();
			told.push({ kind: "failed", error });
		},
		sourceRetired: () => void told.push({ kind: "retired" }),
		sourceRestarted: () => {
			check();
			told.push({ kind: "restarted" });
		},
	};
}

/** A source over `runtime` with its own batch and metrics, and what it reported. */
async function sourceOver(runtime: Runtime) {
	const { context: counting, counts } = await metered();
	const batch = new Batch(() => {}, undefined);
	const reports: unknown[] = [];
	const owner: OrderedOwner = {
		label: "app.source",
		context,
		metrics: chordMetrics(counting.telemetry.metrics),
		batch,
		report: (error) => void reports.push(error),
	};
	const source = new OrderedSource(fixed(runtime.attach as unknown as FollowAttach<JsonValue[]>), owner);
	return { source, batch, reports, counts };
}

/** An owner reporting nothing, counting nowhere. */
function quietOwner(batch: Batch): OrderedOwner {
	return { label: "app.early", context, metrics: chordMetrics(undefined), batch, report: () => {} };
}

describe("a change's ops read as splices (ascendingSplices)", () => {
	const run = Array.from({ length: 62 }, (_, at) => row(`c${String(at).padStart(3, "0")}`));

	it("reads splices that touch as one: a run of single-row removals is one splice", () => {
		const before = [row("a"), row("b"), ...run, row("z")];
		const ops: Op[] = run.map(() => ["p", [], 2, 1, []]);
		expect(applyImmutable(before, ops)).toEqual(rowsOf("abz"));
		expect(ascendingSplices(ops, rowsOf("abz"))).toEqual([{ at: 2, removed: 62, inserted: [] }]);
	});

	it("drops splices that change nothing", () => {
		const ops: Op[] = run.map(() => ["p", [], 1, 0, []]);
		expect(ascendingSplices(ops, rowsOf("abz"))).toEqual([]);
	});

	it("takes the rows of a run several ops put in as one slice of the new rows, an op's own array when one did", () => {
		// Each c in after a, then b out: one splice of the rows before, at 1.
		const after = [row("a"), ...run, row("z")];
		const ops: Op[] = [...run.map((each, at): Op => ["p", [], 1 + at, 0, [each]]), ["p", [], 63, 1, []]];
		expect(applyImmutable(rowsOf("abz"), ops)).toEqual(after);
		const [splice, ...others] = ascendingSplices(ops, after)!;
		expect(others).toEqual([]);
		expect(splice).toEqual({ at: 1, removed: 1, inserted: run });
		const inserted = [row("aa")];
		const [one] = ascendingSplices([["p", [], 1, 1, inserted]], [row("a"), row("aa"), row("z")])!;
		expect(one!.inserted).toBe(inserted);
	});

	it("keeps splices with an unchanged row between them apart, and reads anything else as no splices", () => {
		const ops: Op[] = [
			["p", [], 1, 1, []],
			["p", [], 2, 0, [row("y")]],
		];
		expect(ascendingSplices(ops, rowsOf("acyz"))).toEqual([
			{ at: 1, removed: 1, inserted: [] },
			{ at: 3, removed: 0, inserted: [row("y")] },
		]);
		expect(
			ascendingSplices(
				[
					["p", [], 2, 0, []],
					["p", [], 1, 0, [row("b")]],
				],
				rowsOf("abz"),
			),
		).toBeUndefined();
		expect(ascendingSplices([["s", [0, "name"], "A"]], rowsOf("abz"))).toBeUndefined();
	});

	it("copies nothing for a change that falls back to whole rows after a run several ops brought", () => {
		const before = rowsOf("abyz");
		const inserted = Array.from({ length: 64 }, (_, at) => row(`c${String(at).padStart(3, "0")}`));
		// Two ops' rows touching (one run), a splice apart, then an in-row op: the change is no splices.
		const ops: Op[] = [
			["p", [], 2, 0, inserted.slice(0, 32)],
			["p", [], 34, 0, inserted.slice(32)],
			["p", [], 67, 1, rowsOf("z")],
			["s", [0, "name"], "A"],
		];
		const after = applyImmutable(before, ops) as Row[];
		const { rows: counted, slices } = slicesOf(after);
		expect(ascendingSplices(ops, counted)).toBeUndefined();
		expect(slices).toEqual([]);
		// Without the in-row op the run is read, one slice of the new rows.
		const spliced = applyImmutable(before, ops.slice(0, 3)) as Row[];
		const [run] = ascendingSplices(ops.slice(0, 3), spliced)!;
		expect(run!.inserted).toEqual(inserted);
	});
});

describe("demand", () => {
	it("attaches for its first window, shares it with the next, and its rows reach each window whole", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch, counts } = await sourceOver(runtime);
		expect(runtime.attaches).toBe(0);
		const one = listener(batch);
		expect(source.open(one)).toEqual({ kind: "none" });
		await flushed();
		expect(one.told).toEqual([{ kind: "rows", ids: "abc", splices: undefined }]);
		expect(one.outside).toBe(0);
		const two = listener(batch);
		expect(source.open(two)).toEqual({ kind: "rows", rows: runtime.rows });
		expect(runtime.attaches).toBe(1);
		expect(counts()["chord.ordered.attaches"]).toBe(1);
	});

	it("detaches a microtask after its last window closed, keeping nothing; a close and an open in one turn keep it", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		source.close(one);
		source.open(one);
		await flushed();
		expect(runtime.detaches).toBe(0);
		source.close(one);
		await flushed();
		expect(runtime.detaches).toBe(1);
		expect(source.rows).toBeUndefined();
		// Read again: attached anew.
		source.open(one);
		await flushed();
		expect(runtime.attaches).toBe(2);
	});

	it("attaches nothing for a window opened and closed in one turn (no demand left when the attach would start)", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch, counts } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		source.close(one);
		await flushed();
		expect(runtime.attaches).toBe(0);
		expect(counts()["chord.ordered.attaches"]).toBeUndefined();
		// Read again: the source attaches as for a first window.
		source.open(one);
		await flushed();
		expect(runtime.attaches).toBe(1);
	});

	it("attaches for a window opened after a start it skipped for no demand: the skipped start leaves it idle", async () => {
		const runtime = new Runtime(rowsOf("ab"));
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		const two = listener(batch);
		source.open(one);
		// The skipped start runs first, then this open, then the check the close queued (a window reads it again).
		queueMicrotask(() => source.open(two));
		source.close(one);
		await flushed();
		expect(runtime.attaches).toBe(1);
		expect(idsOf({ rows: source.rows as never })).toBe("ab");
		expect(two.told).toEqual([{ kind: "rows", ids: "ab", splices: undefined }]);
		source.detach();
	});

	it("drops an attachment that resolves after its last window went, detaching it", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const gate = Promise.withResolvers<void>();
		runtime.gate = gate.promise;
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		// The attach started (its runtime was asked), then the last window goes before it resolved.
		expect(runtime.attaches).toBe(1);
		source.close(one);
		await flushed();
		gate.resolve();
		await flushed();
		expect(runtime.detaches).toBe(1);
		expect(one.told).toEqual([]);
	});
});

describe("calls", () => {
	it("applies a call inside a running batch there, one outside in a batch of its own", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		const ops = runtime.set(rowsOf("abcd"));
		expect(one.told).toHaveLength(1);
		await flushed();
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abcd", splices: ascendingSplices(ops, runtime.rows) });
		batch.commit(() => runtime.set(rowsOf("abcde")), context);
		expect(one.told.at(-1)).toMatchObject({ kind: "rows", ids: "abcde" });
		expect(one.outside).toBe(0);
	});

	it("keeps only the last call made before its attachment resolved: its rows are the first value", async () => {
		const batch = new Batch(() => {}, undefined);
		const attach: FollowAttach<JsonValue[]> = async (observer) => {
			observer.advance({ kind: "value", value: rowsOf("ab"), ops: [], retired: false }, context);
			observer.advance({ kind: "value", value: rowsOf("abcd"), ops: [], retired: false }, context);
			return { value: rowsOf("abc"), detach: () => {} };
		};
		const early = new OrderedSource(fixed(attach), quietOwner(batch));
		const one = listener(batch);
		early.open(one);
		await flushed();
		expect(one.told).toEqual([{ kind: "rows", ids: "abcd", splices: undefined }]);
	});

	it("keeps an attachment whose last call before it resolved failed: a failed member its next value heals", async () => {
		const batch = new Batch(() => {}, undefined);
		let active: FollowObserver<unknown> | undefined;
		let detaches = 0;
		const attach: FollowAttach<JsonValue[]> = async (observer) => {
			active = observer;
			observer.advance({ kind: "failed", error: "broke" }, context);
			return { value: rowsOf("abc"), detach: () => void detaches++ };
		};
		const early = new OrderedSource(fixed(attach), quietOwner(batch));
		const one = listener(batch);
		early.open(one);
		await flushed();
		expect(one.told).toEqual([{ kind: "failed", error: "broke" }]);
		expect(early.rows).toBeUndefined();
		const rows = rowsOf("ab");
		active!.advance({ kind: "value", value: rows, ops: [["r", rows]], retired: false }, context);
		await flushed();
		expect({ detaches, rows: early.rows }).toEqual({ detaches: 0, rows });
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "ab", splices: undefined });
		early.detach();
	});

	it("fails as it attaches when its runtime ended the observer failed before it resolved: attached again later", async () => {
		const batch = new Batch(() => {}, undefined);
		let detaches = 0;
		const attach: FollowAttach<JsonValue[]> = async (observer) => {
			observer.end({ kind: "failed", error: "lost" });
			return { value: rowsOf("abc"), detach: () => void detaches++ };
		};
		const early = new OrderedSource(fixed(attach), quietOwner(batch));
		const one = listener(batch);
		early.open(one);
		await flushed();
		expect(one.told).toEqual([{ kind: "failed", error: "lost" }]);
		expect(detaches).toBe(1);
		early.detach();
	});

	it("lets go of the last call before its attachment once the attachment resolved (the rows it held collected)", async () => {
		const batch = new Batch(() => {}, undefined);
		let early: WeakRef<object> | undefined;
		let active: FollowObserver<unknown> | undefined;
		const attach: FollowAttach<JsonValue[]> = async (observer) => {
			const rows = rowsOf("abc");
			early = new WeakRef(rows);
			active = observer;
			observer.advance({ kind: "value", value: rows, ops: [], retired: false }, context);
			return { value: [], detach: () => {} };
		};
		const source = new OrderedSource(fixed(attach), quietOwner(batch));
		source.open(listener(batch));
		await flushed();
		const now = rowsOf("def");
		active!.advance({ kind: "value", value: now, ops: [["r", now]], retired: false }, context);
		await flushed();
		expect(source.rows).toBe(now);
		await expectCollected(early!);
		source.detach();
	});

	it("lets go of the calls of an attachment still pending once no window reads it (the rows they held collected)", async () => {
		const batch = new Batch(() => {}, undefined);
		const gate = Promise.withResolvers<{ value: JsonValue[]; detach: () => void }>();
		let early: WeakRef<object> | undefined;
		const attach: FollowAttach<JsonValue[]> = (observer) => {
			const rows = rowsOf("abcd");
			early = new WeakRef(rows);
			observer.advance({ kind: "value", value: rows, ops: [], retired: false }, context);
			return gate.promise;
		};
		const source = new OrderedSource(fixed(attach), quietOwner(batch));
		const one = listener(batch);
		source.open(one);
		await flushed();
		source.close(one);
		await flushed();
		// The attachment has not resolved: its continuation holds its token, which holds no call any more.
		await expectCollected(early!);
		let detached = 0;
		gate.resolve({ value: [], detach: () => void detached++ });
		await flushed();
		expect(detached).toBe(1);
		source.detach();
	});

	it("lets go of the calls of an attachment that rejected (the rows they held collected)", async () => {
		const batch = new Batch(() => {}, undefined);
		const gate = Promise.withResolvers<{ value: JsonValue[]; detach: () => void }>();
		let early: WeakRef<object> | undefined;
		let token: object | undefined;
		const attach: FollowAttach<JsonValue[]> = (observer) => {
			const rows = rowsOf("abcd");
			early = new WeakRef(rows);
			token = observer;
			observer.advance({ kind: "value", value: rows, ops: [], retired: false }, context);
			return gate.promise;
		};
		const source = new OrderedSource(fixed(attach), quietOwner(batch));
		source.open(listener(batch));
		await flushed();
		gate.reject(new Error("down"));
		await flushed();
		// The rejected attachment's observer is still held here (a runtime may keep it): its token holds no call.
		expect(token).toBeDefined();
		await expectCollected(early!);
		source.detach();
	});

	it("ignores the calls of an observer it let go of", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		const [old] = runtime.attached;
		source.close(one);
		await flushed();
		source.open(one);
		await flushed();
		old!.observer.advance({ kind: "value", value: rowsOf("x"), ops: [["r", rowsOf("x")]], retired: false }, context);
		await flushed();
		expect(one.told.every((each) => each.kind !== "rows" || each.ids !== "x")).toBe(true);
	});
});

describe("failures", () => {
	fakeTimers();

	it("tells a failed call to its windows, reports it once per episode, and takes the next value whole", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch, reports } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		runtime.fail("down");
		runtime.fail("still down");
		await flushed();
		expect(one.told.slice(1)).toEqual([
			{ kind: "failed", error: "down" },
			{ kind: "failed", error: "still down" },
		]);
		expect(reports).toEqual(["down"]);
		expect(source.rows).toBeUndefined();
		runtime.set(rowsOf("abcd"));
		await flushed();
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abcd", splices: undefined });
		runtime.fail("again");
		await flushed();
		expect(reports).toEqual(["down", "again"]);
	});

	it("keeps every failure of an episode with its stack as text: the code that made one is collected (hot swap)", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch, reports } = await sourceOver(runtime);
		const quiet = listener(batch);
		source.open({ ...quiet, sourceFailed: () => {} });
		await flushed();
		runtime.fail(new Error("down"));
		// The episode's second failure, reported no more: kept as the source's failure until its next value.
		const code = (() => {
			const token = { message: "still down" };
			const fail = (): Error => new Error(token.message);
			runtime.fail(fail());
			return new WeakRef(token);
		})();
		await flushed();
		expect(reports).toHaveLength(1);
		await expectCollected(code);
		expect(source.rows).toBeUndefined();
	});

	it("attaches again after follow-over's backoff when its attachment rejects or answers undefined", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		runtime.refuse = "reject";
		const { source, batch, reports, counts } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		expect(one.told).toEqual([{ kind: "failed", error: new Error("the index is down") }]);
		runtime.refuse = "absent";
		await vi.advanceTimersByTimeAsync(1_000);
		expect(runtime.attaches).toBe(2);
		await flushed();
		// Its failure episode goes on: one report.
		expect(reports).toHaveLength(1);
		runtime.refuse = "no";
		await vi.advanceTimersByTimeAsync(1_999);
		expect(runtime.attaches).toBe(2);
		await vi.advanceTimersByTimeAsync(1);
		await flushed();
		expect(runtime.attaches).toBe(3);
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abc", splices: undefined });
		expect(counts()["chord.ordered.attaches"]).toBe(3);
	});

	it("fails an attach that throws at its call as one that rejects: reported once, attached again after the backoff", async () => {
		const batch = new Batch(() => {}, undefined);
		const reports: unknown[] = [];
		let starts = 0;
		const attach: FollowAttach<JsonValue[]> = () => {
			starts++;
			if (starts === 1) throw new Error("index unavailable");
			return Promise.resolve({ value: rowsOf("ab"), detach: () => {} });
		};
		const source = new OrderedSource(fixed(attach), {
			...quietOwner(batch),
			report: (error) => void reports.push(error),
		});
		const one = listener(batch);
		source.open(one);
		await flushed();
		expect(reports).toEqual([new Error("index unavailable")]);
		expect(one.told).toEqual([{ kind: "failed", error: new Error("index unavailable") }]);
		await vi.advanceTimersByTimeAsync(1_000);
		await flushed();
		expect(starts).toBe(2);
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "ab", splices: undefined });
		source.detach();
	});

	it("attaches again after its runtime ended it failed; ended for good, its rows stay", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		runtime.end({ kind: "failed", error: "lost" });
		await flushed();
		expect(one.told.at(-1)).toEqual({ kind: "failed", error: "lost" });
		expect(runtime.detaches).toBe(1);
		await vi.advanceTimersByTimeAsync(1_000);
		await flushed();
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abc", splices: undefined });
		runtime.end({ kind: "ended" });
		runtime.set(rowsOf("x"));
		await flushed();
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abc", splices: undefined });
		expect(idsOf({ rows: source.rows as never })).toBe("abc");
	});

	it("waits for nothing once no window reads it: a pending retry goes with the last window", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		runtime.refuse = "reject";
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		source.close(one);
		await flushed();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(runtime.attaches).toBe(1);
	});
});

/**
 * A source over a writable input, each input's rows a runtime of `byInput` (its attaches and detaches recorded in
 * `log`), with its own batch, metrics and reports.
 */
async function sourceOverInput(byInput: Record<string, Runtime>) {
	const { context: counting, counts } = await metered();
	const batch = new Batch(() => {}, undefined);
	const reports: unknown[] = [];
	const log: string[] = [];
	const input = new WritableSource<unknown>("", { context, assertUsable: () => {} }, batch);
	const attach = async (words: unknown, observer: FollowObserver<unknown>, ctx: Context) => {
		log.push(`attach ${words}`);
		const attached = await byInput[words as string]!.attach(observer, ctx);
		return (
			attached && {
				value: attached.value,
				detach: () => {
					log.push(`detach ${words}`);
					attached.detach();
				},
			}
		);
	};
	const owner: OrderedOwner = {
		label: "app.source",
		context,
		metrics: chordMetrics(counting.telemetry.metrics),
		batch,
		report: (error) => void reports.push(error),
	};
	const source = new OrderedSource({ kind: "over", over: input, attach }, owner);
	const set = (words: string) => input.set(words);
	return { source, batch, reports, counts, log, input, set };
}

describe("over a changing input (ERNDL-1399)", () => {
	fakeTimers();

	it("lets go of the attachment, tells its windows they start again, and attaches the new input after the detach", async () => {
		const byInput = { "": new Runtime(rowsOf("abc")), x: new Runtime(rowsOf("xyz")) };
		const s = await sourceOverInput(byInput);
		const one = listener(s.batch);
		s.source.open(one);
		await flushed();
		const key = s.source.inputKey;
		s.set("x");
		expect(one.told).toHaveLength(1);
		await flushed();
		expect(one.told).toEqual([
			{ kind: "rows", ids: "abc", splices: undefined },
			{ kind: "restarted" },
			{ kind: "rows", ids: "xyz", splices: undefined },
		]);
		expect([one.outside, s.log]).toEqual([0, ["attach ", "detach ", "attach x"]]);
		// Another input, another identity in the lists' reads (a token, not the value).
		expect(s.source.inputKey).not.toBe(key);
		expect(s.counts()["chord.ordered.attaches"]).toBe(2);
		s.source.detach();
	});

	it("holds nothing of the input before while the new one attaches: a window opening then waits for it", async () => {
		const byInput = { "": new Runtime(rowsOf("abc")), x: new Runtime(rowsOf("xyz")) };
		const gate = Promise.withResolvers<void>();
		byInput.x.gate = gate.promise;
		const s = await sourceOverInput(byInput);
		s.source.open(listener(s.batch));
		await flushed();
		s.set("x");
		await flushed();
		expect([s.source.rows, s.source.open(listener(s.batch))]).toEqual([undefined, { kind: "none" }]);
		gate.resolve();
		await flushed();
		expect(idsOf({ rows: s.source.rows as never })).toBe("xyz");
		s.source.detach();
	});

	it("attaches nothing for a new input while no window reads it; the next window attaches the input then", async () => {
		const byInput = { "": new Runtime(rowsOf("abc")), x: new Runtime(rowsOf("xyz")) };
		const s = await sourceOverInput(byInput);
		s.set("x");
		await flushed();
		expect(s.log).toEqual([]);
		const one = listener(s.batch);
		s.source.open(one);
		await flushed();
		expect([s.log, one.told]).toEqual([["attach x"], [{ kind: "rows", ids: "xyz", splices: undefined }]]);
		s.source.detach();
	});

	it("counts no call of the attachment made in the batch that changed the input, nor its end", async () => {
		const byInput = { "": new Runtime(rowsOf("abc")), x: new Runtime(rowsOf("xyz")) };
		const s = await sourceOverInput(byInput);
		const one = listener(s.batch);
		s.source.open(one);
		await flushed();
		s.batch.commit(() => {
			s.set("x");
			byInput[""].set(rowsOf("abcd"));
			byInput[""].end({ kind: "failed", error: "late" });
		}, context);
		await flushed();
		expect(one.told.map((each) => (each.kind === "rows" ? each.ids : each.kind))).toEqual([
			"abc",
			"restarted",
			"xyz",
		]);
		expect(s.reports).toEqual([]);
		s.source.detach();
	});

	it("changes nothing for an input set and set back in one batch", async () => {
		const byInput = { "": new Runtime(rowsOf("abc")), x: new Runtime(rowsOf("xyz")) };
		const s = await sourceOverInput(byInput);
		const one = listener(s.batch);
		s.source.open(one);
		await flushed();
		s.batch.commit(() => {
			s.set("x");
			s.set("");
		}, context);
		await flushed();
		expect([one.told.length, s.log]).toEqual([1, ["attach "]]);
		s.source.detach();
	});

	it("detaches an attachment overtaken while it attached once it resolves, and drops one that rejects", async () => {
		const byInput = {
			"": new Runtime(rowsOf("abc")),
			x: new Runtime(rowsOf("xyz")),
			y: new Runtime(rowsOf("mno")),
			z: new Runtime(rowsOf("pqr")),
		};
		const [x, y] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		byInput.x.gate = x.promise;
		byInput.y.gate = y.promise;
		byInput.y.refuse = "reject";
		const s = await sourceOverInput(byInput);
		const one = listener(s.batch);
		s.source.open(one);
		await flushed();
		s.set("x");
		await flushed();
		s.set("y");
		await flushed();
		s.set("z");
		await flushed();
		x.resolve();
		y.resolve();
		await flushed();
		expect(one.told.filter((each) => each.kind !== "restarted")).toEqual([
			{ kind: "rows", ids: "abc", splices: undefined },
			{ kind: "rows", ids: "pqr", splices: undefined },
		]);
		expect([byInput.x.detaches, s.reports]).toEqual([1, []]);
		s.source.detach();
	});

	it("attaches a new input at once while it waits to retry a failed one; the backoff starts over", async () => {
		const byInput = { "": new Runtime(rowsOf("abc")), x: new Runtime(rowsOf("xyz")) };
		byInput[""].refuse = "reject";
		const s = await sourceOverInput(byInput);
		const one = listener(s.batch);
		s.source.open(one);
		await flushed();
		expect(one.told).toEqual([{ kind: "failed", error: new Error("the index is down") }]);
		s.set("x");
		await flushed();
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "xyz", splices: undefined });
		await vi.advanceTimersByTimeAsync(60_000);
		expect(byInput[""].attaches).toBe(1);
		s.source.detach();
	});

	it("counts no end of the attachment made in the batch that changed the input", async () => {
		const byInput = { "": new Runtime(rowsOf("abc")), x: new Runtime(rowsOf("xyz")) };
		const s = await sourceOverInput(byInput);
		const one = listener(s.batch);
		s.source.open(one);
		await flushed();
		s.batch.commit(() => {
			s.set("x");
			byInput[""].end({ kind: "failed", error: "late" });
		}, context);
		await flushed();
		expect(one.told.map((each) => (each.kind === "rows" ? each.ids : each.kind))).toEqual([
			"abc",
			"restarted",
			"xyz",
		]);
		expect(s.reports).toEqual([]);
		s.source.detach();
	});

	it("drops an attachment that settles after its input changed, before the reconciliation: resolved or rejected", async () => {
		for (const outcome of ["resolve", "reject"] as const) {
			const batch = new Batch(() => {}, undefined);
			const input = new WritableSource<unknown>("", { context, assertUsable: () => {} }, batch);
			const log: string[] = [];
			const gates = new Map<unknown, PromiseWithResolvers<FollowAttachment<JsonValue[]>>>();
			const attach = (words: unknown) => {
				log.push(`attach ${words}`);
				const gate = Promise.withResolvers<FollowAttachment<JsonValue[]>>();
				gates.set(words, gate);
				return gate.promise;
			};
			const reports: unknown[] = [];
			const source = new OrderedSource(
				{ kind: "over", over: input, attach },
				{ ...quietOwner(batch), report: (error) => void reports.push(error) },
			);
			const one = listener(batch);
			source.open(one);
			await flushed();
			// Settled as the input changes: its settlement runs before the reconciliation the change queued.
			const detach = () => void log.push(`detach ${outcome}`);
			if (outcome === "resolve") gates.get("")!.resolve({ value: rowsOf("abc"), detach });
			else gates.get("")!.reject(new Error("down"));
			input.set("x");
			await flushed();
			gates.get("x")!.resolve({ value: rowsOf("xyz"), detach: () => {} });
			await flushed();
			expect([one.told, reports]).toEqual([
				[{ kind: "restarted" }, { kind: "rows", ids: "xyz", splices: undefined }],
				[],
			]);
			expect(log).toEqual(
				outcome === "resolve" ? ["attach ", "detach resolve", "attach x"] : ["attach ", "attach x"],
			);
			source.detach();
		}
	});

	it("drops a throw of an attach whose input moved inside it, as a rejection of one let go of", async () => {
		const batch = new Batch(() => {}, undefined);
		const input = new WritableSource<unknown>("a", { context, assertUsable: () => {} }, batch);
		const events: string[] = [];
		const attach = (words: unknown, observer: FollowObserver<unknown>) => {
			events.push(`attach ${words}`);
			if (words !== "a") return Promise.resolve({ value: rowsOf("b"), detach: () => {} });
			// A search set while the attach runs, then a call (which starts the source again) and a throw at its call.
			input.set("b");
			observer.advance({ kind: "value", value: rowsOf("a"), ops: [], retired: false }, context);
			throw new Error("old a");
		};
		const source = new OrderedSource(
			{ kind: "over", over: input, attach },
			{ ...quietOwner(batch), report: (error) => void events.push(`report ${(error as Error).message}`) },
		);
		const one = listener(batch);
		source.open(one);
		await flushed();
		expect([events, one.told.at(-1)]).toEqual([
			["attach a", "attach b"],
			{ kind: "rows", ids: "b", splices: undefined },
		]);
		source.detach();
	});

	it("is no dependent of its input once its attempt ended: the writable keeps no source", async () => {
		const batch = new Batch(() => {}, undefined);
		const input = new WritableSource<unknown>("", { context, assertUsable: () => {} }, batch);
		const runtime = new Runtime(rowsOf("abc"));
		const attach = (_input: unknown, observer: FollowObserver<unknown>, ctx: Context) =>
			runtime.attach(observer, ctx);
		let source: OrderedSource | undefined = new OrderedSource(
			{ kind: "over", over: input, attach },
			quietOwner(batch),
		);
		source.open(listener(batch));
		await flushed();
		source.detach();
		const ref = new WeakRef(source);
		source = undefined;
		vi.useRealTimers();
		await expectCollected(ref);
		input.set("x");
		await flushed();
		expect(runtime.attaches).toBe(1);
	});
});

describe("its attempt's end", () => {
	it("detaches its runtime and retires its windows; a window opening after it is told it retired", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
		await flushed();
		source.detach();
		expect(runtime.detaches).toBe(1);
		expect(one.told.at(-1)).toEqual({ kind: "retired" });
		expect(source.open(listener(batch))).toEqual({ kind: "retired" });
		// A window opening on it now attaches nothing.
		await flushed();
		expect(runtime.attaches).toBe(1);
	});
});

describe("memory", () => {
	it("lets go of the source while an attachment it let go of is still pending: the late one is detached once", async () => {
		const batch = new Batch(() => {}, undefined);
		const gate = Promise.withResolvers<FollowAttachment<JsonValue[]>>();
		let source: OrderedSource | undefined = new OrderedSource(
			fixed(() => gate.promise),
			quietOwner(batch),
		);
		const one = listener(batch);
		source.open(one);
		await flushed();
		source.detach();
		const ref = new WeakRef(source);
		source = undefined;
		// Its settlement holds the attachment's token, never the source.
		await expectCollected(ref);
		let detaches = 0;
		gate.resolve({ value: [], detach: () => void detaches++ });
		await flushed();
		expect(detaches).toBe(1);
	});

	it("lets go of the source while its runtime keeps an observer of an attachment it let go of", async () => {
		const batch = new Batch(() => {}, undefined);
		let kept: FollowObserver<JsonValue[]> | undefined;
		const attach: FollowAttach<JsonValue[]> = async (observer) => {
			kept = observer;
			return { value: rowsOf("ab"), detach: () => {} };
		};
		let source: OrderedSource | undefined = new OrderedSource(fixed(attach), quietOwner(batch));
		source.open(listener(batch));
		await flushed();
		source.detach();
		const ref = new WeakRef(source);
		source = undefined;
		await expectCollected(ref);
		// A call on it now reaches nothing.
		kept!.advance({ kind: "value", value: rowsOf("x"), ops: [], retired: false }, context);
	});

	it("detaches only its own late attachments, settled in reverse order, and reports none of their calls", async () => {
		const batch = new Batch(() => {}, undefined);
		const attempts: {
			observer: FollowObserver<JsonValue[]>;
			pending: PromiseWithResolvers<FollowAttachment<JsonValue[]>>;
		}[] = [];
		const reports: unknown[] = [];
		const closed: number[] = [];
		const source = new OrderedSource(
			fixed((observer) => {
				const pending = Promise.withResolvers<FollowAttachment<JsonValue[]>>();
				attempts.push({ observer, pending });
				return pending.promise;
			}),
			{ ...quietOwner(batch), report: (error) => void reports.push(error) },
		);
		const one = listener(batch);
		// Six attachments let go of while pending, then a seventh that resolves.
		for (let at = 0; at < 6; at++) {
			source.open(one);
			await flushed();
			source.close(one);
			await flushed();
		}
		source.open(one);
		await flushed();
		const live = rowsOf("xy");
		attempts[6]!.pending.resolve({ value: live, detach: () => void closed.push(6) });
		await flushed();
		for (let at = 5; at >= 0; at--) {
			const { observer, pending } = attempts[at]!;
			observer.advance({ kind: "value", value: rowsOf("z"), ops: [], retired: false }, context);
			observer.end({ kind: "failed", error: "old" });
			if (at % 2 === 1) pending.reject("old reject");
			else pending.resolve({ value: [], detach: () => void closed.push(at) });
		}
		await flushed();
		expect([attempts.length, closed, reports, source.rows]).toEqual([7, [4, 2, 0], [], live]);
		source.detach();
		expect(closed).toEqual([4, 2, 0, 6]);
	});

	it("reports a late attachment's detach that threw once, and ignores what its cut token is told", async () => {
		const batch = new Batch(() => {}, undefined);
		const reports: unknown[] = [];
		const attempts: {
			observer: FollowObserver<JsonValue[]>;
			pending: PromiseWithResolvers<FollowAttachment<JsonValue[]>>;
		}[] = [];
		const source = new OrderedSource(
			fixed((observer) => {
				const pending = Promise.withResolvers<FollowAttachment<JsonValue[]>>();
				attempts.push({ observer, pending });
				return pending.promise;
			}),
			{ ...quietOwner(batch), report: (error) => void reports.push(error) },
		);
		const one = listener(batch);
		for (let at = 0; at < 2; at++) {
			source.open(one);
			await flushed();
			source.close(one);
			await flushed();
		}
		source.open(one);
		await flushed();
		const live = rowsOf("xy");
		attempts[2]!.pending.resolve({ value: live, detach: () => {} });
		await flushed();
		const stale = new Error("stale");
		const thrown = new Error("late detach failed");
		let detaches = 0;
		attempts[1]!.observer.advance({ kind: "failed", error: stale }, context);
		attempts[1]!.observer.end({ kind: "failed", error: stale });
		attempts[1]!.pending.reject(stale);
		attempts[0]!.pending.resolve({
			value: [],
			detach: () => {
				detaches++;
				attempts[0]!.observer.advance({ kind: "failed", error: stale }, context);
				throw thrown;
			},
		});
		await flushed();
		expect([detaches, source.rows, reports]).toEqual([1, live, [thrown]]);
		source.detach();
		expect(detaches).toBe(1);
	});

	it("lets go of a pending attachment's early rows at its attempt's end; the late attachment is still detached", async () => {
		const batch = new Batch(() => {}, undefined);
		const gate = Promise.withResolvers<FollowAttachment<JsonValue[]>>();
		let early: WeakRef<object> | undefined;
		const source = new OrderedSource(
			fixed((observer) => {
				const rows = rowsOf("abc");
				early = new WeakRef(rows);
				observer.advance({ kind: "value", value: rows, ops: [], retired: false }, context);
				return gate.promise;
			}),
			quietOwner(batch),
		);
		source.open(listener(batch));
		await flushed();
		source.detach();
		expect(source.open(listener(batch)).kind).toBe("retired");
		await expectCollected(early!);
		let detaches = 0;
		gate.resolve({ value: [], detach: () => void detaches++ });
		await flushed();
		expect(detaches).toBe(1);
	});
});

/**
 * A source over the owner's values (ids, projected through the owner's marks to rows named by the mark) and one window
 * of `first` over it: what the owner tells, and what the window shows.
 */
async function projectedOn(values: string[], first: number) {
	const batch = new Batch((error) => {
		throw error;
	}, undefined);
	const marks = new Map<string, string>();
	let observer: OrderedValueObserver<unknown> | undefined;
	const attach: OrderedValueAttach<string> = async (attached) => {
		observer = attached;
		return { value: values, detach: () => {} };
	};
	const owner: OrderedOwner = {
		label: "app.source",
		context,
		metrics: chordMetrics(undefined),
		batch,
		report: () => {},
	};
	const project = (value: unknown): Row => ({
		id: value as string,
		name: marks.get(value as string) ?? (value as string),
		hidden: false,
	});
	const source = new OrderedSource(fixed(attach as FollowAttach<unknown[]>), owner, project);
	const read = {
		kind: "ordered",
		provider: "app.source(g)",
		member: "rows",
		order: Rows.data,
		input: undefined,
	} as const;
	const commits = vi.spyOn(batch, "commit");
	const window = new OrderedWindow(
		source,
		read,
		{ kind: "pages", first },
		{ kind: "first" },
		0,
		{ shown() {}, failed() {}, retired() {}, restarted() {} },
		context,
	);
	batch.within(() => window.open(), context);
	await flushed();
	return {
		marks,
		window,
		commits,
		source,
		tell: (value: readonly string[], ops: readonly OrderedValueOp<string>[]) =>
			observer!.advance({ kind: "value", value, ops, retired: false }, context),
		inside: (work: () => void) => batch.within(work, context),
		ask: () => batch.within(() => window.ask(), context),
		ids: () => idsOf({ rows: window.rows as Row[] }),
	};
}

describe("a source over the owner's values (ERNDL-1381)", () => {
	it("applies a call outside a batch at once, in a commit of its own: a page asked in the same turn reads it", async () => {
		const values = [..."bdfh"];
		const w = await projectedOn(values, 2);
		w.commits.mockClear();
		values.splice(0, 0, "a");
		w.tell(values, [["p", [], 0, 0, ["a"]]]);
		expect([w.ids(), w.commits.mock.calls.length]).toEqual(["abd", 1]);
		values.splice(2, 0, "c");
		w.tell(values, [["p", [], 2, 0, ["c"]]]);
		w.ask();
		expect([w.ids(), w.window.moreAfter]).toEqual(["abcdfh", false]);
		w.source.detach();
	});

	it("reads each call against the projections at that call: a mark told in a later batch moves only what it moved", async () => {
		const w = await projectedOn([..."adfg"], 2);
		// The end row d goes: a | f g, the kept end still d.
		w.inside(() => w.tell([..."afg"], [["p", [], 1, 1, []]]));
		// Outside a batch, b and c in before the end (a new array); then, in a batch, b marked to sort last.
		w.tell([..."abcfg"], [["p", [], 1, 0, ["b", "c"]]]);
		w.inside(() => {
			w.marks.set("b", "z");
			w.tell(
				[..."acfgb"],
				[
					["p", [], 1, 1, []],
					["p", [], 4, 0, ["b"]],
				],
			);
		});
		await flushed();
		expect([w.ids(), w.window.moreAfter]).toEqual(["ac", true]);
		w.source.detach();
	});

	it("takes a new array told outside a batch, then spliced again in place in the same turn, once", async () => {
		const w = await projectedOn([..."bdfh"], 2);
		const rebuilt = [..."bcfh"];
		// Two touching splices, each with an array of its own that is never changed.
		w.tell(rebuilt, [
			["p", [], 0, 1, ["b"]],
			["p", [], 1, 1, ["c"]],
		]);
		rebuilt.unshift("a");
		w.tell(rebuilt, [["p", [], 0, 0, ["a"]]]);
		const now = w.ids();
		await flushed();
		expect([now, w.ids()]).toEqual(["abc", "abc"]);
		w.source.detach();
	});

	it("takes a rebuild handed whole as a new array outside a batch, then splices of it in place, each at once", async () => {
		const w = await projectedOn([..."bdfh"], 10);
		const rebuilt = [..."abdfh"];
		w.tell(rebuilt, [["r", rebuilt]]);
		expect(w.ids()).toBe("abdfh");
		rebuilt.splice(2, 0, "c");
		w.tell(rebuilt, [["p", [], 2, 0, ["c"]]]);
		expect(w.ids()).toBe("abcdfh");
		w.inside(() => {
			rebuilt.splice(4, 1);
			w.tell(rebuilt, [["p", [], 4, 1, []]]);
		});
		rebuilt.push("i");
		w.tell(rebuilt, [["p", [], 5, 0, ["i"]]]);
		await flushed();
		expect(w.ids()).toBe("abcdhi");
		w.source.detach();
	});

	it("tells its windows each call at once, where a plain source's calls of one turn are one commit on the next microtask", async () => {
		const values = [..."bdf"];
		const w = await projectedOn(values, 5);
		const plain = new Runtime(rowsOf("bdf"));
		const batch = new Batch(() => {}, undefined);
		const plainSource = new OrderedSource(fixed(plain.attach as FollowAttach<unknown[]>), {
			label: "app.plain",
			context,
			metrics: chordMetrics(undefined),
			batch,
			report: () => {},
		});
		const read = {
			kind: "ordered",
			provider: "app.plain(g)",
			member: "rows",
			order: Rows.data,
			input: undefined,
		} as const;
		const plainWindow = new OrderedWindow(
			plainSource,
			read,
			{ kind: "pages", first: 5 },
			{ kind: "first" },
			0,
			{ shown() {}, failed() {}, retired() {}, restarted() {} },
			context,
		);
		batch.within(() => plainWindow.open(), context);
		await flushed();
		const plainCommits = vi.spyOn(batch, "commit");
		w.commits.mockClear();
		values.splice(0, 0, "a");
		w.tell(values, [["p", [], 0, 0, ["a"]]]);
		values.splice(2, 0, "c");
		w.tell(values, [["p", [], 2, 0, ["c"]]]);
		plain.set(rowsOf("abdf"));
		plain.set(rowsOf("abcdf"));
		expect([
			w.commits.mock.calls.length,
			plainCommits.mock.calls.length,
			idsOf({ rows: plainWindow.rows as Row[] }),
		]).toEqual([2, 0, "bdf"]);
		await flushed();
		expect([plainCommits.mock.calls.length, idsOf({ rows: plainWindow.rows as Row[] }), w.ids()]).toEqual([
			1,
			"abcdf",
			"abcdf",
		]);
		w.source.detach();
		plainSource.detach();
	});
});

describe("a report's handler that corrects the source (ERNDL-1381)", () => {
	/**
	 * Two screens over projected records `aceg` (pages of `first`), the host's errors told to `repair` as they come, each
	 * kept as `kind: message`.
	 */
	async function repairing(repair: (kind: string, records: Records) => void, first = 4) {
		const records = new Records();
		for (const id of "aceg") records.put({ id, name: id });
		const errors: string[] = [];
		const host = createHost({
			onError: (error) => {
				errors.push(`${error.kind}: ${((error as { error?: unknown }).error as Error).message}`);
				repair(error.kind, records);
			},
		});
		const plugins = projectedPlugins(records, new Runtime(), first);
		await host.load([plugins.source(), plugins.screens()], context);
		const screens = [
			await following(await host.get(Screen, { group: "records", view: "a" }, context), "list"),
			await following(await host.get(Screen, { group: "records", view: "b" }, context), "list"),
		];
		const shown = () => screens.map((screen) => shownOf(screen.list));
		const owner = () => records.values.map(({ id }) => id).join("");
		return { records, host, errors, screens, shown, owner };
	}

	it("is told after the call that failed is applied: dropping the record a projection refused heals every window", async () => {
		let repairs = 0;
		const w = await repairing((kind, records) => {
			if (kind === "query_failed" && repairs++ === 0) records.drop("b");
		});
		w.records.refused.add("b");
		w.records.put({ id: "b", name: "b" });
		await flushed();
		expect([w.owner(), w.shown(), w.errors]).toEqual([
			"aceg",
			["aceg", "aceg"],
			["query_failed: no row for b", "query_failed: no row for b"],
		]);
		await w.host.close(context);
	});

	it("is told after the source's failure is applied: restoring it heals every window, the failure reported once", async () => {
		const w = await repairing((kind, records) => {
			if (kind === "follow_failed") records.put({ id: "b", name: "b" });
		});
		w.records.fail(new Error("offline"));
		await flushed();
		expect([w.owner(), w.shown(), w.errors]).toEqual(["abceg", ["abceg", "abceg"], ["follow_failed: offline"]]);
		await w.host.close(context);
	});

	it("makes calls applied each in its own right: two in-place splices of a correction are applied once each", async () => {
		let repairs = 0;
		const w = await repairing((kind, records) => {
			if (kind !== "query_failed" || repairs++ > 0) return;
			records.drop("b");
			records.put({ id: "d", name: "d" });
		});
		w.records.refused.add("b");
		w.records.put({ id: "b", name: "b" });
		await flushed();
		expect([w.owner(), w.shown()]).toEqual(["acdeg", ["acdeg", "acdeg"]]);
		await w.host.close(context);
	});

	it("that heals and fails the source again: the second failure is an episode of its own, reported", async () => {
		let repairs = 0;
		const w = await repairing((kind, records) => {
			if (kind !== "follow_failed" || repairs++ > 0) return;
			records.put({ id: "b", name: "b" });
			records.fail(new Error("offline again"));
		});
		w.records.fail(new Error("offline"));
		await flushed();
		expect([w.shown(), w.errors]).toEqual([
			["failed: offline again", "failed: offline again"],
			["follow_failed: offline", "follow_failed: offline again"],
		]);
		await w.host.close(context);
	});

	it("that fails the source and heals it: the failure made meanwhile is reported, the windows heal", async () => {
		let repairs = 0;
		const w = await repairing((kind, records) => {
			if (kind !== "query_failed" || repairs++ > 0) return;
			records.drop("b");
			records.fail(new Error("offline"));
			records.put({ id: "d", name: "d" });
		});
		w.records.refused.add("b");
		w.records.put({ id: "b", name: "b" });
		await flushed();
		expect([w.shown(), w.errors.filter((error) => error.startsWith("follow_failed"))]).toEqual([
			["acdeg", "acdeg"],
			["follow_failed: offline"],
		]);
		await w.host.close(context);
	});

	it("of a failure on a more: the more rejects, and the list shows the corrected page with no other change", async () => {
		const records = new Records();
		for (const id of "acegik") records.put({ id, name: id });
		const errors: string[] = [];
		const host = createHost({
			onError: (error) => {
				errors.push(error.kind);
				if (error.kind === "query_failed") records.drop("e");
			},
		});
		const plugins = projectedPlugins(records, new Runtime(), 2);
		await host.load([plugins.source(), plugins.screens()], context);
		const screen = await following(await host.get(Screen, { view: "v", group: "records" }, context), "list");
		records.refused.add("e");
		const outcome = await screen.more(context).then(
			() => "resolved",
			(error: Error) => `rejected: ${error.message}`,
		);
		await flushed();
		expect([shownOf(screen.list), outcome, errors]).toEqual(["acgi", "rejected: no row for e", ["query_failed"]]);
		await host.close(context);
	});

	it("that tells a value and ends the attachment failed: the later end is the list's failure", async () => {
		const values = rowsOf("acegi");
		const errors: string[] = [];
		const fails: { fail?: (message: string) => void; end?: () => void; put?: () => void } = {};
		const host = createHost({
			onError: (error) => {
				if (error.kind !== "follow_failed") return;
				const message = ((error as { error: unknown }).error as Error).message;
				errors.push(message);
				if (message !== "first") return;
				fails.put!();
				fails.end!();
			},
		});
		const source = {
			name: "@test/source",
			facet: defineFacet((h) =>
				h.serve(Source, (_, self) => ({
					rows: self.ordered(
						async (observer) => {
							fails.fail = (message) => observer.advance({ kind: "failed", error: new Error(message) }, context);
							fails.end = () => observer.end({ kind: "failed", error: new Error("terminal") });
							fails.put = () => {
								values.push(row("z"));
								observer.advance(
									{
										kind: "value",
										value: values,
										ops: [["p", [], values.length - 1, 0, [row("z")]]],
										retired: false,
									},
									context,
								);
							};
							return { value: values, detach: () => {} };
						},
						{ project: (value: Row) => value },
					),
					touch: async () => null,
				})),
			),
		};
		await host.load([source, screenPlugin(2, { sources: 0, screens: 0 })], context);
		const screen = await following(await host.get(Screen, { group: "g", view: "v" }, context), "list");
		fails.fail!("first");
		await flushed();
		const seen = await screen.more(context).then(
			() => "resolved",
			(error: Error) => `failed: ${error.message}`,
		);
		expect([seen, errors]).toEqual(["failed: terminal", ["first", "terminal"]]);
		await host.close(context);
	});

	for (const kind of ["plain", "projected"] as const) {
		it(`that heals then fails a ${kind} source again: the healed value serves the waiting more, both failures reported`, async () => {
			const inOrder = await heldSuccessor(kind, false);
			const fromHandler = await heldSuccessor(kind, true);
			expect(inOrder).toEqual({ ids: "acdeg", outcome: "rejected: first", reports: ["first", "second"] });
			expect(fromHandler).toEqual(inOrder);
		});
	}

	it("puts a record and asks more from a list's listener before it returns: each screen shows its own", async () => {
		const w = await repairing(() => {}, 2);
		const watch = await w.screens[0]!.list.watch(context);
		const done = Promise.withResolvers<void>();
		const frames: string[] = [];
		watch.start(async (call) => {
			if (call.kind !== "value") return;
			frames.push(idsOf(call.value));
			if (frames.length !== 1) return;
			w.records.put({ id: "b", name: "b" });
			await w.screens[0]!.more(context);
			done.resolve();
		});
		w.records.put({ id: "a0", name: "a0" });
		await done.promise;
		await flushed();
		expect(w.shown()).toEqual(["aa0bceg", "aa0bc"]);
		await watch.stop();
		await w.host.close(context);
	});

	it("is one commit per call outside a batch: a burst of calls, each applied at once", async () => {
		const w = await repairing(() => {}, 2);
		const commits = vi.spyOn(Batch.prototype, "commit");
		const before = w.records.calls;
		try {
			for (let at = 0; at < 1000; at++) w.records.put({ id: "a", name: "a" });
			expect([commits.mock.calls.length, w.records.calls - before]).toEqual([1000, 2000]);
		} finally {
			commits.mockRestore();
			await w.host.close(context);
		}
	});
});

/** A list's rows' ids, or its failure. */
function shownOf(list: { readonly value: { readonly rows: readonly Row[] } }): string {
	try {
		return idsOf(list.value);
	} catch (error) {
		return `failed: ${(error as Error).message}`;
	}
}

/**
 * A screen showing `ac | egik` of a provider reloaded: its successor fails `first` when it attaches, with a `more`
 * waiting; then a heal (`acegik`) and a failure `second`, told from the `first` report's handler or after it, then a
 * value `acdegik`. What the list shows, the `more`'s outcome, and the `follow_failed` reports.
 */
async function heldSuccessor(kind: "plain" | "projected", fromHandler: boolean) {
	let values = rowsOf("acegik");
	const tells: { value?: (next: Row[]) => void; failure?: (message: string) => void } = {};
	const reports: string[] = [];
	const gate = Promise.withResolvers<void>();
	const healThenFail = () => {
		tells.value!(rowsOf("acegik"));
		tells.failure!("second");
	};
	const host = createHost({
		onError: (error) => {
			if (error.kind !== "follow_failed") return;
			const message = ((error as { error: unknown }).error as Error).message;
			reports.push(message);
			if (message === "first" && fromHandler) healThenFail();
		},
	});
	const provider = (successor: boolean) => ({
		name: "@test/source",
		facet: defineFacet((h) =>
			h.serve(Source, (_, self) => {
				/** The successor's calls, by `tell` of its observer: its failure `first` once the gate opens. */
				const attached = async (tell: (next: Row[]) => void, fail: (message: string) => void) => {
					if (successor) {
						tells.value = tell;
						tells.failure = fail;
						await gate.promise;
						fail("first");
					}
					return { value: values, detach: () => {} };
				};
				const failure =
					(observer: { advance(call: { kind: "failed"; error: unknown }, context: Context): void }) =>
					(message: string) =>
						observer.advance({ kind: "failed", error: new Error(message) }, context);
				const rows =
					kind === "plain"
						? self.ordered<Row>((observer) =>
								attached((next) => {
									values = next;
									observer.advance(
										{ kind: "value", value: next, ops: [["r", next]], retired: false },
										context,
									);
								}, failure(observer)),
							)
						: self.ordered(
								(observer) =>
									attached((next) => {
										const length = values.length;
										values.splice(0, length, ...next);
										observer.advance(
											{ kind: "value", value: values, ops: [["p", [], 0, length, next]], retired: false },
											context,
										);
									}, failure(observer)),
								{ project: (value: Row) => value },
							);
				return { rows, touch: async () => null };
			}),
		),
	});
	const screens = screenPlugin(2, { sources: 0, screens: 0 });
	await host.load([provider(false), screens], context);
	const screen = await following(await host.get(Screen, { group: "g", view: "v" }, context), "list");
	expect(idsOf(screen.list.value)).toBe("ac");
	await host.reload([provider(true), screens], context);
	await flushed();
	const more = screen.more(context).then(
		() => "resolved",
		(error: Error) => `rejected: ${error.message}`,
	);
	await flushed();
	gate.resolve();
	const outcome = await more;
	await flushed();
	if (!fromHandler) {
		healThenFail();
		await flushed();
	}
	tells.value!(rowsOf("acdegik"));
	await flushed();
	const ids = shownOf(screen.list);
	await host.close(context);
	return { ids, outcome, reports };
}

describe("the reports of an ordered source and its lists, on microtasks (ERNDL-1381)", () => {
	/** A projected source over `initial`'s rows (whole values), its project refusing one id, its detach `detached`. */
	function runtimeOf(initial: string, detached: () => void = () => {}) {
		let observer: OrderedValueObserver<Row> | undefined;
		let refused = "";
		let detaches = 0;
		const provider = {
			name: "@test/source",
			facet: defineFacet((h) =>
				h.serve(Source, (_, self) => ({
					rows: self.ordered(
						async (attached) => {
							observer = attached;
							return {
								value: rowsOf(initial),
								detach: () => {
									detaches++;
									detached();
								},
							};
						},
						{
							project: (value: Row) => {
								if (value.id === refused) throw new Error(`refused ${value.id}`);
								return value;
							},
						},
					),
					touch: async () => null,
				})),
			),
		};
		return {
			provider,
			get detaches() {
				return detaches;
			},
			value(ids: string, refuse = "") {
				refused = refuse;
				const value = rowsOf(ids);
				observer!.advance({ kind: "value", value, ops: [["r", value]], retired: false }, context);
			},
			fail: (message: string) => observer!.advance({ kind: "failed", error: new Error(message) }, context),
			end: (message: string) => observer!.end({ kind: "failed", error: new Error(message) }),
		};
	}

	/** A host over `runtime` with two screens of four rows; the host's errors to `onError`. */
	async function hostOver(runtime: ReturnType<typeof runtimeOf>, onError: (error: HostError) => void) {
		const host = createHost({ onError });
		const screens = screenPlugin(4, { screens: 0, sources: 0 });
		await host.load([runtime.provider, screens], context);
		const lists = await Promise.all(
			["x", "y"].map(async (view) => following(await host.get(Screen, { view, group: "grp" }, context), "list")),
		);
		return { host, screens, shown: () => lists.map((screen) => shownOf(screen.list)) };
	}

	const told = (error: HostError) => `${error.kind}: ${((error as { error: unknown }).error as Error).message}`;

	it("come in the order of their episodes, after the calls of the turn, none collapsed", async () => {
		const events: string[] = [];
		const seen: string[][] = [];
		const runtime = runtimeOf("ac");
		const w = await hostOver(runtime, (error) => {
			events.push(told(error));
			seen.push(w.shown());
		});
		runtime.fail("f1");
		runtime.fail("same episode");
		runtime.value("ab");
		runtime.value("abc", "b");
		runtime.value("abc", "c");
		runtime.value("de");
		runtime.value("def", "e");
		runtime.value("g");
		runtime.fail("f2");
		runtime.value("hi");
		expect(events).toEqual([]);
		await flushed();
		expect(events).toEqual([
			"follow_failed: f1",
			"query_failed: refused b",
			"query_failed: refused b",
			"query_failed: refused e",
			"query_failed: refused e",
			"follow_failed: f2",
		]);
		expect(seen).toEqual(Array(6).fill(["hi", "hi"]));
		await w.host.close(context);
	});

	it("leave a standing failure as it is: one report per episode, the lists failed with the newest", async () => {
		const events: string[] = [];
		const runtime = runtimeOf("ac");
		const w = await hostOver(runtime, (error) => events.push(told(error)));
		runtime.fail("a");
		runtime.value("xy");
		runtime.fail("b");
		runtime.fail("b again");
		await flushed();
		expect([events, w.shown()]).toEqual([
			["follow_failed: a", "follow_failed: b"],
			["failed: b again", "failed: b again"],
		]);
		await w.host.close(context);
	});

	it("survive a provider's reload made before them: their labels kept, the old observer's calls reach nothing", async () => {
		const old = runtimeOf("ac");
		const successor = runtimeOf("de");
		const errors: HostError[] = [];
		const w = await hostOver(old, (error) => {
			errors.push(error);
			old.value("z");
		});
		const reload = w.host.reload([successor.provider, w.screens], context);
		old.value("abc", "b");
		await reload;
		await flushed();
		old.fail("stale");
		await flushed();
		expect([errors.map(told), w.shown(), old.detaches, successor.detaches]).toEqual([
			["query_failed: refused b", "query_failed: refused b"],
			["de", "de"],
			1,
			0,
		]);
		expect((errors[0] as { query: string }).query).toContain("grp");
		await w.host.close(context);
	});

	it("still come when the host's close began before them, and none after it closed", async () => {
		const runtime = runtimeOf("ac");
		const events: string[] = [];
		const w = await hostOver(runtime, (error) => {
			events.push(told(error));
			runtime.value("z");
		});
		runtime.value("abc", "b");
		const closing = w.host.close(context);
		expect(events).toEqual([]);
		await closing;
		expect(events).toEqual(["query_failed: refused b", "query_failed: refused b"]);
		runtime.fail("past close");
		await flushed();
		expect([events.length, runtime.detaches]).toEqual([2, 1]);
	});

	it("tell the failure that ended an attachment before its detach that threw", async () => {
		const observed: string[] = [];
		const runtime = runtimeOf("ac", () => {
			throw new Error("detach threw");
		});
		const w = await hostOver(runtime, (error) => observed.push(told(error)));
		runtime.end("gone");
		expect(observed).toEqual([]);
		await flushed();
		expect([observed, runtime.detaches, w.shown()]).toEqual([
			["follow_failed: gone", "follow_failed: detach threw"],
			1,
			["failed: gone", "failed: gone"],
		]);
		await w.host.close(context);
	});

	it("tell the failure that ended an attachment before it resolved before that attachment's detach that threw", async () => {
		const observed: string[] = [];
		const w = await hostOver(runtimeOf("ac"), (error) => observed.push(told(error)));
		const gate = Promise.withResolvers<void>();
		let detaches = 0;
		const successor = {
			name: "@test/source",
			facet: defineFacet((h) =>
				h.serve(Source, (_, self) => ({
					rows: self.ordered(
						async (observer) => {
							await gate.promise;
							observer.end({ kind: "failed", error: new Error("gone") });
							return {
								value: rowsOf("de"),
								detach: () => {
									detaches++;
									throw new Error("detach threw");
								},
							};
						},
						{ project: (value: Row) => value },
					),
					touch: async () => null,
				})),
			),
		};
		await w.host.reload([successor, w.screens], context);
		await flushed();
		gate.resolve();
		await flushed();
		expect([observed, detaches, w.shown()]).toEqual([
			["follow_failed: gone", "follow_failed: detach threw"],
			1,
			["failed: gone", "failed: gone"],
		]);
		await w.host.close(context);
	});
});

describe("a failure before the attachment resolved (hot swap)", () => {
	for (const how of ["a failed call", "a failed end"] as const) {
		it(`keeps ${how} as an inert copy while it attaches`, async () => {
			const batch = new Batch(() => {}, undefined);
			const gate = Promise.withResolvers<FollowAttachment<JsonValue[]>>();
			let observer: FollowObserver<unknown> | undefined;
			const attach = (given: FollowObserver<unknown>): Promise<FollowAttachment<JsonValue[]>> => {
				observer = given;
				return gate.promise;
			};
			const source = new OrderedSource(fixed(attach as unknown as FollowAttach<JsonValue[]>), quietOwner(batch));
			source.open({ ...listener(batch), sourceFailed: () => {} });
			await flushed();
			const code = (() => {
				const code = { message: "transient" };
				const make = (): Error => new Error(code.message);
				if (how === "a failed call") observer!.advance({ kind: "failed", error: make() }, context);
				else observer!.end({ kind: "failed", error: make() });
				return new WeakRef(code);
			})();
			await expectCollected(code);
			gate.resolve({ value: [], detach() {} });
			await flushed();
			source.detach();
		});
	}
});
