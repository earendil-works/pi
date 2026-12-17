import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, int, local, method, obj, str } from "../../src/contracts/index.ts";
import { applyImmutable, type Op } from "../../src/delta/index.ts";
import { defineDocument, type SingletonHandle } from "../../src/documents/index.ts";
import { createHost, defineFacet, type Self } from "../../src/host/index.ts";
import { ChordObject } from "../../src/host/object.ts";
import type { JsonValue } from "../../src/json.ts";
import { defineRegistry } from "../../src/registries/index.ts";
import { mapShared } from "../../src/state/index.ts";
import { Batch, Derive, type FramedOwner, FramedSource, Source, type Subscriber } from "../../src/state/internal.ts";
import type { Watchable, WatchCall } from "../../src/watch.ts";
import {
	changesOf,
	delivered,
	expectCollected,
	framesOf,
	instancesOf,
	loaded,
	metered,
	restartable,
} from "../support.ts";

const objects = instancesOf(ChordObject, "attempt");

const Num = defineDocument("num", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });
const Store = local("app.store", {
	version: 1,
	params: {},
	members: { n: int(), double: int(), set: method(int()) },
});

/** A store with a number, its double, and a setter. */
function serveStore(self: Self) {
	const num = self.document(Num);
	return {
		n: self.derive([num], ([v]) => v.n),
		double: self.derive([num], ([v]) => v.n * 2),
		set: async (n: number, ctx: typeof context) => {
			await num.change((draft) => {
				draft.n = n;
			}, ctx);
			return null;
		},
	};
}

/** Counts derive computes on a host's adapter. */
async function computes() {
	const telemetry = await metered();
	return { telemetry: telemetry.telemetry, count: () => telemetry.counts()["chord.derive.computes"] ?? 0 };
}

describe("derives across objects", () => {
	it("update in the batch of the commit that changed their source's object", async () => {
		const Viewer = local("app.viewer", { version: 1, params: {}, members: { label: str() } });
		const { host } = await loaded((h) => {
			h.serve(Store, (_, self) => serveStore(self));
			h.serve(Viewer, (_, self) => ({
				label: self.derive([self.get(Store, {}).double], ([d]) => `double ${d}`),
			}));
		});
		const store = await host.get(Store, {}, context);
		const viewer = await host.get(Viewer, {}, context);
		const frames = framesOf(await viewer.label.watch(context));
		await store.set(2, context);
		await delivered();
		expect(frames).toEqual([["double 4", [["r", "double 4"]]]]);
	});
});

describe("the pull model", () => {
	it("computes a diamond's derives once each per batch", async () => {
		const { telemetry, count } = await computes();
		const Diamond = local("app.diamond", { version: 1, params: {}, members: { d: int(), set: method(int()) } });
		const { host } = await loaded(
			(h) =>
				h.serve(Diamond, (_, self) => {
					const num = self.document(Num);
					const b = self.derive([num], ([v]) => v.n + 1);
					const c = self.derive([num], ([v]) => v.n + 2);
					return {
						d: self.derive([b, c], ([x, y]) => x + y),
						set: async (n, ctx) => {
							await num.change((draft) => {
								draft.n = n;
							}, ctx);
							return null;
						},
					};
				}),
			{ telemetry },
		);
		const diamond = await host.get(Diamond, {}, context);
		const frames = framesOf(await diamond.d.watch(context));
		const before = count();
		await diamond.set(1, context);
		expect(count() - before).toBe(3);
		await delivered();
		expect(frames.map(([value]) => value)).toEqual([5]);
	});

	it("leaves unwatched derives dirty until read; a one-off read does not make them eager", async () => {
		const { telemetry, count } = await computes();
		const { host } = await loaded((h) => h.serve(Store, (_, self) => serveStore(self)), { telemetry });
		const store = await host.get(Store, {}, context);
		const before = count();
		await store.set(1, context);
		expect(count()).toBe(before);
		expect(store.double.value).toBe(2);
		expect(store.double.value).toBe(2);
		expect(count()).toBe(before + 1);
		await store.set(2, context);
		expect(count()).toBe(before + 1);
	});

	it("diffs a watched derive's old and new value (counted), and sends no frame when they are equal", async () => {
		const telemetry = await metered();
		const Parity = local("app.parity", {
			version: 1,
			params: {},
			members: { even: obj({ even: int() }), set: method(int()) },
		});
		const { host } = await loaded(
			(h) =>
				h.serve(Parity, (_, self) => {
					const num = self.document(Num);
					return {
						even: self.derive([num], ([v]) => ({ even: v.n % 2 })),
						set: async (n, ctx) => {
							await num.change((draft) => {
								draft.n = n;
							}, ctx);
							return null;
						},
					};
				}),
			{ telemetry: telemetry.telemetry },
		);
		const parity = await host.get(Parity, {}, context);
		const frames = framesOf(await parity.even.watch(context));
		await parity.set(2, context);
		await parity.set(3, context);
		await delivered();
		expect(frames).toEqual([[{ even: 1 }, [["s", ["even"], 1]]]]);
		expect(telemetry.counts()["chord.derive.diffs"]).toBe(2);
	});
});

