import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { NO_SNAPSHOT, Replica } from "../../src/remote/replica.ts";
import { Batch, Derive } from "../../src/state/internal.ts";
import { changesOf, delivered, expectCollected, framesOf, settledHeap } from "../support.ts";

/** A replica of `{ n }` on a fresh batch, with a derive over it attached. */
function replica() {
	const batch = new Batch(() => {}, undefined);
	const source = new Replica(batch, { kind: "value", value: { n: 1 } });
	const double = new Derive([source], ([value]) => (value as { n: number }).n * 2, batch);
	double.attach(
		(declared) => declared as Replica,
		() => {},
	);
	return { batch, source, double };
}

describe("replicas", () => {
	it("adopt a value and its ops inside a batch: one frame, derives recomputed", async () => {
		const { batch, source, double } = replica();
		const frames = framesOf(source.openWatch(context));
		const doubles = framesOf(double.openWatch(context));
		batch.commit(() => source.adopt({ n: 2 }, [["s", ["n"], 2]], false), context);
		await delivered();
		expect(frames).toEqual([[{ n: 2 }, [["s", ["n"], 2]]]]);
		expect(doubles).toEqual([[4, [["r", 4]]]]);
	});

	it("fail: reads throw the error, watches and derives over it get one failure call and recover with a root replacement", async () => {
		const { batch, source, double } = replica();
		const calls = changesOf(source.openWatch(context));
		const derived = changesOf(double.openWatch(context));
		const error = new Error("member failed");
		batch.commit(() => source.fail(error), context);
		await delivered();
		expect(calls).toEqual([{ kind: "failed", error }]);
		expect(derived).toEqual([{ kind: "failed", error }]);
		expect(() => source.value).toThrow("member failed");
		// A non-root op cannot apply to a failed member; its recovery is a root replacement.
		expect(() => source.decode([["s", ["n"], 2]])).toThrow("root replacement");
		const { value, ops } = source.decode([["r", { n: 3 }]]);
		batch.commit(() => source.adopt(value, ops, false), context);
		await delivered();
		expect(calls.at(-1)).toEqual({ kind: "value", value: { n: 3 }, ops: [["r", { n: 3 }]], retired: false });
		expect(derived.at(-1)).toEqual({ kind: "value", value: 6, ops: [["r", 6]], retired: false });
	});

	it("fail once per episode: a second failure while failed gives no call; a retirement meanwhile waits for the value", async () => {
		const { batch, source } = replica();
		const calls = changesOf(source.openWatch(context));
		const first = new Error("first");
		batch.commit(() => source.fail(first), context);
		batch.commit(() => source.fail(new Error("second")), context);
		await delivered();
		// A retirement alone while failed: the value is not read, the flag waits.
		batch.commit(() => source.retireAlone(), context);
		const { value, ops } = source.decode([["r", { n: 5 }]]);
		batch.commit(() => source.adopt(value, ops, false), context);
		await delivered();
		expect(calls).toEqual([
			{ kind: "failed", error: first },
			{ kind: "value", value: { n: 5 }, ops: [["r", { n: 5 }]], retired: true },
		]);
	});

	it("open a new watch while failed at the last value, the failure first; with no value yet, reject it", async () => {
		const { batch, source } = replica();
		const error = new Error("member failed");
		batch.commit(() => source.fail(error), context);
		const watch = source.openWatch(context);
		expect(watch.value).toEqual({ n: 1 });
		const calls = changesOf(watch);
		await delivered();
		expect(calls).toEqual([{ kind: "failed", error }]);
		// Failed since its binding: there is no value to start at.
		const unborn = new Replica(batch, { kind: "failed", error });
		expect(() => unborn.openWatch(context)).toThrow(error);
	});

	it("end with their hold: reads throw its error, watches end", async () => {
		const { source } = replica();
		const watch = source.openWatch(context);
		source.end(new ChordError({ code: "released", message: "app.notes: ended" }));
		expect(await watch.closed).toEqual({ kind: "ended" });
		expect(() => source.value).toThrow("app.notes: ended");
	});

	it("counts the values it takes: a snapshot's value, each adoption and recovery; failures and vanishings count none", () => {
		const batch = new Batch(() => {}, undefined);
		const failed = new Replica(batch, { kind: "failed", error: new Error("x") });
		expect(failed.generation).toBe(0);
		const { batch: own, source } = replica();
		expect(source.generation).toBe(1);
		own.commit(() => source.adopt({ n: 2 }, [["s", ["n"], 2]], false), context);
		own.commit(() => source.fail(new Error("down")), context);
		own.commit(() => source.vanish(new ChordError({ code: "invalid", reason: "member", message: "gone" })), context);
		expect(source.generation).toBe(2);
		own.commit(() => source.reset({ kind: "value", value: { n: 3 } }), context);
		own.commit(() => source.retireAlone(), context);
		expect(source.generation).toBe(4);
		expect(batch).toBeDefined();
	});

	it("forks with its state, last good value and count, on another batch, with a fresh decoder", async () => {
		const { batch, source } = replica();
		batch.commit(() => source.adopt({ n: 2 }, [["s", ["n"], 2]], false), context);
		batch.commit(() => source.fail(new Error("down")), context);
		const other = new Batch(() => {}, undefined);
		const fork = source.fork(other);
		expect([fork.generation, fork.start()]).toEqual([
			2,
			{ kind: "failed", error: new Error("down"), last: { n: 2 } },
		]);
		// A failed member recovers with a root replacement; the fork's decoder knows nothing of the original's ops.
		const { value } = fork.decode([["r", { n: 5 }]]);
		other.commit(() => fork.adopt(value, [["r", value]], false), context);
		await delivered();
		expect([fork.value, fork.generation, source.generation]).toEqual([{ n: 5 }, 3, 2]);
	});
});

