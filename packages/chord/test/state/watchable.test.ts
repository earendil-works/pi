import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withCancel } from "../../src/context/index.ts";
import { int, local, method, obj } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { defineDocument } from "../../src/documents/index.ts";
import { FollowSource } from "../../src/host/follow.ts";
import { resolveWatchable } from "../../src/host/reference.ts";
import { Running } from "../../src/jobs/running.ts";
import type { JsonValue } from "../../src/json.ts";
import { Replica } from "../../src/remote/replica.ts";
import { constant } from "../../src/state/index.ts";
import {
	Batch,
	Derive,
	FramedSource,
	openWhenValued,
	type Source,
	type Subscriber,
	valueless,
	type WatchStart,
} from "../../src/state/internal.ts";
import type { Watchable } from "../../src/watch.ts";
import { delivered, expectCollected, fakeTimers, framesOf, loaded } from "../support.ts";

const Num = defineDocument("num", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });
const Counter = local("app.counter", {
	version: 1,
	params: {},
	members: { num: obj({ n: int() }), set: method(int()) },
});

/** A counter exposing its document, with background errors collected. */
async function counter() {
	const { host, errors } = await loaded((h) =>
		h.serve(Counter, (_, self) => {
			const num = self.document(Num);
			return {
				num,
				set: async (n, ctx) => {
					await num.change((draft) => {
						draft.n = n;
					}, ctx);
					return null;
				},
			};
		}),
	);
	return { counter: await host.get(Counter, {}, context), errors };
}

describe("watches", () => {
	it("start from the value at acquisition; a listener that keeps up gets each commit", async () => {
		const { counter: c } = await counter();
		const watch = await c.num.watch(context);
		expect(watch.value).toEqual({ n: 0 });
		const frames = framesOf(watch);
		await c.set(1, context);
		await delivered();
		await c.set(2, context);
		await delivered();
		expect(frames).toEqual([
			[{ n: 1 }, [["s", ["n"], 1]]],
			[{ n: 2 }, [["s", ["n"], 2]]],
		]);
	});

	it("give a busy listener one call with the newest value and the folded ops", async () => {
		const { counter: c } = await counter();
		const watch = await c.num.watch(context);
		const frames: [unknown, unknown][] = [];
		let release: () => void = () => {};
		watch.start(async (call) => {
			if (call.kind !== "value") return;
			frames.push([call.value, call.ops]);
			// The first call stays busy until the test lets it return.
			if (frames.length === 1)
				await new Promise<void>((resolve) => {
					release = resolve;
				});
		});
		await c.set(1, context);
		await delivered();
		await c.set(2, context);
		await c.set(3, context);
		release();
		await delivered();
		expect(frames).toEqual([
			[{ n: 1 }, [["s", ["n"], 1]]],
			// Two commits while busy: one call, the second `s` on the same path replaced the first.
			[{ n: 3 }, [["s", ["n"], 3]]],
		]);
	});

	it("end cancelled when their context aborts", async () => {
		const { counter: c } = await counter();
		const { context: cancellable, cancel } = withCancel(context);
		const watch = await c.num.watch(cancellable);
		cancel();
		expect(await watch.closed).toEqual({ kind: "aborted" });
	});

	it("end with listener_error when the listener throws, reported to onError", async () => {
		const { counter: c, errors } = await counter();
		const watch = await c.num.watch(context);
		const error = new Error("listener threw");
		watch.start(async () => {
			throw error;
		});
		await c.set(1, context);
		expect(await watch.closed).toEqual({ kind: "listener_error", error });
		expect(errors).toEqual([{ kind: "listener_error", error }]);
	});
});

describe("constant", () => {
	it("never changes; its watches end only by stop or cancellation and hold nothing after", async () => {
		const start = constant({ id: "S1" });
		expect(start.value).toEqual({ id: "S1" });
		const refs = await (async () => {
			const watch = await start.watch(context);
			expect(watch.value).toBe(start.value);
			expect(await watch.stop()).toEqual({ kind: "stopped" });
			return [new WeakRef(watch)];
		})();
		await expectCollected(...refs);
	});
});

