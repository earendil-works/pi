// Tests of routines (§14): `on` (the first call with the current value, folding, no overlap, retries after a throw
// with the whole value, retirements, the source ending or failing, native sources, facets, a reference's followed
// member and what its wait follows: ERNDL-1851), `onLive` (returning, retries, the backoff reset after a long run,
// aborts), the drain and `host.close`, and what routines leave behind.

import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context, withTelemetry } from "../../src/context/index.ts";
import {
	int,
	keyed,
	listOf,
	local,
	method,
	obj,
	ordered,
	remote,
	str,
	whileFollowed,
} from "../../src/contracts/index.ts";
import type { Op } from "../../src/delta/index.ts";
import { defineDocument, type SingletonHandle } from "../../src/documents/index.ts";
import {
	type Ctx,
	createHost,
	defineFacet,
	type FollowObserver,
	followMembers,
	type HostError,
	type Reference,
	type RefState,
	type Self,
	sleep,
	untilAborted,
} from "../../src/host/index.ts";
import { resolveWatchable } from "../../src/host/reference.ts";
import { memoryLinkPair } from "../../src/link/index.ts";
import { jsonPart } from "../../src/link/internal.ts";
import type { Writable } from "../../src/state/index.ts";
import type { Source } from "../../src/state/internal.ts";
import {
	NativeWatch,
	type NativeWatchable,
	type NativeWatchCall,
	Watch,
	type Watchable,
	type WatchCall,
} from "../../src/watch.ts";
import {
	EDITOR,
	expectCollected,
	fakeTimers,
	flushed,
	linked,
	loaded,
	Notes,
	rawParent,
	Server,
	serveNotes,
	type TestPrincipal,
	transported,
} from "../support.ts";
import { waitFor } from "../wait-for.ts";

/** What an `on` handler gets: a watch's value call. */
type WatchValueCall<T> = Extract<WatchCall<T>, { kind: "value" }>;
type NativeWatchValueCall<T> = Extract<NativeWatchCall<T>, { kind: "value" }>;

const Doc = defineDocument("doc", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });

/** A host-lifetime object with a counter document and `bump`; its factory declares routines with `routines`. */
const Store = local("app.store", { version: 1, params: {}, members: { n: int(), bump: method() } });

/** The same with params: it lives while referenced. */
const Item = local("app.item", { version: 1, params: { id: int() }, members: { n: int(), bump: method() } });

/** Loads a host serving `Store`; `declare` declares its routines over its document. */
async function store(
	declare: (doc: SingletonHandle<{ n: number }>, self: Self) => void,
	options: { readonly closeTimeout?: number; readonly telemetry?: InMemoryTelemetryContext } = {},
) {
	const loadedHost = await loaded(
		(h) =>
			h.serve(Store, (_, self) => {
				const doc = self.document(Doc);
				declare(doc, self);
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			}),
		options,
	);
	const ref = await loadedHost.host.get(Store, {}, context);
	return { ...loadedHost, ref };
}

/** Counts one up in one transaction. */
async function bump(doc: SingletonHandle<{ n: number }>, ctx: Context): Promise<null> {
	await doc.change((d) => {
		d.n++;
	}, ctx);
	return null;
}

/**
 * A routine's calls, kept in a list a test waits on: `reached(count)` resolves once it holds `count` (a call after a
 * busy one comes a macrotask later, `settling`; a fixed wait for it lost the race on a loaded machine, ERNDL-1412).
 */
function recorded<T>(): T[] & { reached(count: number): Promise<void> } {
	const waiting: { readonly count: number; readonly resolve: () => void }[] = [];
	const list: T[] = [];
	const push = (...items: T[]): number => {
		const length = Array.prototype.push.apply(list, items);
		for (const each of waiting.splice(0)) {
			if (length >= each.count) each.resolve();
			else waiting.push(each);
		}
		return length;
	};
	const reached = (count: number): Promise<void> => {
		if (list.length >= count) return Promise.resolve();
		const { promise, resolve } = Promise.withResolvers<void>();
		waiting.push({ count, resolve });
		return promise;
	};
	// Not enumerable: `toEqual` compares the calls alone.
	Object.defineProperties(list, { push: { value: push }, reached: { value: reached } });
	return list as T[] & { reached(count: number): Promise<void> };
}

/** The routine reports among `errors`, as `kind #position: message`. */
function reports(errors: readonly HostError[]): string[] {
	return errors.flatMap((error) =>
		error.kind === "routine_failed"
			? [`${error.routine.kind} #${error.routine.position}: ${(error.error as Error).message}`]
			: [],
	);
}

/** A JSON watchable (Chord's shared `Watch`) the test advances by hand, as a Durable document would. */
function jsonSource(initial: { n: number }) {
	let value = initial;
	const watches = new Set<Watch<{ n: number }>>();
	const source: Watchable<{ n: number }> = {
		get value() {
			return value;
		},
		async watch(ctx) {
			const watch: Watch<{ n: number }> = new Watch(
				value,
				() => watches.delete(watch),
				() => {},
			);
			watches.add(watch);
			if (ctx.abortSignal !== undefined) watch.observeAbort(ctx.abortSignal);
			return watch;
		},
	};
	const advance = (call: WatchCall<{ n: number }>): void => {
		if (call.kind === "value") value = call.value;
		for (const watch of watches) watch.advance(call, context);
	};
	return { source, advance };
}

/** A native watchable the test sets and ends by hand. */
function writable<T>(initial: T) {
	let value = initial;
	const watches = new Set<NativeWatch<T>>();
	const source: NativeWatchable<T> & { set(next: T): void; end(): void } = {
		get value() {
			return value;
		},
		async watch(ctx) {
			const watch: NativeWatch<T> = new NativeWatch(
				value,
				() => watches.delete(watch),
				() => {},
			);
			watches.add(watch);
			if (ctx.abortSignal !== undefined) watch.observeAbort(ctx.abortSignal);
			return watch;
		},
		set(next) {
			value = next;
			for (const watch of watches) watch.advance(next, context);
		},
		end() {
			for (const watch of watches) watch.end({ kind: "ended" });
		},
	};
	return { source, watches };
}