describe("a replica's decoder", () => {
	it("is made by its first change and anew after a snapshot: ids of an earlier stream mean nothing after a reset", async () => {
		const { batch, source } = replica();
		const first = source.decode([
			["#", 0, ["n"]],
			["s", 0, 2],
		]);
		batch.commit(() => source.adopt(first.value, first.ops, false), context);
		batch.commit(() => source.reset({ kind: "value", value: { n: 1 } }), context);
		// The interned path 0 belonged to the stream before the snapshot.
		expect(() => source.decode([["s", 0, 3]])).toThrow();
		expect(
			source.decode([
				["#", 0, ["n"]],
				["s", 0, 4],
			]).value,
		).toEqual({ n: 4 });
	});

	it("is not kept by a replica that never changes (a constant member): 0.3 KiB less per replica", async () => {
		const batch = new Batch(() => {}, undefined);
		const kept: Replica[] = [];
		const make = (count: number) => {
			for (let index = 0; index < count; index++) kept.push(new Replica(batch, { kind: "value", value: index }));
		};
		make(2_000);
		const before = await settledHeap();
		make(10_000);
		const per = ((await settledHeap()) - before) / 10_000;
		// About 200 B without a decoder, 510 B with one.
		expect(per).toBeLessThan(350);
		expect(kept).toHaveLength(12_000);
	});
});

describe("a followed member's replica (ERNDL-1242)", () => {
	it("starts at none while it has neither value nor failure, and keeps no frame's ops while nothing watches it (GC)", async () => {
		const batch = new Batch(() => {}, undefined);
		const replica = new Replica(batch, NO_SNAPSHOT);
		expect(replica.start()).toMatchObject({ kind: "none" });
		const value = (() => {
			const rows = { rows: ["row"] };
			// Read only through a derive (no watch): its root replacement is no frame anyone delivers.
			batch.within(() => replica.adopt(rows, [["r", rows]], false), context);
			return new WeakRef(rows);
		})();
		batch.within(() => replica.vacate(), context);
		expect(replica.empty).toBe(true);
		await expectCollected(value);
	});

	it("keeps no root replacement of a value while nothing watches it: ended, it keeps none of it (GC)", async () => {
		const batch = new Batch(() => {}, undefined);
		const replica = new Replica(batch, NO_SNAPSHOT);
		const value = (() => {
			const rows = { rows: ["row"] };
			batch.within(() => replica.adopt(rows, [["r", rows]], false), context);
			return new WeakRef(rows);
		})();
		replica.end(new ChordError({ code: "released", message: "released" }));
		await expectCollected(value);
	});
});