/** A source a test sets inside a batch; nobody watches it (its derives are what the tests follow). */
class Cell extends Source {
	#value: number;

	constructor(value: number, batch: Batch) {
		super(batch);
		this.#value = value;
	}

	get value(): number {
		return this.#value;
	}

	put(value: number): void {
		this.#value = value;
		this.changed();
	}

	deliver(): void {}
}

/** A cell at 1 in a batch counting on `telemetry`, and `derived(compute)`: a derive over it with a subscriber's calls. */
async function cell() {
	const telemetry = await metered();
	const errors: unknown[] = [];
	const batch = new Batch((error) => errors.push(error), telemetry.telemetry.metrics);
	const source = new Cell(1, batch);
	const derived = (sources: readonly Source[], compute: (values: readonly unknown[]) => JsonValue) => {
		const derive = new Derive(sources, compute, batch);
		derive.attach(
			(input) => input as Source,
			() => {},
		);
		// As a subscriber takes it on: the current value first.
		const taken = derive.value;
		const calls: WatchCall<JsonValue>[] = [];
		const subscriber: Subscriber = {
			advance: (call) => void calls.push(call),
			end: () => {},
			endAfterDelivery: () => {},
		};
		derive.subscribe(subscriber);
		return { derive, taken, calls };
	};
	return { source, batch, errors, derived, counts: () => telemetry.counts() };
}

/** The ops of the value call `call`. */
function opsOf(call: WatchCall<JsonValue> | undefined): readonly Op[] {
	if (call?.kind !== "value") throw new Error("no value call");
	return call.ops;
}

describe("a watched derive read between two changes of its source in one batch", () => {
	it("delivers one frame: its last value, diffed from the value before the batch (one diff)", async () => {
		const { source, batch, errors, derived, counts } = await cell();
		// `big` changes with the first change only: a diff from the value read in between would not carry it.
		const { derive, taken, calls } = derived([source], ([n]) => ({ n: n as number, big: (n as number) >= 2 }));
		const before = counts()["chord.derive.diffs"] ?? 0;
		const read: unknown[] = [];
		batch.commit(() => {
			source.put(2);
			// As a reference binding in the same commit reads the member it binds to.
			read.push(derive.value);
			source.put(3);
		}, context);
		expect(read).toEqual([{ n: 2, big: true }]);
		expect(errors).toEqual([]);
		expect(calls).toMatchObject([{ kind: "value", value: { n: 3, big: true } }]);
		// The ops apply to what the subscriber had, not to the value read in between.
		expect(applyImmutable(taken, opsOf(calls[0]))).toEqual({ n: 3, big: true });
		expect((counts()["chord.derive.diffs"] ?? 0) - before).toBe(1);
		// The next batch starts from the last value.
		batch.commit(() => source.put(4), context);
		expect(calls).toHaveLength(2);
		expect(opsOf(calls[1])).toEqual([["s", ["n"], 4]]);
	});

	it("delivers nothing when the batch ends at the value it started from", async () => {
		const { source, batch, derived } = await cell();
		const { derive, calls } = derived([source], ([n]) => ({ n: n as number }));
		batch.commit(() => {
			source.put(2);
			void derive.value;
			source.put(1);
		}, context);
		expect(calls).toEqual([]);
	});

	it("a derive over it is one frame too, read or not", async () => {
		const { source, batch, derived } = await cell();
		const inner = derived([source], ([n]) => ({ n: n as number }));
		const outer = derived([inner.derive], ([value]) => ({ shown: `n=${(value as { n: number }).n}` }));
		batch.commit(() => {
			source.put(2);
			void outer.derive.value;
			source.put(3);
			void inner.derive.value;
			source.put(4);
		}, context);
		expect(inner.calls).toHaveLength(1);
		expect(outer.calls).toHaveLength(1);
		expect(applyImmutable(inner.taken, opsOf(inner.calls[0]))).toEqual({ n: 4 });
		expect(applyImmutable(outer.taken, opsOf(outer.calls[0]))).toEqual({ shown: "n=4" });
	});

	it("a failure read in between and the value after it are one frame, the diff from the value before; no failure call", async () => {
		const { source, batch, derived } = await cell();
		const { derive, taken, calls } = derived([source], ([n]) => {
			if (n === 2) throw new Error("two");
			return { n: n as number };
		});
		batch.commit(() => {
			source.put(2);
			expect(() => derive.value).toThrow("two");
			source.put(3);
		}, context);
		expect(calls).toHaveLength(1);
		// Its watches had a value: a diff, not a replacement of the whole.
		expect(opsOf(calls[0])).toEqual([["s", ["n"], 3]]);
		expect(applyImmutable(taken, opsOf(calls[0]))).toEqual({ n: 3 });
	});

	it("a value read in between and the failure after it are one failure call", async () => {
		const { source, batch, derived } = await cell();
		const { derive, calls } = derived([source], ([n]) => {
			if (n === 3) throw new Error("three");
			return { n: n as number };
		});
		batch.commit(() => {
			source.put(2);
			void derive.value;
			source.put(3);
		}, context);
		expect(calls).toMatchObject([{ kind: "failed", error: { message: "three" } }]);
		// Healed in a later batch: the value whole.
		batch.commit(() => source.put(4), context);
		expect(calls[1]).toMatchObject({ kind: "value", ops: [["r", { n: 4 }]] });
	});
});

