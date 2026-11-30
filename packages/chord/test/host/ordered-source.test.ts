// Ordered sources (`self.ordered`, `ordered-source.ts`; ERNDL-1317, D232 4): attached while a window reads them and a
// microtask after the last one went no more; calls applied inside a running batch or in one of their own; a failure
// told to the windows (reported once per episode) and healed by the next value; an attachment that fails attached
// again after follow-over's backoff; a runtime's end; the attempt's end.

import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import type { FollowAttach, FollowObserver } from "../../src/host/index.ts";
import {
	ascendingSplices,
	type OrderedOwner,
	OrderedSource,
	type RowsListener,
	type SourceSplice,
} from "../../src/host/ordered-source.ts";
import type { JsonValue } from "../../src/json.ts";
import { Batch } from "../../src/state/internal.ts";
import { chordMetrics } from "../../src/telemetry.ts";
import { expectCollected, fakeTimers, flushed, metered } from "../support.ts";
import { idsOf, Runtime, rowsOf } from "./fixtures/ordered.ts";

/** What a window was told, in order. */
type Told =
	| { kind: "rows"; ids: string; splices: readonly SourceSplice[] | undefined }
	| { kind: "failed"; error: unknown }
	| { kind: "retired" };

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
	const source = new OrderedSource(runtime.attach as unknown as FollowAttach<JsonValue[]>, owner);
	return { source, batch, reports, counts };
}

/** An owner reporting nothing, counting nowhere. */
function quietOwner(batch: Batch): OrderedOwner {
	return { label: "app.early", context, metrics: chordMetrics(undefined), batch, report: () => {} };
}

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
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abcd", splices: ascendingSplices(ops) });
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
		const early = new OrderedSource(attach, quietOwner(batch));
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
		const early = new OrderedSource(attach, quietOwner(batch));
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
		const early = new OrderedSource(attach, quietOwner(batch));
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
		const source = new OrderedSource(attach, quietOwner(batch));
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
		const source = new OrderedSource(attach, quietOwner(batch));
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
		const source = new OrderedSource(attach, quietOwner(batch));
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
		const source = new OrderedSource(attach, { ...quietOwner(batch), report: (error) => void reports.push(error) });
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