describe("on", () => {
	it("calls first with the current value as [['r', value]], then once per change with its ops", async () => {
		const calls: [unknown, readonly Op[]][] = [];
		const { ref } = await store((doc, self) => {
			self.on(doc, async ({ value, ops }) => {
				calls.push([value, ops]);
			});
		});
		await flushed();
		await ref.bump(context);
		await flushed();
		expect(calls).toEqual([
			[{ n: 0 }, [["r", { n: 0 }]]],
			[{ n: 1 }, [["s", ["n"], 1]]],
		]);
	});

	it("never overlaps calls: changes during a call fold into the next, which is not aborted by them", async () => {
		const gate = Promise.withResolvers<void>();
		const calls = recorded<[unknown, readonly Op[]]>();
		let running = 0;
		let overlapped = false;
		let aborted = false;
		const { ref } = await store((doc, self) => {
			self.on(doc, async ({ value, ops }, ctx) => {
				overlapped ||= running > 0;
				running++;
				calls.push([value, ops]);
				if (calls.length === 2) await gate.promise;
				aborted ||= ctx.abortSignal?.aborted === true;
				running--;
			});
		});
		await flushed();
		await ref.bump(context);
		await flushed();
		await ref.bump(context);
		await ref.bump(context);
		gate.resolve();
		await calls.reached(3);
		expect(calls.map(([value]) => value)).toEqual([{ n: 0 }, { n: 1 }, { n: 3 }]);
		expect(calls[2]![1]).toEqual([["s", ["n"], 3]]);
		expect({ overlapped, aborted }).toEqual({ overlapped: false, aborted: false });
	});

	describe("after a throw", () => {
		fakeTimers();

		it("reports, keeps the watch, and calls again with [['r', value]] after 1 s doubling; success resets", async () => {
			const calls: [unknown, readonly Op[], number][] = [];
			let failing = 3;
			const { ref, errors } = await store((doc, self) => {
				self.on(doc, async ({ value, ops }) => {
					calls.push([value, ops, Date.now()]);
					if (failing-- > 0) throw new Error(`fail ${calls.length}`);
				});
			});
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(1_000);
			await vi.advanceTimersByTimeAsync(2_000);
			await vi.advanceTimersByTimeAsync(4_000);
			expect(calls.map(([, , at]) => at)).toEqual([0, 1_000, 3_000, 7_000]);
			expect(calls.every(([, ops]) => ops[0]![0] === "r")).toBe(true);
			expect(reports(errors)).toEqual(["on #1: fail 1", "on #1: fail 2", "on #1: fail 3"]);
			// Succeeded: the next change gets its ops, and a later throw backs off from 1 s again.
			await ref.bump(context);
			await vi.advanceTimersByTimeAsync(0);
			expect(calls.at(-1)!.slice(0, 2)).toEqual([{ n: 1 }, [["s", ["n"], 1]]]);
			failing = 1;
			await ref.bump(context);
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(1_000);
			expect(calls.map(([, , at]) => at).slice(-2)).toEqual([7_000, 8_000]);
			expect(vi.getTimerCount()).toBe(0);
		});

		it("retries a change folded behind the throwing call after the backoff, once: no third call, no timer", async () => {
			const gate = Promise.withResolvers<void>();
			const calls: [unknown, readonly Op[], number][] = [];
			const { ref } = await store((doc, self) => {
				self.on(doc, async ({ value, ops }) => {
					calls.push([value, ops, Date.now()]);
					if (calls.length === 1) {
						await gate.promise;
						throw new Error("first");
					}
				});
			});
			await vi.advanceTimersByTimeAsync(0);
			await ref.bump(context);
			gate.resolve();
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(5_000);
			expect(calls).toEqual([
				[{ n: 0 }, [["r", { n: 0 }]], 0],
				[{ n: 1 }, [["r", { n: 1 }]], 1_000],
			]);
			expect(vi.getTimerCount()).toBe(0);
		});

		it("makes one retry per throw; a change during a failing retry waits for its backoff; no timer left", async () => {
			const calls: [unknown, number][] = [];
			const { host, errors } = await loaded((h) =>
				h.serve(Item, (_, self) => {
					const doc = self.document(Doc);
					self.on(doc, async ({ value }) => {
						calls.push([value, Date.now()]);
						// The retry at 1 s changes the source, then throws too.
						if (calls.length === 2) await bump(doc, context);
						if (calls.length <= 2) throw new Error(`fail ${calls.length}`);
					});
					return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
				}),
			);
			const item = await host.get(Item, { id: 1 }, context);
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(1_000);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(calls).toEqual([
				[{ n: 0 }, 0],
				[{ n: 0 }, 1_000],
				[{ n: 1 }, 3_000],
			]);
			expect(reports(errors)).toEqual(["on #1: fail 1", "on #1: fail 2"]);
			expect(vi.getTimerCount()).toBe(0);
			item.release();
			await vi.advanceTimersByTimeAsync(0);
			expect(vi.getTimerCount()).toBe(0);
		});

		it("backs off after a throw even when the failed call changed its own source: no burst", async () => {
			const calls: number[] = [];
			const { errors } = await store((doc, self) => {
				self.on(doc, async (_change, ctx) => {
					calls.push(Date.now());
					if (calls.length > 100) return;
					// A reconciler that records its attempt in its own source, then fails.
					await bump(doc, ctx);
					throw new Error("downstream unavailable");
				});
			});
			await vi.advanceTimersByTimeAsync(0);
			expect(calls).toEqual([0]);
			await vi.advanceTimersByTimeAsync(1_000);
			await vi.advanceTimersByTimeAsync(2_000);
			expect(calls).toEqual([0, 1_000, 3_000]);
			expect(reports(errors)).toHaveLength(3);
		});

		it("retries with the value that arrived during the failed call, as a whole value", async () => {
			const calls: [unknown, readonly Op[], number][] = [];
			await store((doc, self) => {
				self.on(doc, async ({ value, ops }, ctx) => {
					calls.push([value, ops, Date.now()]);
					if (calls.length > 1) return;
					await bump(doc, ctx);
					throw new Error("once");
				});
			});
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(1_000);
			expect(calls).toEqual([
				[{ n: 0 }, [["r", { n: 0 }]], 0],
				[{ n: 1 }, [["r", { n: 1 }]], 1_000],
			]);
		});

		it("folds changes made during a slow retry into one call with the newest value", async () => {
			const gate = Promise.withResolvers<void>();
			const calls: [unknown, readonly Op[]][] = [];
			const { ref } = await store((doc, self) => {
				self.on(doc, async ({ value, ops }) => {
					calls.push([value, ops]);
					if (calls.length === 1) throw new Error("first");
					if (calls.length === 2) await gate.promise;
				});
			});
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(1_000);
			for (let i = 0; i < 3; i++) await ref.bump(context);
			gate.resolve();
			await vi.advanceTimersByTimeAsync(0);
			expect(calls).toEqual([
				[{ n: 0 }, [["r", { n: 0 }]]],
				[{ n: 0 }, [["r", { n: 0 }]]],
				[{ n: 3 }, [["s", ["n"], 3]]],
			]);
		});

		it("waits for the next good value when its source fails during the backoff: the retry is dropped", async () => {
			const calls: unknown[] = [];
			let set: ((n: number) => Promise<unknown>) | undefined;
			const { errors } = await store((doc, self) => {
				const failing = self.derive([doc], ([d]) => {
					if (d.n < 0) throw new Error("compute");
					return d.n;
				});
				set = (n) =>
					doc.change((d) => {
						d.n = n;
					}, context);
				self.on(failing, async ({ value }) => {
					calls.push(value);
					if (value === 1) throw new Error("handler threw");
				});
			});
			await vi.advanceTimersByTimeAsync(0);
			await set!(1);
			await vi.advanceTimersByTimeAsync(0);
			await set!(-1);
			await vi.advanceTimersByTimeAsync(2_000);
			expect(calls).toEqual([0, 1]);
			expect(vi.getTimerCount()).toBe(0);
			await set!(3);
			await vi.advanceTimersByTimeAsync(0);
			expect(calls).toEqual([0, 1, 3]);
			expect(reports(errors)).toEqual(["on #1: handler threw"]);
		});

		it("clears its retry timer when its object ends during the backoff", async () => {
			const { host } = await loaded((h) =>
				h.serve(Item, (_, self) => {
					const doc = self.document(Doc);
					self.on(doc, async () => {
						throw new Error("always");
					});
					return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
				}),
			);
			const item = await host.get(Item, { id: 1 }, context);
			await vi.advanceTimersByTimeAsync(0);
			expect(vi.getTimerCount()).toBe(1);
			item.release();
			await vi.advanceTimersByTimeAsync(0);
			expect(vi.getTimerCount()).toBe(0);
		});

		it("reports a retirement again on the retry after the call that got it threw", async () => {
			const { source, advance } = jsonSource({ n: 0 });
			const calls: WatchValueCall<{ n: number }>[] = [];
			await store((_, self) => {
				self.on(source, async (call) => {
					calls.push(call);
					if (calls.length === 2) throw new Error("retirement not handled");
				});
			});
			await vi.advanceTimersByTimeAsync(0);
			advance({ kind: "value", value: { n: 0 }, ops: [], retired: true });
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(1_000);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(calls.slice(1)).toEqual([
				{ kind: "value", value: { n: 0 }, ops: [], retired: true },
				{ kind: "value", value: { n: 0 }, ops: [["r", { n: 0 }]], retired: true },
			]);
		});

		it("calls at once with the newest whole value when the source changes during the backoff", async () => {
			const calls: [unknown, readonly Op[], number][] = [];
			const { ref } = await store((doc, self) => {
				self.on(doc, async ({ value, ops }) => {
					calls.push([value, ops, Date.now()]);
					if (calls.length === 1) throw new Error("first");
				});
			});
			await vi.advanceTimersByTimeAsync(0);
			await vi.advanceTimersByTimeAsync(500);
			await ref.bump(context);
			await vi.advanceTimersByTimeAsync(0);
			await ref.bump(context);
			await vi.advanceTimersByTimeAsync(0);
			expect(calls).toEqual([
				[{ n: 0 }, [["r", { n: 0 }]], 0],
				[{ n: 1 }, [["r", { n: 1 }]], 500],
				[{ n: 2 }, [["s", ["n"], 2]], 500],
			]);
			// The backoff timer is gone: nothing calls again.
			await vi.advanceTimersByTimeAsync(10_000);
			expect(calls).toHaveLength(3);
		});
	});

	it("folds every change made during the first call into one next call: [0, 3], not [0, 1, 3]", async () => {
		const gate = Promise.withResolvers<void>();
		const calls = recorded<[unknown, readonly Op[]]>();
		const { ref } = await store((doc, self) => {
			self.on(doc, async ({ value, ops }) => {
				calls.push([value, ops]);
				if (calls.length === 1) await gate.promise;
			});
		});
		await flushed();
		for (let i = 0; i < 3; i++) await ref.bump(context);
		await flushed();
		gate.resolve();
		await calls.reached(2);
		expect(calls).toEqual([
			[{ n: 0 }, [["r", { n: 0 }]]],
			[{ n: 3 }, [["s", ["n"], 3]]],
		]);
	});

	it("follows an app's JSON watchable whose watch is Chord's shared Watch with ops, as its type says", async () => {
		const { source, advance } = jsonSource({ n: 0 });
		const calls: [unknown, readonly Op[]][] = [];
		await store((_, self) => {
			self.on(source, async ({ value, ops }) => void calls.push([value, ops]));
		});
		await flushed();
		advance({ kind: "value", value: { n: 1 }, ops: [["s", ["n"], 1]], retired: false });
		await flushed();
		expect(calls).toEqual([
			[{ n: 0 }, [["r", { n: 0 }]]],
			[{ n: 1 }, [["s", ["n"], 1]]],
		]);
	});

	it("reports a retirement as retired, folded with the changes around it into one call, and goes on", async () => {
		const gate = Promise.withResolvers<void>();
		const { source, advance } = jsonSource({ n: 0 });
		const calls = recorded<WatchValueCall<{ n: number }>>();
		await store((_, self) => {
			self.on(source, async (call) => {
				calls.push(call);
				if (calls.length === 1) await gate.promise;
			});
		});
		await flushed();
		// A Durable document retired (the last value, no ops) and created again, while the first call runs.
		advance({ kind: "value", value: { n: 0 }, ops: [], retired: true });
		advance({ kind: "value", value: { n: 5 }, ops: [["r", { n: 5 }]], retired: false });
		gate.resolve();
		await calls.reached(2);
		advance({ kind: "value", value: { n: 6 }, ops: [["s", ["n"], 6]], retired: false });
		await calls.reached(3);
		expect(calls).toEqual([
			{ kind: "value", value: { n: 0 }, ops: [["r", { n: 0 }]], retired: false },
			{ kind: "value", value: { n: 5 }, ops: [["r", { n: 5 }]], retired: true },
			{ kind: "value", value: { n: 6 }, ops: [["s", ["n"], 6]], retired: false },
		]);
	});

	it("folds a native source to its newest value after a busy call", async () => {
		const gate = Promise.withResolvers<void>();
		const { source } = writable("a");
		const calls = recorded<unknown>();
		await store((_, self) => {
			self.on(source, async ({ value }: { value: string }) => {
				calls.push(value);
				if (calls.length === 1) await gate.promise;
			});
		});
		await flushed();
		source.set("b");
		source.set("c");
		await flushed();
		gate.resolve();
		await calls.reached(2);
		expect(calls).toEqual(["a", "c"]);
	});

	it("takes every value a busy call left buffered before calling again: [0, 20], also when it set them itself", async () => {
		const { source } = writable(0);
		const calls = recorded<unknown>();
		await store((_, self) => {
			self.on(source, async ({ value }: { value: number }) => {
				calls.push(value);
				if (value === 0) for (let n = 1; n <= 20; n++) source.set(n);
			});
		});
		await calls.reached(2);
		expect(calls).toEqual([0, 20]);
		const gate = Promise.withResolvers<void>();
		const later = writable(0);
		const seen = recorded<unknown>();
		await store((_, self) => {
			self.on(later.source, async ({ value }: { value: number }) => {
				seen.push(value);
				if (value === 0) await gate.promise;
			});
		});
		await flushed();
		for (let n = 1; n <= 20; n++) later.source.set(n);
		// No flush in between: the watch still holds the values when the call ends.
		gate.resolve();
		await seen.reached(2);
		expect(seen).toEqual([0, 20]);
	});

	it("reports a source whose watch cannot be taken; a source that ended meanwhile ends it quietly", async () => {
		const failing: NativeWatchable<number> = {
			value: 0,
			watch: async () => {
				throw new Error("no watch");
			},
		};
		const ended: NativeWatchable<number> = {
			value: 0,
			watch: async () => {
				const watch = new NativeWatch(
					0,
					() => {},
					() => {},
				);
				watch.end({ kind: "ended" });
				return watch;
			},
		};
		const calls: unknown[] = [];
		const { errors } = await store((_, self) => {
			self.on(failing, async ({ value }) => void calls.push(value));
			self.on(ended, async ({ value }) => void calls.push(value));
		});
		await flushed();
		expect(calls).toEqual([]);
		expect(reports(errors)).toEqual(["on #1: no watch"]);
	});

	it("ends without a report when its source ends", async () => {
		const Other = local("app.other", { version: 1, params: { id: int() }, members: { n: int() } });
		let otherDoc: SingletonHandle<{ n: number }> | undefined;
		const calls: unknown[] = [];
		const { host, errors } = await loaded((h) => {
			h.serve(Other, (_, self) => {
				otherDoc = self.document(Doc);
				return { n: self.derive([otherDoc], ([d]) => d.n) };
			});
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				// Another object's document: it ends with that object.
				self.on(otherDoc!, async ({ value }) => void calls.push(value));
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			});
		});
		const other = await host.get(Other, { id: 1 }, context);
		await host.get(Item, { id: 1 }, context);
		await flushed();
		other.release();
		await flushed();
		expect(calls).toEqual([{ n: 0 }]);
		expect(errors).toEqual([]);
	});

	it("is not called for its source's failures: it waits for the next value (a derive healing)", async () => {
		const calls: unknown[] = [];
		const { ref, errors } = await store((doc, self) => {
			const failing = self.derive([doc], ([d]) => {
				if (d.n > 0 && d.n < 3) throw new Error("compute");
				return d.n;
			});
			self.on(failing, async ({ value, ops }) => void calls.push([value, ops]));
		});
		await flushed();
		await ref.bump(context);
		await ref.bump(context);
		await flushed();
		expect(calls).toEqual([[0, [["r", 0]]]]);
		await ref.bump(context);
		await flushed();
		expect(calls).toEqual([
			[0, [["r", 0]]],
			[3, [["r", 3]]],
		]);
		// The derive's owner reports the failure (once for the episode); the routine reports nothing.
		expect(errors).toEqual([expect.objectContaining({ kind: "derive_failed", error: new Error("compute") })]);
	});

	it("drops a value queued behind a busy call when a failure follows it; the next call is the healed value", async () => {
		const calls = recorded<unknown>();
		const gate = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		let set: ((n: number) => Promise<unknown>) | undefined;
		const { errors } = await store((doc, self) => {
			const failing = self.derive([doc], ([d]) => {
				if (d.n < 0) throw new Error("compute");
				return d.n;
			});
			set = (n) =>
				doc.change((d) => {
					d.n = n;
				}, context);
			self.on(failing, async ({ value }) => {
				calls.push(value);
				if (value === 1) {
					entered.resolve();
					await gate.promise;
				}
			});
		});
		await flushed();
		await set!(1);
		await entered.promise;
		// Queued behind the busy call, then replaced by the failure.
		await set!(2);
		await set!(-1);
		gate.resolve();
		expect(calls).toEqual([0, 1]);
		// The dropped 2 would come before 3.
		await set!(3);
		await calls.reached(3);
		expect(calls).toEqual([0, 1, 3]);
		expect(reports(errors)).toEqual([]);
	});

	it("starts on a source failed now: no call and no report until its first good value (a reference member)", async () => {
		const Failing = local("app.failing", { version: 1, params: {}, members: { t: int(), set: method(int()) } });
		const Viewer = local("app.on-viewer", { version: 1, params: { id: int() }, members: { m: method() } });
		const calls = recorded<unknown>();
		const { host, errors } = await loaded((h) => {
			h.serve(Failing, (_, self) => {
				const doc = self.document(Doc);
				return {
					t: self.derive([doc], ([d]) => {
						if (d.n === 1) throw new Error("t threw");
						return d.n;
					}),
					set: async (n, ctx) => {
						await doc.change((d) => {
							d.n = n;
						}, ctx);
						return null;
					},
				};
			});
			h.serve(Viewer, (_, self) => {
				self.on(self.get(Failing, {}).t, async ({ value, ops }) => void calls.push([value, ops]));
				return { m: async () => null };
			});
		});
		const failing = await host.get(Failing, {}, context);
		await failing.set(1, context);
		const viewer = await host.get(Viewer, { id: 1 }, context);
		expect(calls).toEqual([]);
		// A call for the failed value would come before the good one.
		await failing.set(2, context);
		await calls.reached(1);
		expect(calls).toEqual([[2, [["r", 2]]]]);
		expect(errors.map(({ kind }) => kind)).toEqual(["derive_failed"]);
		viewer.release();
		await host.close(context);
	});

	it("follows a reference member: the provider's value first, then its changes", async () => {
		const calls: [unknown, readonly Op[]][] = [];
		let bumper: (() => Promise<null>) | undefined;
		const { host } = await loaded((h) => {
			h.serve(Store, (_, self) => {
				const doc = self.document(Doc);
				bumper = () => bump(doc, context);
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			});
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				const store = self.get(Store, {});
				self.on(store.n, async ({ value, ops }) => void calls.push([value, ops]));
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			});
		});
		await host.get(Item, { id: 1 }, context);
		await flushed();
		await bumper!();
		await flushed();
		expect(calls).toEqual([
			[0, [["r", 0]]],
			[1, [["r", 1]]],
		]);
	});

	it("converges when it writes its own source: an unchanged draft commits nothing", async () => {
		let calls = 0;
		await store((doc, self) => {
			self.on(doc, async ({ value }, ctx) => {
				calls++;
				await doc.change((d) => {
					d.n = Math.min(value.n + 1, 3);
				}, ctx);
			});
		});
		// 0 → 1 → 2 → 3, then the write of 3 changes nothing and nothing calls again (waited for, not timed: Opus F3).
		await waitFor(() => expect(calls).toBe(4));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(calls).toBe(4);
	});

	it("follows a native source: one call per new value, without ops; ends with it", async () => {
		const { source, watches } = writable("a");
		const calls = recorded<unknown>();
		const { errors } = await store((_, self) => {
			self.on(source, async (call) => void calls.push(call));
		});
		await flushed();
		source.set("b");
		source.set("c");
		await calls.reached(3);
		expect(calls).toEqual([
			{ kind: "value", value: "a" },
			{ kind: "value", value: "b" },
			{ kind: "value", value: "c" },
		]);
		source.end();
		expect(watches.size).toBe(0);
		expect(errors).toEqual([]);
	});

	it("on a remote member with no value yet, a first value followed at once by a failure calls nothing", async () => {
		const Viewer = local("app.viewer", { version: 1, params: { id: int() }, members: {} });
		const calls: unknown[] = [];
		const client = createHost<TestPrincipal>({ onError: () => {} });
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(Viewer, (_, self) => {
				self.on(self.get(Notes, { session: "S1" }).count, async ({ value }) => void calls.push(value));
				return {};
			}),
		);
		await client.load([{ name: "@test/client", facet }], context);
		const peer = await rawParent(client);
		const getting = client.get(Viewer, { id: 1 }, context);
		const { hold } = await peer.next("hold");
		const member = EDITOR.state.count!;
		const failed = [{ member, error: { kind: "plugin", code: "internal", message: "count threw" } } as const];
		const notes = { member: EDITOR.state.notes!, value: jsonPart([]) };
		peer.send({ kind: "bound", holds: [{ hold, granted: EDITOR.granted, members: [notes], failed }] });
		await getting;
		await transported();
		// Two state messages in one receive turn: the first value, then a failure again.
		const value = (n: number) => [{ member, ops: jsonPart([["r", n]]) }];
		peer.send({ kind: "state", holds: [{ hold, members: value(5), failed: [], retired: [], fresh: [] }] });
		peer.send({ kind: "state", holds: [{ hold, members: [], failed, retired: [], fresh: [] }] });
		await transported();
		await flushed();
		expect(calls).toEqual([]);
		peer.send({ kind: "state", holds: [{ hold, members: value(6), failed: [], retired: [], fresh: [] }] });
		await transported();
		await flushed();
		expect(calls).toEqual([6]);
		await client.close(context);
	});

	it("on a remote member failed since its binding (no value yet), waits for its first value", async () => {
		const Halves = remote("app.halves", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { half: int() },
			methods: { set: method(int()) },
		});
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const serve = defineFacet<TestPrincipal>((h) =>
			h.serve(Halves, (_, _principal, self) => {
				const doc = self.document(Doc);
				return {
					half: self.derive([doc], ([{ n }]) => {
						if (n === 2) throw new Error("half threw");
						return n / 2;
					}),
					set: async (n, ctx) => {
						await doc.change((d) => {
							d.n = n;
						}, ctx);
						return null;
					},
				};
			}),
		);
		await server.load([{ name: "@test/app", facet: serve }], context);
		const halves = await server.get(Halves, {}, context);
		await halves.set(2, context);
		const Viewer = local("app.viewer", { version: 1, params: { id: int() }, members: {} });
		const calls: unknown[] = [];
		const errors: HostError[] = [];
		const client = createHost<TestPrincipal>({ onError: (error) => errors.push(error) });
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(Viewer, (_, self) => {
				self.on(self.get(Halves, {}).half, async ({ value, ops }) => void calls.push([value, ops]));
				return {};
			}),
		);
		await client.load([{ name: "@test/client", facet }], context);
		const [a, b] = memoryLinkPair();
		// The server's own principal: the client holds the object `halves` refers to.
		server.accept(a, { principal: { kind: "server" } }, context);
		client.connect(b, { principal: { kind: "server" } }, context);
		await client.get(Viewer, { id: 1 }, context);
		await transported();
		await flushed();
		expect([calls, errors]).toEqual([[], []]);
		await halves.set(4, context);
		await transported();
		await flushed();
		expect(calls).toEqual([[2, [["r", 2]]]]);
		await client.close(context);
		await server.close(context);
	});

	it("follows ref.state: a reference over a link going loading and live again", async () => {
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await server.load([{ name: "@test/app", facet: defineFacet<TestPrincipal>((h) => void serveNotes(h)) }], context);
		const Viewer = local("app.viewer", { version: 1, params: { id: int() }, members: {} });
		const states: string[] = [];
		const client = createHost<TestPrincipal>({ onError: () => {} });
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(Viewer, (_, self) => {
				const notes = self.get(Notes, { session: "S1" });
				self.on(notes.state, async ({ value: state }: { value: RefState }) => void states.push(state.kind));
				return {};
			}),
		);
		await client.load([{ name: "@test/client", facet }], context);
		const connect = () => {
			const [a, b] = memoryLinkPair();
			server.accept(a, { principal: { kind: "owner" } }, context);
			client.connect(b, { principal: { kind: "server" } }, context);
			return a;
		};
		const link = connect();
		await client.get(Viewer, { id: 1 }, context);
		await flushed();
		link.close();
		await transported();
		connect();
		await transported();
		await flushed();
		expect(states).toEqual(["live", "loading", "live"]);
		await client.close(context);
		await server.close(context);
	});

	it("releases its watch when its object ends; a call that throws as it ends is not reported", async () => {
		const { source, watches } = writable(0);
		const { host, errors } = await loaded((h) =>
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				self.on(source, async (_change, ctx) => {
					await untilAborted(ctx);
					throw new Error("stopping");
				});
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			}),
		);
		const item = await host.get(Item, { id: 1 }, context);
		await flushed();
		expect(watches.size).toBe(1);
		item.release();
		await flushed();
		expect(watches.size).toBe(0);
		expect(errors).toEqual([]);
	});
});