describe("failures", () => {
	it("give the throwing derive's watches and those of the derives over it one failure call; they heal on a later change", async () => {
		const { failing, errors } = await failingDerives();
		const [t, u, v] = await Promise.all([
			failing.t.watch(context),
			failing.u.watch(context),
			failing.v.watch(context),
		]);
		const [ts, us] = [changesOf(t), changesOf(u)];
		const frames = framesOf(v);
		await failing.set(1, context);
		await delivered();
		expect(ts).toEqual([{ kind: "failed", error: THREW }]);
		expect(us).toEqual([{ kind: "failed", error: THREW }]);
		expect(() => failing.t.value).toThrow(THREW);
		expect(() => failing.u.value).toThrow(THREW);
		expect(failing.v.value).toBe(1);
		await failing.set(2, context);
		await delivered();
		// Open all along; the next value replaces the root.
		expect(ts.at(-1)).toEqual({ kind: "value", value: 2, ops: [["r", 2]], retired: false });
		expect(us.at(-1)).toEqual({ kind: "value", value: 3, ops: [["r", 3]], retired: false });
		expect(frames.map(([value]) => value)).toEqual([1, 2]);
		// The throwing derive's owner reports it, once; the derive over it (its source failed) does not.
		expect(errors).toEqual([{ kind: "derive_failed", object: "app.failing", member: "t", error: THREW }]);
	});

	it("give one failure call per episode: a recompute that throws again is quiet; a heal ends the episode", async () => {
		const { failing } = await failingDerives();
		const [t, u] = [changesOf(await failing.t.watch(context)), changesOf(await failing.u.watch(context))];
		for (const n of [1, -1, -2, 3, -3]) {
			await failing.set(n, context);
			await delivered();
		}
		const failed = { kind: "failed", error: THREW };
		expect(t).toEqual([failed, { kind: "value", value: 3, ops: [["r", 3]], retired: false }, failed]);
		expect(u).toEqual([failed, { kind: "value", value: 4, ops: [["r", 4]], retired: false }, failed]);
	});

	it("open a new watch on a failed derive at its last good value, the failure its first call, then the heal", async () => {
		const { failing } = await failingDerives();
		await failing.set(5, context);
		// Lazy: the last good value is the last one computed.
		expect(failing.u.value).toBe(6);
		await failing.set(1, context);
		const [t, u] = [await failing.t.watch(context), await failing.u.watch(context)];
		expect([t.value, u.value]).toEqual([5, 6]);
		const [ts, us] = [changesOf(t), changesOf(u)];
		await delivered();
		await failing.set(-1, context);
		await failing.set(7, context);
		await delivered();
		const failed = { kind: "failed", error: THREW };
		expect(ts).toEqual([failed, { kind: "value", value: 7, ops: [["r", 7]], retired: false }]);
		expect(us).toEqual([failed, { kind: "value", value: 8, ops: [["r", 8]], retired: false }]);
	});

	it("report once per failure episode, also when nothing watches (a lazy derive fails when read)", async () => {
		const { failing, errors } = await failingDerives();
		await failing.set(1, context);
		expect(() => failing.t.value).toThrow(THREW);
		expect(() => failing.t.value).toThrow(THREW);
		await failing.set(-1, context);
		expect(() => failing.t.value).toThrow(THREW);
		expect(errors).toHaveLength(1);
		await failing.set(2, context);
		expect(failing.t.value).toBe(2);
		await failing.set(1, context);
		expect(() => failing.t.value).toThrow(THREW);
		expect(errors).toHaveLength(2);
	});

	it("fold a failure and a value for a busy listener: the value replaces the failure, as a root replacement", async () => {
		const { failing } = await failingDerives();
		const watch = await failing.t.watch(context);
		const calls: unknown[] = [];
		const gate = Promise.withResolvers<void>();
		watch.start(async (call) => {
			calls.push(call);
			if (calls.length === 1) await gate.promise;
		});
		await failing.set(5, context);
		await delivered();
		await failing.set(1, context);
		await failing.set(6, context);
		gate.resolve();
		await delivered();
		expect(calls).toEqual([
			{ kind: "value", value: 5, ops: [["r", 5]], retired: false },
			{ kind: "value", value: 6, ops: [["r", 6]], retired: false },
		]);
	});
});

