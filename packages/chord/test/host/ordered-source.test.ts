// Ordered sources (`self.ordered`, `ordered-source.ts`; ERNDL-1317, D232 4): attached while a window reads them and a
// microtask after the last one went no more; calls applied inside a running batch or in one of their own; a failure
// told to the windows (reported once per episode) and healed by the next value; an attachment that fails attached
// again after follow-over's backoff; a runtime's end; the attempt's end.

import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import type { Op } from "../../src/delta/index.ts";
import type { FollowAttach } from "../../src/host/index.ts";
import { type OrderedOwner, OrderedSource, type RowsListener } from "../../src/host/ordered-source.ts";
import type { JsonValue } from "../../src/json.ts";
import { Batch } from "../../src/state/internal.ts";
import { chordMetrics } from "../../src/telemetry.ts";
import { fakeTimers, flushed, metered } from "../support.ts";
import { idsOf, Runtime, rowsOf } from "./fixtures/ordered.ts";

/** What a window was told, in order. */
type Told =
	| { kind: "rows"; ids: string; ops: readonly Op[] | undefined }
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
		sourceChanged: (rows, ops) => {
			check();
			told.push({ kind: "rows", ids: idsOf({ rows: rows as never }), ops });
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
	const source = new OrderedSource(runtime.attach as unknown as FollowAttach<JsonValue>, owner);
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
		expect(one.told).toEqual([{ kind: "rows", ids: "abc", ops: undefined }]);
		expect(one.outside).toBe(0);
		const two = listener(batch);
		expect(source.open(two)).toEqual({ kind: "rows", rows: runtime.rows });
		expect(runtime.attaches).toBe(1);
		expect(source.windows).toBe(2);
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

	it("drops an attachment that resolves after its last window went, detaching it", async () => {
		const runtime = new Runtime(rowsOf("abc"));
		const gate = Promise.withResolvers<void>();
		runtime.gate = gate.promise;
		const { source, batch } = await sourceOver(runtime);
		const one = listener(batch);
		source.open(one);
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
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abcd", ops });
		batch.commit(() => runtime.set(rowsOf("abcde")), context);
		expect(one.told.at(-1)).toMatchObject({ kind: "rows", ids: "abcde" });
		expect(one.outside).toBe(0);
	});

	it("keeps only the last call made before its attachment resolved: its rows are the first value", async () => {
		const batch = new Batch(() => {}, undefined);
		const attach: FollowAttach<JsonValue> = async (observer) => {
			observer.advance({ kind: "value", value: rowsOf("ab"), ops: [], retired: false }, context);
			observer.advance({ kind: "value", value: rowsOf("abcd"), ops: [], retired: false }, context);
			return { value: rowsOf("abc"), detach: () => {} };
		};
		const early = new OrderedSource(attach, quietOwner(batch));
		const one = listener(batch);
		early.open(one);
		await flushed();
		expect(one.told).toEqual([{ kind: "rows", ids: "abcd", ops: undefined }]);
	});

	it("fails as it attaches when the last call before its attachment failed", async () => {
		const batch = new Batch(() => {}, undefined);
		const attach: FollowAttach<JsonValue> = async (observer) => {
			observer.advance({ kind: "failed", error: "broke" }, context);
			return { value: rowsOf("abc"), detach: () => {} };
		};
		const early = new OrderedSource(attach, quietOwner(batch));
		const one = listener(batch);
		early.open(one);
		await flushed();
		expect(one.told).toEqual([{ kind: "failed", error: "broke" }]);
		early.detach();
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
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abcd", ops: undefined });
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
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abc", ops: undefined });
		expect(counts()["chord.ordered.attaches"]).toBe(3);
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
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abc", ops: undefined });
		runtime.end({ kind: "ended" });
		runtime.set(rowsOf("x"));
		await flushed();
		expect(one.told.at(-1)).toEqual({ kind: "rows", ids: "abc", ops: undefined });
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
		expect(source.windows).toBe(0);
	});
});