/**
 * `on` over a reference's followed member (ERNDL-1851): a `listOf` or `whileFollowed` member, or a derive over one, has
 * a value only while something follows it. A routine waiting for its first value let go of it between that value and
 * its watch, which dropped the value, and waited again, around and around in microtasks (no timer ran). The readers
 * count their runs and the routines' sources their follows from none; past `SPIN` they throw (which ends such a loop)
 * and settle `spinning`, which ends a test's wait, so the counts show it.
 */
describe("on over a followed member (ERNDL-1851)", () => {
	const SPIN = 20;
	const Row = obj({ id: str() });
	const Note = obj({ n: int() });
	const Notes = defineDocument("notes", { schema: Note, version: 1, initial: () => ({ n: 0 }), keyed: true });
	const RowSource = local("app.row-source", {
		version: 1,
		params: {},
		members: { rows: ordered(Row, { key: ["id"], order: ["id"] }) },
	});
	const Listed = local("app.listed", {
		version: 1,
		params: {},
		members: { list: listOf(Row), size: whileFollowed(int()), n: int(), notes: keyed(Note), set: method(int()) },
	});
	/** Ends with its release (it has params); its factory declares what the test gives it. */
	const Follower = local("app.follower", { version: 1, params: { id: int() }, members: {} });

	type Row = { id: string };
	type Declare = (self: Self) => void;

	/**
	 * A spin guard counting into `counts`: `spin` takes a count of runs (a reader's, a compute's) and throws past `SPIN`,
	 * which ends such a loop, settling `spinning`, which ends a test's wait; `guarded(watchable)` counts its source's
	 * follows from none, where a routine following and letting go around and around passes every turn, also when nothing
	 * reads or computes again.
	 */
	function spinGuard(counts: { follows: number }) {
		const spinning = Promise.withResolvers<void>();
		const spin = (count: number): void => {
			if (count <= SPIN) return;
			spinning.resolve();
			throw new Error("spinning");
		};
		const guarded = <W>(watchable: W): W => {
			const source = resolveWatchable(watchable) as Source;
			const follow = source.follow.bind(source);
			vi.spyOn(source, "follow").mockImplementation(() => {
				if (source.followers === 0) spin(++counts.follows);
				follow();
			});
			return watchable;
		};
		return { spin, guarded, spinning: spinning.promise };
	}

	/**
	 * A host serving the row source (its reader's attaches and detaches counted, its rows pushed by `push`; `hang` makes
	 * the next attach wait until `resume`), `Listed` over it (`size` throws while `n` is negative; its computes counted)
	 * and `Follower`, declaring through `declare`.
	 */
	async function world() {
		const counts = { attaches: 0, detaches: 0, computes: 0, follows: 0 };
		const { spin, guarded, spinning } = spinGuard(counts);
		let rows: Row[] = [{ id: "a" }, { id: "b" }];
		let observer: FollowObserver<unknown> | undefined;
		let hanging: PromiseWithResolvers<void> | undefined;
		let declare: Declare = () => {};
		const { host, errors } = await loaded((h) => {
			h.serve(RowSource, (_, self) => ({
				rows: self.ordered(async (next: FollowObserver<unknown>) => {
					spin(++counts.attaches);
					observer = next;
					await hanging?.promise;
					return { value: rows, detach: () => void counts.detaches++ };
				}),
			}));
			h.serve(Listed, (_, self) => {
				const doc = self.document(Doc);
				const notes = self.document(Notes);
				return {
					list: self.list("list", self.get(RowSource, {}).rows).value,
					size: self.derive([doc], ([d]) => {
						spin(++counts.computes);
						if (d.n < 0) throw new Error("size threw");
						return d.n;
					}),
					n: self.derive([doc], ([d]) => d.n),
					notes,
					set: async (n, ctx) => {
						await doc.change((d) => {
							d.n = n;
						}, ctx);
						await notes.change(
							"k",
							(d) => {
								d.n = n;
							},
							ctx,
						);
						return null;
					},
				};
			});
			h.serve(Follower, (_, self) => {
				declare(self);
				return {};
			});
		});
		const listed = await host.get(Listed, {}, context);
		const push = (next: Row[]): void => {
			rows = next;
			observer!.advance({ kind: "value", value: next, ops: [["r", next]], retired: false }, context);
		};
		const follow = (id: number, declared: Declare) => {
			declare = declared;
			return host.get(Follower, { id }, context);
		};
		const hang = (): void => {
			hanging = Promise.withResolvers();
		};
		const resume = (): void => hanging?.resolve();
		/** Its calls reached `count`, or something spun (the counts tell). */
		const reached = (calls: { reached(count: number): Promise<void> }, count: number): Promise<void> =>
			Promise.race([calls.reached(count), spinning]);
		/** `check` passed, or something spun (the counts tell). */
		const until = async (check: () => void): Promise<void> => {
			await Promise.race([waitFor(check), spinning]);
		};
		return { host, errors, listed, counts, push, follow, hang, resume, reached, until, guarded };
	}

	/** How many follow `member`'s source (a reference's member, a derive). */
	const followers = (member: unknown): number => (resolveWatchable(member) as Source).followers;

	/** The kinds whose source has no value until followed: the guard counts their sources' follows. */
	const FOLLOWED = new Set(["list", "size", "derive"]);

	it.each([
		["a listOf member", "list"],
		["a whileFollowed member", "size"],
		["a derive over a listOf member", "derive"],
		["a plain member", "n"],
		["a keyed member's key", "key"],
		["an ordered member, through self.list", "ordered"],
	] as const)("calls with %s's first value, then its change, reading it once", async (_case, kind) => {
		const w = await world();
		const calls = recorded<unknown>();
		// Activation computes `size` (design §11), the value its first call gets: counted from here, one per change.
		const computed = w.counts.computes;
		const follower = await w.follow(1, (self) => {
			const listed = self.get(Listed, {});
			const sources = {
				list: () => w.guarded(listed.list),
				size: () => w.guarded(listed.size),
				derive: () => self.derive([w.guarded(listed.list)], ([l]) => l.rows.length),
				n: () => listed.n,
				// Not guarded: a key's source exists only once activation loaded it, after the factory ran.
				key: () => listed.notes.at("k"),
				ordered: () => self.list("rows", self.get(RowSource, {}).rows).value,
			};
			// One JSON watchable whatever the kind: `on`'s overloads take no union of them.
			self.on(sources[kind]() as Watchable<unknown>, async ({ value }) => void calls.push(value));
		});
		await w.reached(calls, 1);
		const rows = (ids: string) => ({ rows: [...ids].map((id) => ({ id })), moreAfter: false });
		const first = { list: rows("ab"), size: 0, derive: 2, n: 0, key: { n: 0 }, ordered: rows("ab") }[kind];
		const next = { list: rows("abc"), size: 3, derive: 3, n: 3, key: { n: 3 }, ordered: rows("abc") }[kind];
		// One read of the list behind it, one compute of `size` per change: no follow and unfollow around and around.
		const read = kind === "list" || kind === "derive" || kind === "ordered" ? 1 : 0;
		// Followed from none once: by the routine's wait, which its watch took over.
		const follows = FOLLOWED.has(kind) ? 1 : 0;
		expect([calls, w.counts.attaches, w.counts.computes - computed, w.counts.follows]).toEqual([
			[first],
			read,
			0,
			follows,
		]);
		if (read === 1) w.push([{ id: "a" }, { id: "b" }, { id: "c" }]);
		else await w.listed.set(3, context);
		await w.reached(calls, 2);
		const changed = kind === "size" ? 1 : 0;
		const counted = [calls, w.counts.attaches, w.counts.computes - computed, w.counts.follows];
		expect(counted).toEqual([[first, next], read, changed, follows]);
		follower.release();
		await flushed();
		// Nothing follows the list any more: its reader paused.
		expect(w.counts.detaches).toBe(read);
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});

	it("holds the member followed from its first wait until its watch opens, then the watch alone follows it", async () => {
		const w = await world();
		const calls = recorded<unknown>();
		// A reference the test holds: a follow the routine leaked would outlive its owner there.
		const list = w.guarded(w.listed.list);
		expect(followers(list)).toBe(0);
		const first = await w.follow(1, (self) => self.on(list, async ({ value }) => void calls.push(value)));
		await w.reached(calls, 1);
		expect([followers(list), w.counts.attaches, w.counts.follows]).toEqual([1, 1, 1]);
		first.release();
		await flushed();
		expect([followers(list), w.counts.attaches, w.counts.detaches]).toEqual([0, 1, 1]);
		expect(() => list.value).toThrow("a followed member has a value only while something follows it");
		// A routine started later waits and lets go the same way.
		const second = await w.follow(2, (self) => self.on(list, async ({ value }) => void calls.push(value)));
		await w.reached(calls, 2);
		expect([followers(list), w.counts.attaches, w.counts.follows]).toEqual([1, 2, 2]);
		second.release();
		await flushed();
		expect([followers(list), w.counts.attaches, w.counts.detaches]).toEqual([0, 2, 2]);
		expect(w.errors).toEqual([]);
		await w.host.close(context);
	});

	it("lets go of the member when its watch cannot be taken: reported, nothing follows it", async () => {
		const w = await world();
		const list = w.guarded(w.listed.list);
		let derive: Source | undefined;
		await w.follow(1, (self) => {
			const count = self.derive([list], ([l]) => l.rows.length);
			derive = resolveWatchable(count) as Source;
			vi.spyOn(derive, "watch").mockRejectedValueOnce(new Error("watch threw"));
			self.on(count, async () => {});
		});
		await w.until(() => expect(reports(w.errors)).toEqual(["on #1: watch threw"]));
		await flushed();
		const counted = [followers(derive), followers(list), w.counts.attaches, w.counts.detaches, w.counts.follows];
		expect(counted).toEqual([0, 0, 1, 1, 1]);
		await w.host.close(context);
	});

	it("lets go of the member when its owner ends while it waits for a first value", async () => {
		const w = await world();
		const calls: unknown[] = [];
		const list = w.guarded(w.listed.list);
		w.hang();
		const follower = await w.follow(1, (self) => self.on(list, async ({ value }) => void calls.push(value)));
		await w.until(() => expect(w.counts.attaches).toBe(1));
		// Its wait's follow and the waiting subscriber's.
		expect([followers(list), w.counts.follows]).toEqual([2, 1]);
		follower.release();
		await flushed();
		expect(followers(list)).toBe(0);
		w.resume();
		await flushed();
		expect([calls, w.counts.attaches, w.errors]).toEqual([[], 1, []]);
		await w.host.close(context);
	});

	it("holds the member followed through a failure before its first value: the healed value is its first call", async () => {
		const w = await world();
		// Followed and let go: `size` drops the value activation computed, so its failure has no last value to open at.
		followMembers(w.listed, ["size"])();
		await w.listed.set(-1, context);
		const computed = w.counts.computes;
		const calls = recorded<unknown>();
		const size = w.guarded(w.listed.size);
		expect([(resolveWatchable(size) as Source).start(), followers(size)]).toEqual([{ kind: "none" }, 0]);
		const follower = await w.follow(1, (self) => self.on(size, async ({ value }) => void calls.push(value)));
		await w.until(() => expect(w.counts.computes - computed).toBe(1));
		await flushed();
		// Failed, still waited for: followed (its wait's follow and the waiting subscriber's), computed once, no call.
		expect([followers(size), w.counts.computes - computed, w.counts.follows, calls]).toEqual([2, 1, 1, []]);
		await w.listed.set(4, context);
		await w.reached(calls, 1);
		expect([calls, w.counts.computes - computed, followers(size), w.counts.follows]).toEqual([[4], 2, 1, 1]);
		follower.release();
		await flushed();
		expect(followers(size)).toBe(0);
		expect(reports(w.errors)).toEqual([]);
		await w.host.close(context);
	});

	/** Two members, each a derive over the same input. */
	const Counter = local("app.counter", { version: 1, params: {}, members: { n: whileFollowed(int()), plain: int() } });
	/** Re-exposes a `Counter` reference's members. */
	const Facade = local("app.facade", {
		version: 1,
		params: { id: int() },
		members: { n: whileFollowed(int()), plain: int() },
	});

	it.each([
		["a direct member", "direct", false],
		["a re-exposed member", "re-exposed", false],
		["a direct member healing from a failure", "direct", true],
		["a re-exposed member healing from a failure", "re-exposed", true],
	] as const)(
		"ends quietly when its source ends between its first value and its watch: %s",
		async (_case, path, healing) => {
			let input: Writable<number> | undefined;
			let counter: Reference<typeof Counter> | undefined;
			let source: Source | undefined;
			const calls: unknown[] = [];
			const { host, errors } = await loaded((h) => {
				h.serve(Counter, (_, self) => {
					input = self.writable(7);
					// Two derives: the object follows its plain member, which would keep `n`'s last value.
					const counted = () =>
						self.derive([input!], ([n]) => {
							if (n < 0) throw new Error("n threw");
							return n;
						});
					return { n: counted(), plain: counted() };
				});
				h.serve(Facade, () => ({ n: counter!.n, plain: counter!.plain }));
				h.serve(Follower, (_, self) => {
					const n = path === "direct" ? counter!.n : self.get(Facade, { id: 1 }).n;
					self.on(n, async ({ value }) => void calls.push(value));
					// In the activation's turn: after the routine followed the member, before its wait resumed.
					self.onLive(() => {
						source = resolveWatchable(n) as Source;
						if (!healing) counter!.release();
					});
					return {};
				});
			});
			counter = await host.get(Counter, {}, context);
			if (healing) {
				// The member lets go of its value (nothing follows it) and fails with none: the routine waits until it heals.
				followMembers(counter, ["n"])();
				input!.set(-1);
			}
			const follower = await host.get(Follower, { id: 1 }, context);
			await flushed();
			if (healing) {
				expect([calls, source!.start()]).toMatchObject([[], { kind: "failed", last: undefined }]);
				// Healed and ended in one turn, before the routine's wait resumed.
				input!.set(7);
				counter.release();
				await flushed();
			}
			const after = { ended: source!.ended, followers: source!.followers, calls, reports: reports(errors) };
			expect(after).toEqual({ ended: true, followers: 0, calls: [], reports: [] });
			follower.release();
			await host.close(context);
		},
	);

	it.each([
		["a plain member", "plain"],
		["a whileFollowed member", "n"],
	] as const)(
		"ends at once, quietly, over a re-exposure of a reference that ended before it started: %s",
		async (_case, kind) => {
			let counter: Reference<typeof Counter> | undefined;
			let source: Source | undefined;
			const calls: unknown[] = [];
			const { host, errors } = await loaded((h) => {
				h.serve(Counter, (_, self) => {
					const input = self.writable(7);
					return { n: self.derive([input], ([n]) => n), plain: self.derive([input], ([n]) => n) };
				});
				h.serve(Facade, () => ({ n: counter!.n, plain: counter!.plain }));
				h.serve(Follower, (_, self) => {
					const member = self.get(Facade, { id: 1 })[kind];
					source = resolveWatchable(member) as Source;
					self.on(member, async ({ value }) => void calls.push(value));
					return {};
				});
			});
			counter = await host.get(Counter, {}, context);
			const facade = await host.get(Facade, { id: 1 }, context);
			counter.release();
			const follower = await host.get(Follower, { id: 1 }, context);
			await flushed();
			// No call with what the ended reference kept, no wait until the owner ends.
			const after = { ended: source!.ended, followers: source!.followers, calls, reports: reports(errors) };
			expect(after).toEqual({ ended: true, followers: 0, calls: [], reports: [] });
			follower.release();
			facade.release();
			await host.close(context);
		},
	);

	it.each([
		["a plain member", "plain"],
		["a whileFollowed member", "n"],
	] as const)(
		"opens its watch in the turn its follow gave the first value: a change after it is its next call (a derive over %s)",
		async (_case, kind) => {
			const first: number[] = [];
			const second: number[] = [];
			const counts = { follows: 0 };
			const { guarded, spinning } = spinGuard(counts);
			const { host, errors } = await loaded((h) => {
				h.serve(Counter, (_, self) => {
					const input = self.writable(7);
					return { n: self.derive([input], ([n]) => n), plain: self.derive([input], ([n]) => n) };
				});
				h.serve(Follower, (_, self) => {
					const delta = self.writable(0);
					const n = guarded(self.derive([self.get(Counter, {})[kind], delta], ([a, b]) => a + b));
					self.on(n, async ({ value }) => void first.push(value));
					self.on(n, async ({ value }) => void second.push(value));
					// In the activation's turn, after both routines started.
					self.onLive(() => delta.set(1));
					return {};
				});
			});
			const follower = await host.get(Follower, { id: 1 }, context);
			await Promise.race([waitFor(() => expect([first.at(-1), second.at(-1)]).toEqual([8, 8])), spinning]);
			await flushed();
			// Followed from none once: by the first routine's wait or watch.
			const seen = { first, second, follows: counts.follows, errors };
			expect(seen).toEqual({ first: [7, 8], second: [7, 8], follows: 1, errors: [] });
			follower.release();
			await host.close(context);
		},
	);

	it("calls first with the value a watch opens at after a failure, though its provider changes it again a turn later", async () => {
		let input: Writable<number> | undefined;
		let counter: Reference<typeof Counter> | undefined;
		const failed = Promise.withResolvers<void>();
		const calls: number[] = [];
		const { host, errors } = await loaded((h) => {
			h.serve(Counter, (_, self) => {
				input = self.writable(0);
				// The provider answers 7 with 8, a turn later: the routine must take its watch in the turn 7 arrived.
				self.on(input, async ({ value }) => {
					if (value === -1) failed.resolve();
					if (value === 7) input!.set(await Promise.resolve(8));
				});
				const counted = () =>
					self.derive([input!], ([n]) => {
						if (n < 0) throw new Error("n threw");
						return n;
					});
				return { n: counted(), plain: counted() };
			});
			h.serve(Follower, (_, self) => {
				self.on(counter!.n, async ({ value }) => void calls.push(value));
				return {};
			});
		});
		counter = await host.get(Counter, {}, context);
		// Followed and let go: `n` drops its value, so its failure has no last value and the routine waits.
		followMembers(counter, ["n"])();
		input!.set(-1);
		await failed.promise;
		const follower = await host.get(Follower, { id: 1 }, context);
		await flushed();
		expect((resolveWatchable(counter.n) as Source).start()).toMatchObject({ kind: "failed", last: undefined });
		const opening = counter.n.watch(context);
		input!.set(7);
		const watch = await opening;
		await waitFor(() => expect(calls.at(-1)).toBe(8));
		await watch.stop();
		follower.release();
		await flushed();
		const after = { first: watch.value, calls, followers: followers(counter.n), reports: reports(errors) };
		expect(after).toEqual({ first: 7, calls: [7, 8], followers: 0, reports: [] });
		await host.close(context);
	});

	/** One followed member per object. */
	const Single = local("app.single", { version: 1, params: { id: int() }, members: { n: whileFollowed(int()) } });

	it.each([4, 16, 64])("starts on a derive over %i followed members reading each once", async (count) => {
		const calls: number[] = [];
		const reads: (() => number)[] = [];
		let read = 0;
		const { host, errors } = await loaded((h) => {
			h.serve(Single, (_, self) => ({ n: self.derive([self.writable(1)], ([n]) => n) }));
			h.serve(Follower, (_, self) => {
				const members = Array.from({ length: count }, (_, id) => self.get(Single, { id }).n);
				const sum = self.derive(members, (values) => values.reduce((total, n) => total + n, 0));
				// Runs before the routine starts: the members' reads are counted from there.
				self.onLive(() => {
					for (const member of members) {
						const getter = vi.spyOn(resolveWatchable(member) as Source, "value", "get");
						reads.push(() => getter.mock.calls.length);
					}
				});
				self.on(sum, async ({ value }) => {
					calls.push(value);
					read = reads.reduce((total, counted) => total + counted(), 0);
				});
				return {};
			});
		});
		const follower = await host.get(Follower, { id: 1 }, context);
		await waitFor(() => expect(calls).toEqual([count]));
		// Followed before anything watches it, the derive computes once; a waiting subscriber as its first follower would
		// make each member's arrival recompute it up to the next member without a value (13, 151, 2,143 reads).
		expect({ read, errors }).toEqual({ read: count, errors: [] });
		follower.release();
		await host.close(context);
	});
});