const THREW = new Error("t threw");

/** `app.failing`: `t` throws while `n` is 1 or negative, `u` is `t + 1`, `v` is `n`; the host's reports collected. */
async function failingDerives() {
	const Failing = local("app.failing", {
		version: 1,
		params: {},
		members: { t: int(), u: int(), v: int(), set: method(int()) },
	});
	const { host, errors } = await loaded((h) =>
		h.serve(Failing, (_, self) => {
			const num = self.document(Num);
			const t = self.derive([num], ([v]) => {
				if (v.n === 1 || v.n < 0) throw THREW;
				return v.n;
			});
			return {
				t,
				u: self.derive([t], ([x]) => x + 1),
				v: self.derive([num], ([x]) => x.n),
				set: async (n, ctx) => {
					await num.change((draft) => {
						draft.n = n;
					}, ctx);
					return null;
				},
			};
		}),
	);
	const failing = await host.get(Failing, {}, context);
	return { host, failing, errors };
}

describe("GC", () => {
	it("a detached derive is not held by its former sources", async () => {
		const Viewer = local("app.viewer", { version: 1, params: { id: int() }, members: { label: int() } });
		const refs: WeakRef<object>[] = [];
		const { host } = await loaded((h) => {
			h.serve(Store, (_, self) => serveStore(self));
			h.serve(Viewer, (_, self) => {
				const label = self.derive([self.get(Store, {}).n], ([n]) => n);
				refs.push(new WeakRef(label));
				return { label };
			});
		});
		const store = await host.get(Store, {}, context);
		(await host.get(Viewer, { id: 1 }, context)).release();
		await store.set(1, context);
		await expectCollected(...refs);
	});

	it("a watch open on a failed derive keeps nothing more: it ends with its reference, and a retained one holds no source", async () => {
		const Paged = local("app.paged", {
			version: 1,
			params: { id: int() },
			members: { t: int(), set: method(int()) },
		});
		const refs: WeakRef<object>[] = [];
		const { host } = await loaded((h) =>
			h.serve(Paged, (_, self) => {
				const num = self.document(Num);
				const t = self.derive([num], ([v]) => {
					if (v.n === 1) throw THREW;
					return v.n;
				});
				refs.push(new WeakRef(t), new WeakRef(num));
				return {
					t,
					set: async (n, ctx) => {
						await num.change((draft) => {
							draft.n = n;
						}, ctx);
						return null;
					},
				};
			}),
		);
		const paged = await host.get(Paged, { id: 1 }, context);
		const watch = await paged.t.watch(context);
		const calls = changesOf(watch);
		await paged.set(1, context);
		await delivered();
		expect(calls).toEqual([{ kind: "failed", error: THREW }]);
		paged.release();
		expect(await watch.closed).toEqual({ kind: "ended" });
		// `watch` stays referenced here.
		await expectCollected(...refs);
		void watch;
		await host.close(context);
	});
});

describe("GC of handed-out errors", () => {
	it("a failure call's fresh error kept by its listener keeps nothing of its host once the host closes", async () => {
		const Fresh = local("app.fresh", { version: 1, params: {}, members: { t: int(), set: method(int()) } });
		const refs: WeakRef<object>[] = [];
		const kept: unknown[] = [];
		await (async () => {
			const { host } = await loaded((h) =>
				h.serve(Fresh, (_, self) => {
					const num = self.document(Num);
					const t = self.derive([num], ([v]) => {
						// A fresh error: its stack's frames hold the derive, the document and the attempt.
						if (v.n === 1) throw new Error("fresh");
						return v.n;
					});
					refs.push(new WeakRef(t), new WeakRef(num), new WeakRef(self));
					return {
						t,
						set: async (n, ctx) => {
							await num.change((draft) => {
								draft.n = n;
							}, ctx);
							return null;
						},
					};
				}),
			);
			refs.push(new WeakRef(host));
			const fresh = await host.get(Fresh, {}, context);
			(await fresh.t.watch(context)).start(async (call) => {
				if (call.kind === "failed") kept.push(call.error);
			});
			await fresh.set(1, context);
			await delivered();
			await host.close(context);
		})();
		expect(kept).toHaveLength(1);
		await expectCollected(...refs);
	});
});