describe("subscribers", () => {
	it("get each batch's frame synchronously, inside the commit, and count as watching", async () => {
		const { counter: c } = await counter();
		const source = resolveWatchable(c.num) as Source;
		const frames: unknown[] = [];
		const subscriber: Subscriber = {
			advance: (call) => void (call.kind === "value" && frames.push([call.value, call.ops])),
			end: () => {},
			endAfterDelivery: () => {},
		};
		source.subscribe(subscriber);
		expect(source.watched).toBe(true);
		const setting = c.set(1, context);
		await setting;
		expect(frames).toEqual([[{ n: 1 }, [["s", ["n"], 1]]]]);
		source.unsubscribe(subscriber);
		expect(source.watched).toBe(false);
		await c.set(2, context);
		expect(frames).toHaveLength(1);
	});
});

/** A framed source whose reader gives it `value` when resumed (in a batch, a microtask later) and lets go when paused. */
class Reading extends FramedSource {
	resumes = 0;

	constructor(batch: Batch, value: () => JsonValue) {
		super(batch, { label: "reading", report: () => {} });
		this.arm({
			resume: () => {
				this.resumes++;
				queueMicrotask(() => batch.commit(() => this.set(value()), context));
			},
			pause: () => this.vacate(),
		});
	}
}

describe("a watch of a source nothing followed (ERNDL-1242)", () => {
	it("follows it until its first value, then starts at that value; the follow is never let go in between", async () => {
		const batch = new Batch(() => {}, undefined);
		let n = 0;
		const source = new Reading(batch, () => ({ n: ++n }));
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(valueless(source)).toBe(true);
		const watch = await source.watch(context);
		expect([watch.value, source.resumes, source.followers]).toEqual([{ n: 1 }, 1, 1]);
		await watch.stop();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(valueless(source)).toBe(true);
	});

	it("starts at once on a source that has a value, with no turn of its own", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Reading(batch, () => 1);
		const opened = openWhenValued(source, () => "opened", context);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(await opened).toBe("opened");
		expect(source.followers).toBe(0);
	});

	it("rejects when its context aborts while it waits, and lets go", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new FramedSourceOf(batch);
		const cancelled = withCancel(context);
		const waiting = source.watch(cancelled.context);
		cancelled.cancel(new Error("gone"));
		await expect(waiting).rejects.toThrow("gone");
		expect(source.followers).toBe(0);
	});
});

/** A framed source that never gets a value. */
class FramedSourceOf extends FramedSource {
	constructor(batch: Batch) {
		super(batch, { label: "never", report: () => {} });
	}
}

/** A framed source a test fails, sets and ends, counting how often its start is asked. */
class Failing extends FramedSource {
	starts = 0;

	constructor(batch: Batch) {
		super(batch, { label: "failing", report: () => {} });
	}

	override start(): WatchStart {
		this.starts++;
		return super.start();
	}

	put(value: JsonValue): void {
		this.batch.commit(() => this.set(value), context);
	}

	fail(error: unknown): void {
		this.batch.commit(() => this.failWith(error), context);
	}

	finish(error: Error): void {
		this.end(error);
	}
}

/** `promise`'s outcome so far: opened (its value), rejected (its message), or still pending. */
function outcomeOf<T>(promise: Promise<{ readonly value: T }>): { now: () => unknown } {
	let outcome: unknown = "pending";
	void promise.then(
		(watch) => {
			outcome = { opened: watch.value };
		},
		(error: Error) => {
			outcome = { rejected: error.message };
		},
	);
	return { now: () => outcome };
}

