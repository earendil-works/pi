// Tests of framed sources (design §11): one frame per batch however often the batch set the source, of the state the
// batch left, diffed from the value its watches had before the batch, or made of the ops its changes said (`update`);
// failures and recoveries within one batch; its dependents marked by every change; nothing listed while unwatched.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { applyImmutable, type Op } from "../../src/delta/index.ts";
import type { JsonValue } from "../../src/json.ts";
import {
	Batch,
	Derive,
	type FramedOwner,
	FramedSource,
	NONE_START,
	type Subscriber,
} from "../../src/state/internal.ts";
import type { WatchCall } from "../../src/watch.ts";
import { expectCollected } from "../support.ts";

/** A framed source a test feeds, counting its deliveries. */
class Fed extends FramedSource {
	deliveries = 0;

	put(value: JsonValue): void {
		this.set(value);
	}

	change(value: JsonValue, ops: readonly Op[]): void {
		this.update(value, ops);
	}

	fail(error: unknown): void {
		this.failWith(error);
	}

	finish(): void {
		this.end(new Error("ended"));
	}

	vacated(): void {
		this.vacate();
	}

	override deliver(...args: Parameters<FramedSource["deliver"]>): void {
		this.deliveries++;
		super.deliver(...args);
	}
}

/** A fed source with the value `initial`, its batch, what its owner was told, and a subscriber's calls. */
function fed(initial?: JsonValue) {
	const errors: unknown[] = [];
	const reports: unknown[] = [];
	const batch = new Batch((error) => errors.push(error), undefined);
	const owner: FramedOwner = { label: "test", report: (error) => reports.push(error) };
	const source = new Fed(batch, owner);
	if (initial !== undefined) batch.commit(() => source.put(initial), context);
	const calls: WatchCall<JsonValue>[] = [];
	const subscriber: Subscriber = {
		advance: (call) => void calls.push(call),
		end: () => {},
		endAfterDelivery: () => {},
	};
	const subscribe = (): void => source.subscribe(subscriber);
	return { source, batch, errors, reports, calls, subscribe };
}

describe("what a failed framed source keeps (hot swap)", () => {
	it("keeps every failure of an episode as an inert copy: what made each is collected while it stays failed", async () => {
		const { source, batch, reports } = fed(1);
		const fail = (message: string): WeakRef<object> => {
			const code = { message };
			class ReadError extends Error {
				get detail(): string {
					return code.message;
				}
			}
			batch.commit(() => source.fail(new ReadError(code.message)), context);
			return new WeakRef(code);
		};
		const first = fail("first");
		const second = fail("second");
		// Reported once (the episode's first, the error itself); the second is only kept.
		expect(reports).toHaveLength(1);
		reports.length = 0;
		await expectCollected(first, second);
		expect(source.start()).toMatchObject({ kind: "failed", error: { message: "second" } });
	});
});

describe("a framed source set several times in one batch", () => {
	it("delivers one frame: its last value, diffed from the value before the batch", () => {
		const before = { a: 1, b: 1, c: 1 };
		const { source, batch, errors, calls, subscribe } = fed(before);
		subscribe();
		batch.commit(() => {
			source.put({ a: 2, b: 1, c: 1 });
			source.put({ a: 2, b: 3, c: 1 });
			source.put({ a: 2, b: 3, c: 4 });
		}, context);
		expect(errors).toEqual([]);
		expect(calls).toHaveLength(1);
		const [call] = calls;
		if (call?.kind !== "value") throw new Error("no value call");
		expect(call.value).toEqual({ a: 2, b: 3, c: 4 });
		// The ops apply to what the subscriber had, not to a value in between.
		expect(applyImmutable(before, call.ops)).toEqual(call.value);
		expect(call.ops).toEqual([
			["s", ["a"], 2],
			["s", ["b"], 3],
			["s", ["c"], 4],
		]);
		// Listed once in the batch (the cost: one delivery, one diff).
		expect(source.deliveries).toBe(1);
		// The next batch starts from the last value.
		batch.commit(() => source.put({ a: 2, b: 4, c: 4 }), context);
		expect(calls).toHaveLength(2);
		expect(calls[1]).toMatchObject({ kind: "value", ops: [["s", ["b"], 4]] });
	});

	it("delivers nothing when the batch ends at the value it started from", () => {
		const { source, batch, calls, subscribe } = fed({ n: 1 });
		subscribe();
		batch.commit(() => {
			source.put({ n: 2 });
			source.put({ n: 1 });
		}, context);
		expect(calls).toEqual([]);
		expect(source.deliveries).toBe(1);
	});

	it("marks its dependents with every change: a derive read between two sets reads again after the second", () => {
		const { source, batch } = fed(1);
		const double = new Derive([source], ([n]) => (n as number) * 2, batch);
		double.attach(
			() => source,
			() => {},
		);
		expect(double.value).toBe(2);
		const read: unknown[] = [];
		batch.commit(() => {
			source.put(2);
			read.push(double.value);
			source.put(3);
			read.push(double.value);
		}, context);
		expect(read).toEqual([4, 6]);
		expect(double.value).toBe(6);
	});

	it("tells a dependent of a change after it took the value: one that reads at once reads the new one", () => {
		const { source, batch } = fed(1);
		const read: unknown[] = [];
		source.dependents.add({ invalidate: () => void read.push(source.value), sourceRetired: () => {} });
		batch.commit(() => {
			source.put(2);
			source.put(3);
		}, context);
		expect(read).toEqual([2, 3]);
	});

	it("lists nothing while nobody watches it; a subscriber taken on between two sets gets the diff from what it took", () => {
		const { source, batch, calls, subscribe } = fed({ n: 1 });
		batch.commit(() => {
			source.put({ n: 2 });
			source.put({ n: 3 });
		}, context);
		expect(source.deliveries).toBe(0);
		expect(source.value).toEqual({ n: 3 });
		let taken: JsonValue | undefined;
		batch.commit(() => {
			source.put({ n: 4 });
			taken = source.value;
			subscribe();
			source.put({ n: 5 });
			source.put({ n: 6 });
		}, context);
		expect(calls).toHaveLength(1);
		const [call] = calls;
		if (call?.kind !== "value") throw new Error("no value call");
		expect(applyImmutable(taken, call.ops)).toEqual({ n: 6 });
	});
});