describe("what a failed derive keeps (hot swap)", () => {
	/** A maker of errors of a class of its own (a plugin's), whose getter keeps `code`: a weak reference to `code`. */
	function thrower(message: string): { readonly make: () => Error; readonly code: WeakRef<object> } {
		const code = { message };
		class ComputeError extends Error {
			get detail(): string {
				return code.message;
			}
		}
		return { make: () => new ComputeError(code.message), code: new WeakRef(code) };
	}

	it("keeps every failure of an episode as an inert copy: what made each is collected while it stays failed", async () => {
		const reports: unknown[] = [];
		const batch = new Batch(() => {}, undefined);
		let make: (() => Error) | undefined;
		const derived = new Derive(
			[],
			() => {
				throw make!();
			},
			batch,
		);
		derived.attach(
			(input) => input as Source,
			(error) => void reports.push(error),
		);
		const fail = (message: string): WeakRef<object> => {
			const made = thrower(message);
			make = made.make;
			derived.invalidate();
			expect(derived.start().kind).toBe("failed");
			make = undefined;
			return made.code;
		};
		const first = fail("first");
		const second = fail("second");
		// Reported once (the episode's first, the error itself); the second is only kept.
		expect(reports).toHaveLength(1);
		reports.length = 0;
		await expectCollected(first, second);
		expect(() => derived.value).toThrow("second");
	});

	it("keeps a source's throw as an inert copy, and the source keeps its own", async () => {
		const batch = new Batch(() => {}, undefined);
		let make: (() => Error) | undefined;
		const source = new Derive(
			[],
			() => {
				throw make!();
			},
			batch,
		);
		const derived = new Derive([source], ([value]) => value as JsonValue, batch);
		source.attach(
			(input) => input as Source,
			() => {},
		);
		derived.attach(
			(input) => input as Source,
			() => {},
		);
		const code = (() => {
			const made = thrower("source");
			make = made.make;
			expect(derived.start().kind).toBe("failed");
			make = undefined;
			return made.code;
		})();
		await expectCollected(code);
		expect(() => derived.value).toThrow("source");
	});
});

describe("what a derive's watch is told of a failure (hot swap)", () => {
	it("a watch busy with an earlier call is told the stored copy: the thrower's code is collected while it waits", async () => {
		const batch = new Batch(() => {}, undefined);
		let current: Error | undefined;
		const source = new Derive(
			[],
			() => {
				if (current !== undefined) throw current;
				return 1;
			},
			batch,
		);
		source.attach(
			(input) => input as Source,
			() => {},
		);
		const watch = await source.watch(context);
		const code = (() => {
			const code = { generation: 0 };
			class OwnError extends Error {
				get generation(): number {
					return code.generation;
				}
			}
			current = new OwnError("bad");
			batch.commit(() => source.invalidate(), context);
			current = undefined;
			return new WeakRef(code);
		})();
		// The failure call waits for the watch to start: what it holds meanwhile is the copy.
		await expectCollected(code);
		const told: unknown[] = [];
		watch.start(async (call) => {
			if (call.kind === "failed") told.push(call.error);
		});
		await delivered();
		expect(told.map((error) => [(error as Error).constructor, (error as Error).name])).toEqual([[Error, "Error"]]);
		await watch.stop();
	});

	it("a member derived through a registry entry: a listener still busy holds no retired provider's error", async () => {
		const Command = defineRegistry<() => number, () => number>("gc.command", { version: 1 });
		const Reader = local("gc.reader", { version: 1, params: {}, members: { n: int() } });
		const reader = {
			name: "@gc/reader",
			facet: defineFacet((h) =>
				h.serve(Reader, (_, self) => ({ n: self.derive([self.registry(Command)], ([call]) => call()) })),
			),
		};
		const provider = (generation: number) => {
			const code = { generation };
			class OwnError extends Error {
				get generation(): number {
					return code.generation;
				}
			}
			const run = (): number => {
				if (code.generation >= 2) throw new OwnError("bad");
				return code.generation;
			};
			const facet = defineFacet((h) => h.serve(Command, { compose: () => run }));
			return { plugins: [{ name: "@gc/provider", facet }, reader], code: new WeakRef(code) };
		};
		const host = createHost({ onError: () => {} });
		await host.load(provider(0).plugins, context);
		const ref = await host.get(Reader, {}, context);
		const watch = await ref.n.watch(context);
		const busy = Promise.withResolvers<void>();
		const started = Promise.withResolvers<unknown>();
		const told = Promise.withResolvers<unknown>();
		watch.start(async (call) => {
			if (call.kind === "value") {
				started.resolve(call.value);
				await busy.promise;
			} else told.resolve(call.error);
		});
		const reload = async (generation: number): Promise<WeakRef<object>> => {
			const { plugins, code } = provider(generation);
			await host.reload(plugins, context);
			await delivered();
			return code;
		};
		await reload(1);
		expect(await started.promise).toBe(1);
		const second = await reload(2);
		await reload(3);
		expect(() => ref.n.value).toThrow("bad");
		await expectCollected(second);
		busy.resolve();
		expect(((await told.promise) as Error).constructor).toBe(Error);
		await watch.stop();
		ref.release();
		await host.close(context);
	});
});