describe("a watch of a source failed before its first value (ERNDL-1797)", () => {
	it("waits through its failures and opens at its first value, following it all along", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Failing(batch);
		source.fail(new Error("first run failed"));
		const watching = source.watch(context);
		const outcome = outcomeOf(watching);
		await delivered();
		expect([outcome.now(), source.followers]).toEqual(["pending", 1]);
		source.fail(new Error("failed again"));
		await delivered();
		expect(outcome.now()).toBe("pending");
		source.put({ n: 1 });
		const watch = await watching;
		expect([watch.value, source.followers]).toEqual([{ n: 1 }, 1]);
		// It opened at the value: no failure call comes after it.
		const calls: unknown[] = [];
		watch.start(async (call) => void calls.push(call.kind));
		source.put({ n: 2 });
		await delivered();
		expect(calls).toEqual(["value"]);
		await watch.stop();
		expect(source.followers).toBe(0);
	});

	it("rejects with its end's error when it ended before the call, at once, following nothing", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Failing(batch);
		source.finish(new Error("owner ended"));
		await expect(source.watch(context)).rejects.toThrow("owner ended");
		expect(source.followers).toBe(0);
	});

	it("rejects with its end's error when it ends while the watch waits, and lets go", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Failing(batch);
		source.fail(new Error("first run failed"));
		const watching = source.watch(context);
		await delivered();
		source.finish(new Error("owner ended"));
		await expect(watching).rejects.toThrow("owner ended");
		expect(source.followers).toBe(0);
	});

	it("rejects when its context aborts while it waits through a failure, and lets go", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Failing(batch);
		source.fail(new Error("first run failed"));
		const cancelled = withCancel(context);
		const watching = source.watch(cancelled.context);
		await delivered();
		cancelled.cancel(new Error("gone"));
		await expect(watching).rejects.toThrow("gone");
		expect(source.followers).toBe(0);
	});

	it("opens at once at the last good value of a source failed after a value, the failure its first call", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Failing(batch);
		source.put({ n: 1 });
		source.fail(new Error("failed"));
		const watch = await source.watch(context);
		const calls: unknown[] = [];
		watch.start(async (call) => void calls.push(call.kind));
		await delivered();
		expect([watch.value, calls]).toEqual([{ n: 1 }, ["failed"]]);
		await watch.stop();
	});
});

describe("a watch of a source failed before its first value, over time (ERNDL-1797)", () => {
	fakeTimers();

	it("never polls: it asks its source again only when a frame comes, however long it waits", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Failing(batch);
		const watching = source.watch(context);
		await vi.advanceTimersByTimeAsync(0);
		const waiting = source.starts;
		await vi.advanceTimersByTimeAsync(60 * 60_000);
		expect(source.starts).toBe(waiting);
		// A first failure is a frame (none to failed): the watch wakes once, asks once whether it can start, and waits.
		source.fail(new Error("first run failed"));
		await vi.advanceTimersByTimeAsync(0);
		expect(source.starts - waiting).toBe(1);
		// A failure after a failure is no frame: nothing wakes it.
		source.fail(new Error("failed again"));
		await vi.advanceTimersByTimeAsync(60 * 60_000);
		expect(source.starts - waiting).toBe(1);
		source.put({ n: 1 });
		await (await watching).stop();
	});
});

/** A framed source a test fails and sets inside batches of its own, or inside the running one (`failNow`, `putNow`). */
class Fed extends FramedSource {
	constructor(batch: Batch) {
		super(batch, { label: "fed", report: () => {} });
	}

	failNow(): void {
		this.failWith(new Error("failed"));
	}

	putNow(value: JsonValue): void {
		this.set(value);
	}
}

/** A watch of `source` under a context of its own: what it gave so far (`pending` until it opened or rejected). */
function waiting(source: Watchable<unknown>) {
	const cancelled = withCancel(context);
	let result: unknown = "pending";
	const done = source.watch(cancelled.context).then(
		async (watch) => {
			result = watch.value;
			await watch.stop();
		},
		(error: unknown) => {
			result = error;
		},
	);
	return {
		result: () => result,
		done,
		cancel: async () => {
			cancelled.cancel(new Error("cancelled"));
			await done;
		},
	};
}