describe("a framed source failing and recovering in one batch", () => {
	it("a failure and the value after it are one frame, the diff from the value before; no failure call", () => {
		const { source, batch, reports, calls, subscribe } = fed({ n: 1 });
		subscribe();
		batch.commit(() => {
			source.fail(new Error("a page in between"));
			source.put({ n: 2 });
		}, context);
		expect(calls).toEqual([{ kind: "value", value: { n: 2 }, ops: [["s", ["n"], 2]], retired: false }]);
		// The episode was the owner's to hear of.
		expect(reports).toHaveLength(1);
	});

	it("a value and the failure after it, or two failures, are one failure call and one report", () => {
		const { source, batch, reports, calls, subscribe } = fed({ n: 1 });
		subscribe();
		const first = new Error("first");
		const last = new Error("last");
		batch.commit(() => {
			source.put({ n: 2 });
			source.fail(first);
			source.fail(last);
		}, context);
		expect(calls).toEqual([{ kind: "failed", error: last }]);
		expect(reports).toHaveLength(1);
		expect(source.failure).toMatchObject({ error: last, last: { n: 2 } });
		// Still failed in a later batch: nothing new for the watches; the next value replaces the value whole.
		batch.commit(() => source.fail(new Error("again")), context);
		expect(calls).toHaveLength(1);
		batch.commit(() => {
			source.fail(new Error("once more"));
			source.put({ n: 3 });
			source.put({ n: 4 });
		}, context);
		expect(calls.slice(1)).toEqual([{ kind: "value", value: { n: 4 }, ops: [["r", { n: 4 }]], retired: false }]);
	});

	it("an end in the batch that set it delivers nothing", () => {
		const { source, batch, errors, calls, subscribe } = fed({ n: 1 });
		subscribe();
		batch.commit(() => {
			source.put({ n: 2 });
			source.finish();
			source.put({ n: 3 });
		}, context);
		expect(calls).toEqual([]);
		expect(errors).toEqual([]);
		expect(source.ended).toBe(true);
	});
});

describe("sources handed the same values (a shared read's subscribers)", () => {
	it("diff them once: their frames carry the same ops", () => {
		const a = fed({ rows: [1, 2] });
		const batch = a.batch;
		const owner: FramedOwner = { label: "b", report: () => {} };
		const b = new Fed(batch, owner);
		const value = a.source.value;
		batch.commit(() => b.put(value), context);
		const ops: (readonly unknown[])[] = [];
		const subscriber = (into: (readonly unknown[])[]): Subscriber => ({
			advance: (call) => void (call.kind === "value" && into.push(call.ops)),
			end: () => {},
			endAfterDelivery: () => {},
		});
		a.source.subscribe(subscriber(ops));
		b.subscribe(subscriber(ops));
		const next = { rows: [0, 1, 2] };
		batch.commit(() => {
			a.source.put(next);
			b.put(next);
		}, context);
		expect(ops).toHaveLength(2);
		expect(ops[0]).toBe(ops[1]);
	});

	it("keep no later value alive through an earlier one somebody holds: the diffs go with the commit (round 1)", async () => {
		// Opus M3, Astra 3: a cache by the earlier value kept the next value, whose entry kept the one after.
		const { source, batch } = fed();
		batch.commit(() => source.put({ step: 0 }), context);
		// Watched (its frames are diffed) by a subscriber that keeps nothing.
		source.subscribe({ advance: () => {}, end: () => {}, endAfterDelivery: () => {} });
		const held = source.value;
		batch.commit(() => source.put({ step: 1 }), context);
		const later = new WeakRef(source.value as object);
		for (let step = 2; step < 10; step++) batch.commit(() => source.put({ step }), context);
		await expectCollected(later);
		expect(held).toEqual({ step: 0 });
		expect(batch.diffs.size).toBe(0);
	});
});