describe("mapShared", () => {
	it("maps an object element once while it stays the same object; primitives every time", () => {
		const f = vi.fn((x: { n: number } | number) => (typeof x === "number" ? x : x.n));
		const map = mapShared(f);
		const a = { n: 1 };
		const b = { n: 2 };
		expect(map([a, b, 3])).toEqual([1, 2, 3]);
		expect(map([a, { n: 2 }, 3])).toEqual([1, 2, 3]);
		expect(f.mock.calls.map(([x]) => x)).toEqual([a, b, 3, { n: 2 }, 3]);
	});

	it("keeps no element alive in its cache", async () => {
		const map = mapShared((note: { text: string }) => ({ text: note.text }));
		const refs = (() => {
			const note = { text: "t" };
			const [result] = map([note]);
			return [new WeakRef(note), new WeakRef(result!)];
		})();
		await expectCollected(...refs);
		expect(map([{ text: "u" }])).toEqual([{ text: "u" }]);
	});

	it("returns the previous result object for an unchanged element", () => {
		const strip = mapShared((note: { text: string; at: number }) => ({ text: note.text }));
		const note = { text: "t", at: 1 };
		expect(strip([note])[0]).toBe(strip([note, { text: "u", at: 2 }])[0]);
	});
});

const ListV1 = defineDocument("list", {
	schema: obj({ items: arr(str()) }),
	version: 1,
	initial: () => ({ items: [] }),
});

describe("the retired flag", () => {
	it("a derive over a retired source publishes retired: true although its value and ops are unchanged (rule 21)", async () => {
		let list: SingletonHandle<{ items: string[] }> | undefined;
		let many: Watchable<boolean> | undefined;
		let twice: Watchable<boolean> | undefined;
		await restartable(objects, (_, self) => {
			list = self.document(ListV1);
			many = self.derive([list], ([value]) => value.items.length > 1);
			twice = self.derive([many], ([value]) => !value);
		});
		await list!.change((draft) => void draft.items.push("a"), context);
		const manys = changesOf(await many!.watch(context));
		const twices = changesOf(await twice!.watch(context));
		await list!.retire(context);
		await delivered();
		expect(manys).toEqual([{ kind: "value", value: false, ops: [], retired: true }]);
		expect(twices).toEqual([{ kind: "value", value: true, ops: [], retired: true }]);
		await list!.change((draft) => void draft.items.push("a", "b"), context);
		await delivered();
		expect(manys.at(-1)).toEqual({ kind: "value", value: true, ops: [["r", true]], retired: false });
	});

	it("a retirement while the derive is failed travels with its next good value", async () => {
		const Gate = defineDocument("gate", { schema: obj({ on: int() }), version: 1, initial: () => ({ on: 0 }) });
		let num: SingletonHandle<{ n: number }> | undefined;
		let gate: SingletonHandle<{ on: number }> | undefined;
		let n: Watchable<number> | undefined;
		await restartable(objects, (_, self) => {
			num = self.document(Num);
			gate = self.document(Gate);
			n = self.derive([num, gate], ([v, g]) => {
				if (g.on === 1 && v.n === 0) throw THREW;
				return v.n;
			});
		});
		await num!.change((draft) => {
			draft.n = 1;
		}, context);
		await gate!.change((draft) => {
			draft.on = 1;
		}, context);
		const calls = changesOf(await n!.watch(context));
		// The retirement makes `n` 0 again, which throws.
		await num!.retire(context);
		await num!.change((draft) => {
			draft.n = 2;
		}, context);
		await delivered();
		expect(calls).toEqual([
			{ kind: "failed", error: THREW },
			{ kind: "value", value: 2, ops: [["r", 2]], retired: true },
		]);
	});

	it("a retirement visits each derive of a diamond once, not once per path (40 derives)", async () => {
		let list: SingletonHandle<{ items: string[] }> | undefined;
		let bottom: Watchable<number> | undefined;
		await restartable(objects, (_, self) => {
			list = self.document(ListV1);
			let previous: Watchable<number> = self.derive([list], ([value]) => value.items.length);
			// 13 layers of two derives joined by a third: 2^13 paths from the top to the bottom.
			for (let layer = 0; layer < 13; layer++) {
				const left = self.derive([previous], ([n]) => n + 1);
				const right = self.derive([previous], ([n]) => n + 2);
				previous = self.derive([left, right], ([a, b]) => a + b);
			}
			bottom = previous;
		});
		await list!.change((draft) => void draft.items.push("a"), context);
		const frames = changesOf(await bottom!.watch(context));
		const visits = vi.spyOn(Derive.prototype, "sourceRetired");
		try {
			await list!.retire(context);
			await delivered();
			expect(visits.mock.calls.length).toBeLessThan(100);
		} finally {
			visits.mockRestore();
		}
		expect(frames.at(-1)).toMatchObject({ retired: true });
	});
});

