import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withCancel } from "../../src/context/index.ts";
import { int, local, method, obj } from "../../src/contracts/index.ts";
import { defineDocument } from "../../src/documents/index.ts";
import { resolveWatchable } from "../../src/host/reference.ts";
import type { JsonValue } from "../../src/json.ts";
import { constant } from "../../src/state/index.ts";
import {
	Batch,
	FramedSource,
	openWhenValued,
	type Source,
	type Subscriber,
	valueless,
} from "../../src/state/internal.ts";
import { delivered, expectCollected, framesOf, loaded } from "../support.ts";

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

	override start(): ReturnType<FramedSource["start"]> {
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

	it("never polls: it asks its source again only when a frame comes", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Failing(batch);
		const watching = source.watch(context);
		await delivered();
		const waiting = source.starts;
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(source.starts).toBe(waiting);
		// A first failure is a frame (none to failed): the watch wakes once, asks once whether it can start, and waits.
		source.fail(new Error("first run failed"));
		await delivered();
		expect(source.starts - waiting).toBe(1);
		// A failure after a failure is no frame: nothing wakes it.
		source.fail(new Error("failed again"));
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(source.starts - waiting).toBe(1);
		source.put({ n: 1 });
		await (await watching).stop();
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