describe("a framed source changed with its ops (D61)", () => {
	const opsOf = (call: WatchCall<JsonValue> | undefined) => (call?.kind === "value" ? call.ops : undefined);

	it("sends the ops its changes said, every change of the batch in order, and diffs nothing", () => {
		const before = { rows: [1, 2], more: true };
		const { source, batch, calls, subscribe } = fed(before);
		subscribe();
		// Ops that are not what a diff makes (it would set `rows[1]`): the frame is what the changes said.
		batch.commit(() => {
			source.change({ rows: [1, 3], more: true }, [["p", ["rows"], 1, 1, [3]]]);
			source.change({ rows: [1, 3, 4], more: false }, [
				["p", ["rows"], 2, 0, [4]],
				["s", ["more"], false],
			]);
		}, context);
		expect(calls).toHaveLength(1);
		const [call] = calls;
		if (call?.kind !== "value") throw new Error("no value call");
		expect(call.ops).toEqual([
			["p", ["rows"], 1, 1, [3]],
			["p", ["rows"], 2, 0, [4]],
			["s", ["more"], false],
		]);
		expect(applyImmutable(before, call.ops)).toEqual(call.value);
	});

	it("diffs the batch when a whole value was set in it, and replaces whole after a failure", () => {
		const { source, batch, calls, subscribe } = fed({ rows: [1] });
		subscribe();
		batch.commit(() => {
			source.change({ rows: [1, 2] }, [["p", ["rows"], 1, 0, [2]]]);
			source.put({ rows: [3] });
			source.change({ rows: [3, 4] }, [["p", ["rows"], 1, 0, [4]]]);
		}, context);
		expect(calls[0]).toMatchObject({ kind: "value", value: { rows: [3, 4] } });
		expect(applyImmutable({ rows: [1] }, opsOf(calls[0])!)).toEqual({ rows: [3, 4] });
		batch.commit(() => source.fail(new Error("broken")), context);
		batch.commit(() => source.change({ rows: [3, 4, 5] }, [["p", ["rows"], 2, 0, [5]]]), context);
		expect(calls.at(-1)).toMatchObject({ kind: "value", ops: [["r", { rows: [3, 4, 5] }]] });
	});

	it("keeps no ops while unwatched", () => {
		const { source, batch, calls, subscribe } = fed({ rows: [1] });
		batch.commit(() => source.change({ rows: [1, 2] }, [["p", ["rows"], 1, 0, [2]]]), context);
		subscribe();
		batch.commit(() => source.change({ rows: [1, 2, 3] }, [["p", ["rows"], 2, 0, [3]]]), context);
		expect(calls.map(opsOf)).toEqual([[["p", ["rows"], 2, 0, [3]]]]);
	});
});

/** A fed source that records its demand's calls: a reader's `resume` and `pause` (ERNDL-1242). */
function demanded(initial?: JsonValue) {
	const it = fed(initial);
	const calls: string[] = [];
	it.source.arm({
		resume: () => void calls.push("resume"),
		pause: () => {
			calls.push("pause");
			it.source.vacated();
		},
	});
	return { ...it, calls };
}