describe("onLive", () => {
	fakeTimers();

	it("is called once when its object is live; returning ends it", async () => {
		let calls = 0;
		await store((_, self) => {
			self.onLive(async () => {
				calls++;
			});
		});
		await vi.advanceTimersByTimeAsync(10_000);
		expect(calls).toBe(1);
	});

	it("restarts after a throw with the backoff, reset after a run of at least a minute", async () => {
		const starts: number[] = [];
		const { errors } = await store((_, self) => {
			self.onLive(async (ctx) => {
				starts.push(Date.now());
				if (starts.length === 3) await sleep(60_000, ctx);
				throw new Error(`run ${starts.length}`);
			});
		});
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(1_000);
		await vi.advanceTimersByTimeAsync(2_000 + 60_000);
		await vi.advanceTimersByTimeAsync(1_000);
		expect(starts).toEqual([0, 1_000, 3_000, 64_000]);
		expect(reports(errors)).toEqual(["onLive #1: run 1", "onLive #1: run 2", "onLive #1: run 3", "onLive #1: run 4"]);
	});

	it("is aborted by its object's end: no report, no restart", async () => {
		let calls = 0;
		const { host, errors } = await loaded((h) =>
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				self.onLive(async (ctx) => {
					calls++;
					await sleep(1_000_000, ctx);
				});
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			}),
		);
		const item = await host.get(Item, { id: 1 }, context);
		await vi.advanceTimersByTimeAsync(0);
		item.release();
		await vi.advanceTimersByTimeAsync(10_000);
		expect({ calls, errors, timers: vi.getTimerCount() }).toEqual({ calls: 1, errors: [], timers: 0 });
	});
});