describe("following its sources (ERNDL-1242)", () => {
	it("follows each source while something follows it, through chains and diamonds, once per follower edge", async () => {
		const { source, batch } = await cell();
		const left = new Derive([source], ([n]) => (n as number) + 1, batch);
		const right = new Derive([source], ([n]) => (n as number) + 2, batch);
		const top = new Derive([left, right], ([a, b]) => (a as number) + (b as number), batch);
		for (const derive of [left, right, top])
			derive.attach(
				(input) => input as Source,
				() => {},
			);
		expect(source.followers).toBe(0);
		const subscriber: Subscriber = { advance: () => {}, end: () => {}, endAfterDelivery: () => {} };
		top.subscribe(subscriber);
		expect([top.followers, left.followers, right.followers, source.followers]).toEqual([1, 1, 1, 2]);
		top.follow();
		// Only the first follower is passed down.
		expect(source.followers).toBe(2);
		top.unfollow();
		top.unsubscribe(subscriber);
		expect([left.followers, right.followers, source.followers]).toEqual([0, 0, 0]);
	});

	it("follows its sources from its attachment when followed before it, and lets go of them when detached", async () => {
		const { source, batch } = await cell();
		const derive = new Derive([source], ([n]) => n as number, batch);
		derive.follow();
		expect(source.followers).toBe(0);
		derive.attach(
			(input) => input as Source,
			() => {},
		);
		expect(source.followers).toBe(1);
		derive.detach(new Error("ended"));
		expect(source.followers).toBe(0);
	});

	it("keeps its value when nothing follows it any more, and its next change still marks a derive that read it", async () => {
		const { source, batch } = await cell();
		const inner = new Derive([source], ([n]) => n as number, batch);
		const outer = new Derive([inner], ([n]) => (n as number) * 10, batch);
		inner.attach(
			(input) => input as Source,
			() => {},
		);
		outer.attach(
			(input) => input as Source,
			() => {},
		);
		inner.follow();
		expect(outer.value).toBe(10);
		inner.unfollow();
		batch.commit(() => source.put(2), context);
		expect(outer.value).toBe(20);
	});
});

/** A source with no value until `put`, failing with `fail` (a reader's source before its first run, ERNDL-1242). */
class Loading extends FramedSource {
	put(value: JsonValue): void {
		this.set(value);
	}

	fail(error: unknown): void {
		this.failWith(error);
	}
}

/** A derive over a source that has no value yet, followed by a subscriber recording its calls, and their batch. */
function overLoading(compute: (values: readonly unknown[]) => JsonValue = ([value]) => value as JsonValue) {
	const reports: unknown[] = [];
	const batch = new Batch(() => {}, undefined);
	const owner: FramedOwner = { label: "loading", report: () => {} };
	const source = new Loading(batch, owner);
	const derive = new Derive([source], compute, batch);
	derive.attach(
		(input) => input as Source,
		(error) => reports.push(error),
	);
	const calls: unknown[] = [];
	derive.subscribe({ advance: (call) => void calls.push(call), end: () => {}, endAfterDelivery: () => {} });
	return { source, derive, batch, calls, reports };
}