/** Lets queued microtasks run. */
const microtasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("a framed source's demand (ERNDL-1242)", () => {
	it("checks its followers a microtask after it is armed: paused when nothing follows it, resumed when something does", async () => {
		const unfollowed = demanded({ n: 1 });
		await microtasks();
		expect(unfollowed.calls).toEqual(["pause"]);
		const followed = fed({ n: 1 });
		followed.source.follow();
		const calls: string[] = [];
		followed.source.arm({ resume: () => void calls.push("resume"), pause: () => void calls.push("pause") });
		await microtasks();
		expect(calls).toEqual(["resume"]);
	});

	it("resumes for its first follower, pauses a microtask after its last, and does neither for a flip in one turn", async () => {
		const { source, calls } = demanded();
		await microtasks();
		calls.length = 0;
		source.follow();
		await microtasks();
		source.unfollow();
		source.follow();
		source.unfollow();
		source.follow();
		await microtasks();
		source.unfollow();
		await microtasks();
		expect(calls).toEqual(["resume", "resume", "pause"]);
	});

	it("counts watches and subscribers as followers, each once", async () => {
		const { source } = demanded({ n: 1 });
		const subscriber: Subscriber = { advance: () => {}, end: () => {}, endAfterDelivery: () => {} };
		source.subscribe(subscriber);
		source.subscribe(subscriber);
		expect(source.followers).toBe(1);
		const watch = source.openWatch(context);
		expect(source.followers).toBe(2);
		await watch.stop();
		source.unsubscribe(subscriber);
		source.unsubscribe(subscriber);
		expect(source.followers).toBe(0);
	});

	it("lets go of its value when its reader pauses: reads throw not_ready, the derives over it are marked", async () => {
		const { source, batch } = demanded({ n: 1 });
		const derive = new Derive([source], ([value]) => value as JsonValue, batch);
		derive.attach(
			(each) => each as Fed,
			() => {},
		);
		expect(derive.value).toEqual({ n: 1 });
		await microtasks();
		expect(() => source.value).toThrow("read before its first value");
		expect(() => derive.value).toThrow("read before its first value");
	});

	it("checks nothing once detached", async () => {
		const { source, calls } = demanded({ n: 1 });
		source.finish();
		await microtasks();
		expect(calls).toEqual([]);
	});
});

describe("a framed source's availability (ERNDL-1242)", () => {
	it("starts at none before its first value and once its reader paused, at its failure while failed", () => {
		const { source, batch } = fed();
		// The shared start: nothing is built to say it has none (the not_ready is built only where a read throws it).
		expect(source.start()).toBe(NONE_START);
		const error = new Error("first run failed");
		batch.commit(() => source.fail(error), context);
		expect(source.start()).toEqual({ kind: "failed", error, last: undefined });
		batch.commit(() => source.put({ n: 1 }), context);
		expect(source.start()).toEqual({ kind: "value", value: { n: 1 } });
		batch.commit(() => source.vacated(), context);
		expect(source.start()).toMatchObject({ kind: "none" });
	});

	it("tells a first failure to a subscriber waiting for its first outcome, once per episode; the next value is whole", () => {
		const { source, batch, calls, subscribe } = fed();
		subscribe();
		const error = new Error("first run failed");
		batch.commit(() => source.fail(error), context);
		expect(calls).toEqual([{ kind: "failed", error }]);
		batch.commit(() => source.fail(new Error("again")), context);
		expect(calls).toHaveLength(1);
		batch.commit(() => source.put({ n: 1 }), context);
		expect(calls[1]).toMatchObject({ kind: "value", ops: [["r", { n: 1 }]] });
	});

	it("has a watch waiting for its first value wait through its first failure and open at the value after it", async () => {
		const { source, batch } = fed();
		let opened = false;
		const watching = source.watch(context).then((watch) => {
			opened = true;
			return watch;
		});
		batch.commit(() => source.fail(new Error("first run failed")), context);
		await microtasks();
		// Its follower waits (ERNDL-1797): the failure is no start for a watch.
		expect([opened, source.followers]).toEqual([false, 1]);
		batch.commit(() => source.put({ n: 1 }), context);
		const watch = await watching;
		expect([watch.value, source.followers]).toEqual([{ n: 1 }, 1]);
		await watch.stop();
		expect(source.followers).toBe(0);
	});

	// Astra, ERNDL-1797 review round 1: told a failure, the next failure sends no call, though it now has a last value.
	it("opens a watch waiting through a failure when a value and a failure in one batch give it a last value", async () => {
		const { source, batch, calls, subscribe } = fed();
		subscribe();
		batch.commit(() => source.fail(new Error("first run failed")), context);
		let opened: unknown = "pending";
		const watching = source.watch(context).then((watch) => {
			opened = watch.value;
			return watch;
		});
		await microtasks();
		expect(opened).toBe("pending");
		batch.commit(() => {
			source.put({ n: 2 });
			source.fail(new Error("failed again"));
		}, context);
		const watch = await watching;
		// Open at the last value, as a watch asked for now; the subscriber told the failure gets no second one.
		expect([watch.value, (await source.watch(context)).value]).toEqual([{ n: 2 }, { n: 2 }]);
		expect(calls.map(({ kind }) => kind)).toEqual(["failed"]);
		await watch.stop();
	});
});