describe("routines and the end", () => {
	it("start in the turn their object went live, next to a method call admitted in that turn", async () => {
		const order = recorded<string>();
		const { host } = await loaded((h) =>
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				self.on(doc, async ({ value }) => void order.push(`on ${value.n}`));
				self.onLive(async () => void order.push("onLive"));
				return {
					n: self.derive([doc], ([d]) => d.n),
					bump: async (ctx) => {
						order.push("bump");
						return bump(doc, ctx);
					},
				};
			}),
		);
		const item = host.hold(Item, { id: 1 }, context);
		const bumped = item.bump(context);
		// The parked call runs as the object goes live, then `onLive` in that turn, the first `on` call after its watch;
		// the call's commit may land while `on 0` runs, and a call after a busy one waits for the settling turn.
		await item.state.watch(context).then((watch) => watch.stop());
		await bumped;
		await order.reached(4);
		expect(order).toEqual(["bump", "onLive", "on 0", "on 1"]);
	});

	it("never start a routine call once the object ended in its first turn: no call, no report, no rejection", async () => {
		const calls: string[] = [];
		let held: { release(): void } | undefined;
		const { host, errors } = await loaded((h) =>
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				self.on(doc, async () => void calls.push("on"));
				self.onLive(async () => {
					calls.push("onLive #1");
					held!.release();
				});
				self.onLive(async () => void calls.push("onLive #2"));
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			}),
		);
		held = host.hold(Item, { id: 1 }, context);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect({ calls, errors }).toEqual({ calls: ["onLive #1"], errors: [] });
	});

	it("are in the drain before their handler runs: a handler releasing the last reference keeps natives open", async () => {
		const gate = Promise.withResolvers<void>();
		const events: string[] = [];
		let held: { release(): void } | undefined;
		const { host } = await loaded((h) =>
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				self.open(
					async () => null,
					() => void events.push("native closed"),
				);
				self.on(doc, async ({ value }) => {
					if (value.n === 0) return;
					// Ends its own object before its first await.
					held!.release();
					await gate.promise;
					events.push("handler done");
				});
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			}),
		);
		const item = await host.get(Item, { id: 1 }, context);
		held = item;
		await flushed();
		// The call may see its object end: its own routine ends it.
		await item.bump(context).catch(() => {});
		await flushed();
		expect(events).toEqual([]);
		gate.resolve();
		await flushed();
		expect(events).toEqual(["handler done", "native closed"]);
	});

	it("make no call queued behind a busy one once the object ended", async () => {
		const gate = Promise.withResolvers<void>();
		const calls: unknown[] = [];
		const { host } = await loaded((h) =>
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				self.on(doc, async ({ value }) => {
					calls.push(value);
					await gate.promise;
				});
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			}),
		);
		const item = await host.get(Item, { id: 1 }, context);
		await flushed();
		await item.bump(context);
		await flushed();
		item.release();
		gate.resolve();
		await flushed();
		expect(calls).toEqual([{ n: 0 }]);
	});

	it("release their calls' ctx.get references when each call settles", async () => {
		const Other = local("app.other", { version: 1, params: { id: int() }, members: { n: int() } });
		const { host } = await loaded((h) => {
			h.serve(Other, (_, self) => ({ n: self.derive([self.document(Doc)], ([d]) => d.n) }));
			h.serve(Store, (_, self) => {
				const doc = self.document(Doc);
				self.onLive(async (ctx) => {
					await ctx.get(Other, { id: 1 });
				});
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			});
		});
		await flushed();
		expect(host.references(Other).value).toEqual([]);
	});

	it("act as a remote object's principal", async () => {
		const Watcher = remote("app.watcher", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: {},
		});
		const seen: unknown[] = [];
		const { client } = await linked(
			(h) =>
				h.serve(Watcher, (_, _principal, self) => {
					self.onLive(async (ctx) => void seen.push(ctx.principal));
					return {};
				}),
			{ child: { kind: "guest", session: "S1" } },
		);
		await client.get(Watcher, {}, context);
		await flushed();
		expect(seen).toEqual([{ kind: "guest", session: "S1" }]);
	});

	it("type their handler by the source's kind: ops and retired for a JSON watchable, the value alone for a native one", () => {
		const declare = (self: Self<TestPrincipal>, doc: Watchable<{ n: number }>, state: NativeWatchable<RefState>) => {
			self.on(doc, async (call, ctx) => {
				expectTypeOf(call).toEqualTypeOf<WatchValueCall<{ n: number }>>();
				expectTypeOf(call.ops).toEqualTypeOf<readonly Op[]>();
				expectTypeOf(call.retired).toEqualTypeOf<boolean>();
				expectTypeOf(ctx).toEqualTypeOf<Ctx<TestPrincipal>>();
			});
			self.on(state, async (call, ctx) => {
				expectTypeOf(call).toEqualTypeOf<NativeWatchValueCall<RefState>>();
				expectTypeOf(ctx).toEqualTypeOf<Ctx<TestPrincipal>>();
			});
		};
		void declare;
	});

	it("are aborted by host.close, which drains their running calls (bounded by closeTimeout)", async () => {
		const ended: string[] = [];
		const { host, errors } = await loaded(
			(h) => {
				h.serve(Store, (_, self) => {
					const doc = self.document(Doc);
					self.onLive(async (ctx) => {
						await new Promise((resolve) => ctx.abortSignal?.addEventListener("abort", resolve));
						await new Promise((resolve) => setTimeout(resolve, 10));
						ended.push("object");
					});
					self.onLive(async () => {
						// Never stops: the drain gives up at closeTimeout.
						await new Promise(() => {});
					});
					return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
				});
			},
			{ closeTimeout: 50 },
		);
		await flushed();
		await host.close(context);
		expect(ended).toEqual(["object"]);
		expect(errors).toEqual([{ kind: "drain_timeout", object: "app.store" }]);
	});

	it("leave nothing of an ended object: its routines' watches and contexts are collected", async () => {
		const { source, watches } = writable(0);
		let refs: WeakRef<object>[] = [];
		const { host } = await loaded((h) =>
			h.serve(Item, (_, self) => {
				const doc = self.document(Doc);
				self.on(source, async (_change, ctx) => void refs.push(new WeakRef(ctx)));
				self.on(doc, async (_change, ctx) => void refs.push(new WeakRef(ctx)));
				return { n: self.derive([doc], ([d]) => d.n), bump: async (ctx) => bump(doc, ctx) };
			}),
		);
		const item = await host.get(Item, { id: 1 }, context);
		await flushed();
		item.release();
		await flushed();
		expect({ watches: watches.size, calls: refs.length }).toEqual({ watches: 0, calls: 2 });
		await expectCollected(...refs);
		refs = [];
	});
});