// Astra, ERNDL-1797 review round 1.
describe("reentrancy of a watch waiting to open (ERNDL-1797)", () => {
	it("refuses a watch of a failed source asked for inside a compute, before it subscribes", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Fed(batch);
		batch.commit(() => source.failNow(), context);
		const pending = batch.compute(() => waiting(source));
		await pending.done;
		expect(pending.result()).toMatchObject({ code: "invalid", reason: "reentrant" });
		expect(source.followers).toBe(0);
	});

	it("refuses a direct watch of a failed derive asked for from another derive's compute", async () => {
		const Leaf = local("app.leaf", { version: 1, params: {}, members: { value: int(), fail: method() } });
		let pending: ReturnType<typeof waiting> | undefined;
		const { host } = await loaded((h) =>
			h.serve(Leaf, (_params, self) => {
				const bad = self.writable(false);
				const value = self.derive([bad], ([fails]) => {
					if (fails) throw new Error("member failed");
					return 7;
				});
				const trigger = self.writable(false);
				const action = self.derive([trigger], ([fire]) => {
					// The source's own derive: a direct watch of it, as a plugin's code may write.
					if (fire) pending = waiting(value);
					return 1;
				});
				return {
					value,
					fail: async () => {
						bad.set(true);
						trigger.set(true);
						void action.value;
						return null;
					},
				};
			}),
		);
		const leaf = await host.get(Leaf, {}, context);
		await (await leaf.value.watch(context)).stop();
		await leaf.fail(context);
		await pending!.done;
		expect(pending!.result()).toMatchObject({ code: "invalid", reason: "reentrant" });
		await host.close(context);
	});
});

// Astra, ERNDL-1797 review round 1: every source that can end tells a watch waiting to open, and one asked for after.
describe("the end of a source a watch waits on (ERNDL-1797)", () => {
	const end = new ChordError({ code: "released", message: "test ended" });

	/** A watch of `source` asked for now; `settles(expected)` checks what it gave and that nothing follows the source. */
	function pendingOn(source: Source) {
		const pending = waiting(source);
		return async (expected: unknown) => {
			await delivered();
			try {
				expect(pending.result()).toEqual(expected);
				expect([source.followers, source.watched]).toEqual([0, false]);
			} finally {
				await pending.cancel();
			}
		};
	}

	it("a replica: ends while it waits, and rejects a later watch", async () => {
		const source = new Replica(new Batch(() => {}, undefined), { kind: "failed", error: new Error("bad") });
		const settles = pendingOn(source);
		source.end(end);
		await settles(end);
		await pendingOn(source)(end);
	});

	it("a derive: ends while it waits, and rejects a later watch", async () => {
		const source = new Derive(
			[],
			() => {
				throw new Error("bad");
			},
			new Batch(() => {}, undefined),
		);
		const settles = pendingOn(source);
		source.detach(end);
		await settles(end);
		await pendingOn(source)(end);
	});

	it("a running list: rejects a watch once its object ended", async () => {
		const source = new Running(new Batch(() => {}, undefined), "jobs");
		source.end();
		await expect(source.watch(context)).rejects.toMatchObject({ code: "released" });
		expect(source.followers).toBe(0);
	});

	it("a follow detached before its attachment: `not_ready` at once, now and later", async () => {
		const source = new FollowSource(
			async () => undefined,
			{ label: "test", context, ended() {} },
			new Batch(() => {}, undefined),
		);
		const early = source.watch(context);
		source.detach();
		await expect(early).rejects.toMatchObject({ code: "not_ready" });
		await expect(source.watch(context)).rejects.toMatchObject({ code: "not_ready" });
		expect(source.followers).toBe(0);
	});

	it("frames while it subscribes, in bursts: the watch opens at the last value", async () => {
		const batch = new Batch(() => {}, undefined);
		class During extends FramedSource {
			override subscribe(subscriber: Subscriber): void {
				super.subscribe(subscriber);
				batch.commit(() => this.failWith(new Error("bad")), context);
				batch.commit(() => this.set(3), context);
				batch.commit(() => this.set(4), context);
			}
		}
		await pendingOn(new During(batch, { label: "test", report() {} }))(4);
	});

	it("a value, then a failure, before it resumes: it opens at the last good value", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Replica(batch, { kind: "failed", error: new Error("bad") });
		const settles = pendingOn(source);
		batch.commit(() => source.adopt(3, [["r", 3]], false), context);
		batch.commit(() => source.fail(new Error("bad2")), context);
		await settles(3);
	});
});