describe("a derive's availability (ERNDL-1242)", () => {
	it("over a source with no value has none: nothing reported, no failure call, its start says so", () => {
		const { derive, calls, reports } = overLoading();
		expect(derive.start()).toMatchObject({ kind: "none" });
		expect(() => derive.value).toThrow("read before its first value");
		expect([calls, reports]).toEqual([[], []]);
	});

	it("tells a first failure of its source to a subscriber waiting for its first outcome, then the value whole", () => {
		const { source, derive, batch, calls } = overLoading();
		void derive.start();
		const error = new Error("first run failed");
		batch.commit(() => source.fail(error), context);
		expect(calls).toEqual([{ kind: "failed", error }]);
		batch.commit(() => source.fail(new Error("again")), context);
		expect(calls).toHaveLength(1);
		batch.commit(() => source.put(2), context);
		expect(calls[1]).toMatchObject({ kind: "value", value: 2, ops: [["r", 2]] });
	});

	// Astra, ERNDL-1797 review round 1: read mid-batch, a derive gains a last good value though its frame is a failure
	// its subscribers were told already.
	it("opens a watch waiting through its failure when a read mid-batch gave it a last good value", async () => {
		const { source, derive, batch, calls } = overLoading(([value]) => {
			if (value === "bad") throw new Error("compute threw");
			return value as JsonValue;
		});
		void derive.start();
		batch.commit(() => source.fail(new Error("first run failed")), context);
		let opened: unknown = "pending";
		const watching = derive.watch(context).then((watch) => {
			opened = watch.value;
			return watch;
		});
		await delivered();
		expect(opened).toBe("pending");
		batch.commit(() => {
			source.put("good");
			// Computed now, in the batch: its last good value.
			expect(derive.value).toBe("good");
			source.put("bad");
		}, context);
		const watch = await watching;
		expect(watch.value).toBe("good");
		// The subscriber told the first failure gets no second one.
		expect(calls.map((call) => (call as { kind: string }).kind)).toEqual(["failed"]);
		await watch.stop();
	});

	// Astra, ERNDL-1797 review round 2: a repeated failure after a value tells no subscriber to check again.
	it("walks none of 50 open watches for 20 repeated failures of its compute after a value", async () => {
		const Counter = local("app.counter", { version: 1, params: {}, members: { value: int(), write: method(int()) } });
		const { host } = await loaded((h) =>
			h.serve(Counter, (_params, self) => {
				const n = self.writable(0);
				return {
					value: self.derive([n], ([v]) => {
						if (v !== 0) throw new Error("unavailable");
						return 0;
					}),
					write: async (v) => {
						n.set(v);
						return null;
					},
				};
			}),
		);
		const counter = await host.get(Counter, {}, context);
		const watches = await Promise.all(Array.from({ length: 50 }, () => counter.value.watch(context)));
		let probes = 0;
		for (const watch of watches)
			Object.defineProperty(watch, "recheck", {
				get: () => {
					probes++;
					return undefined;
				},
			});
		const calls = watches.map((watch) => changesOf(watch));
		for (let v = 1; v <= 21; v++) await counter.write(v, context);
		await delivered();
		expect(calls.every((each) => each.length === 1 && each[0]?.kind === "failed")).toBe(true);
		expect(probes).toBe(0);
		await host.close(context);
	});

	it("tells a first failure of its own compute once its source has a value, and reports it", () => {
		const error = new Error("compute threw");
		const { source, derive, batch, calls, reports } = overLoading(() => {
			throw error;
		});
		void derive.start();
		batch.commit(() => source.put(1), context);
		expect(calls).toEqual([{ kind: "failed", error }]);
		expect(reports).toEqual([error]);
	});

	it("lets go of its last good value once nothing follows it (GC)", async () => {
		const batch = new Batch(() => {}, undefined);
		const owner: FramedOwner = { label: "loading", report: () => {} };
		const source = new Loading(batch, owner);
		let fail = false;
		const derive = new Derive(
			[source],
			([value]) => {
				if (fail) throw new Error("compute threw");
				return { rows: [value as JsonValue] };
			},
			batch,
		);
		derive.attach(
			(input) => input as Source,
			() => {},
		);
		const subscriber: Subscriber = { advance: () => {}, end: () => {}, endAfterDelivery: () => {} };
		derive.subscribe(subscriber);
		batch.commit(() => source.put("row"), context);
		const good = new WeakRef(derive.value as object);
		fail = true;
		batch.commit(() => source.put("next"), context);
		// Failed now, it kept its last good value for a watch opened meanwhile; unfollowed, it keeps none.
		derive.unsubscribe(subscriber);
		await expectCollected(good);
	});
});