describe("routine spans (slice 9)", () => {
	it("traces each routine call as a root, its commits events of it, a throw `routine_failed`", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const seen = recorded<number>();
		const { ref } = await store(
			(doc, self) => {
				self.on(doc, async ({ value }) => {
					seen.push(value.n);
					if (value.n === 1) throw new Error("odd");
				});
				self.onLive(async (ctx) => {
					await bump(doc, ctx);
				});
			},
			{ telemetry },
		);
		// The call of 1 threw; its span ends in the turn it threw.
		await seen.reached(2);
		await flushed();
		expect(seen).toContain(1);
		const routines = telemetry.getSpans().filter(({ name }) => name === "chord.routine");
		const live = routines.find(({ attributes }) => attributes.routine === "onLive")!;
		expect([live.parentId, live.attributes]).toEqual([
			null,
			{
				"chord.host": "client",
				type: "app.store",
				object: "app.store",
				routine: "onLive",
				position: 1,
				outcome: "ok",
			},
		]);
		expect(live.events.map(({ name }) => name)).toEqual(["chord.commit"]);
		const ons = routines.filter(({ attributes }) => attributes.routine === "on");
		expect(ons.map(({ attributes, status }) => [attributes.outcome, status.status])).toContainEqual([
			"error",
			"error",
		]);
		const failedCall = ons.find(({ status }) => status.status === "error")!;
		expect(failedCall.status).toEqual({ status: "error", error: { name: "routine_failed", message: "odd" } });
		// Its backoff (review L7), and the commit that changed its source: the `onLive` call's.
		expect(failedCall.events).toEqual([{ name: "chord.retry", attributes: { backoff: 1_000 } }]);
		expect(failedCall.links.map(({ context: carrier }) => carrier)).toEqual([live.context]);
		// The first call (the current value) has no trigger.
		expect(ons[0]!.links).toEqual([]);
		expect(ref).toBeDefined();
	});

	it("links a call to the method span whose commit changed its source (review L7)", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const ran = recorded<null>();
		const { ref } = await store((doc, self) => self.on(doc, async () => void ran.push(null)), { telemetry });
		await flushed();
		await telemetry.startSpan({ name: "request" }, (span) => ref.bump(withTelemetry(span, context)));
		// The second call's span ends in the turn it returned.
		await ran.reached(2);
		await flushed();
		const spans = telemetry.getSpans();
		const bumped = spans.find(({ name, attributes }) => name === "chord.method" && attributes.member === "bump")!;
		const calls = spans.filter(({ name }) => name === "chord.routine");
		expect(calls.map(({ links }) => links.map(({ context: carrier }) => carrier))).toEqual([[], [bumped.context]]);
	});
});
