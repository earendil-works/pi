import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
	BACKGROUND_CONTEXT,
	type Context,
	BACKGROUND_CONTEXT as context,
	withAbortSignal,
	withCancel,
} from "../../src/context/index.ts";
import {
	arr,
	bool,
	event,
	evolve,
	int,
	keyed,
	local,
	method,
	nul,
	obj,
	remote,
	str,
	whileFollowed,
} from "../../src/contracts/index.ts";
import { broken, ChordError } from "../../src/data/index.ts";
import { defineDocument, type KeyedHandle } from "../../src/documents/index.ts";
import {
	allow,
	createHost,
	defineFacet,
	deny,
	type FacetHost,
	type Host,
	type Reference,
	type RefState,
	type Self,
} from "../../src/host/index.ts";
import { ChordObject } from "../../src/host/object.ts";
import { Binding, followMembers, resolveWatchable } from "../../src/host/reference.ts";
import { memoryLinkPair } from "../../src/link/index.ts";
import { jsonPart } from "../../src/link/internal.ts";
import { Hold } from "../../src/remote/hold.ts";
import { RemoteObject } from "../../src/remote/remote-object.ts";
import { Replica } from "../../src/remote/replica.ts";
import { constant } from "../../src/state/index.ts";
import { FirstOutcomes, type Source } from "../../src/state/internal.ts";
import type { Store } from "../../src/store/index.ts";
import { Read } from "../../src/store/read.ts";
import type { ChordStore } from "../../src/store/store.ts";
import type { NativeWatchable, Watchable, WatchHandle } from "../../src/watch.ts";
import {
	bindHold,
	bindNext,
	changesOf,
	Desk,
	delivered,
	desk,
	EDITOR,
	expectCollected,
	failLive,
	flushed,
	framesOf,
	instancesOf,
	linked,
	loaded,
	memoryStore,
	Notes,
	rawProvider,
	rejection,
	Server,
	settledHeap,
	statesOf,
	type TestPrincipal,
	testCodec,
	tickLabel,
	transported,
	until,
	valuesOf,
	waitLive,
} from "../support.ts";
import { waitFor } from "../wait-for.ts";
import { Board, Store as FollowedStore, followedWorld, serveFollowed } from "./fixtures/followed.ts";

/** Every remote object bound while this file runs, weakly. */
const remoteObjects = instancesOf(RemoteObject, "hold");
const chordObjects = instancesOf(ChordObject, "attempt");

const Doc = defineDocument("doc", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });
const Counter = local("app.counter", { version: 1, params: {}, members: { doc: obj({ n: int() }), bump: method() } });
const Viewer = local("app.viewer", { version: 1, params: { id: int() }, members: { n: int() } });

/** A counter: one document, exposed, and a method that increments it. */
function serveCounter(self: Self) {
	const doc = self.document(Doc);
	return {
		doc,
		bump: async (ctx: typeof context) => {
			await doc.change((draft) => {
				draft.n++;
			}, ctx);
			return null;
		},
	};
}

describe("references", () => {
	it("are hydrated when got; their state members are watchables", async () => {
		const { host } = await loaded((h) => h.serve(Counter, (_, self) => serveCounter(self)));
		const counter = await host.get(Counter, {}, context);
		expect(counter.doc.value).toEqual({ n: 0 });
		const frames = framesOf(await counter.doc.watch(context));
		await counter.bump(context);
		await delivered();
		expect(frames).toEqual([[{ n: 1 }, [["s", ["n"], 1]]]]);
		expect(counter.doc.value).toEqual({ n: 1 });
	});

	it("keep their last state after release, which is idempotent; a watch, a call and a member's source reject released", async () => {
		const { host } = await loaded((h) => h.serve(Counter, (_, self) => serveCounter(self)));
		const counter = await host.get(Counter, {}, context);
		await counter.bump(context);
		counter.release();
		counter.release();
		const released = { code: "released", message: "app.counter: released" };
		// Never read before the release: its last value all the same (every member of the binding).
		expect(counter.doc.value).toEqual({ n: 1 });
		expect(counter.state.value).toMatchObject({ kind: "ended", error: released });
		expect(await rejection(counter.doc.watch(context))).toEqual(released);
		expect(await rejection(counter.bump(context))).toEqual(released);
		expect(() => resolveWatchable(counter.doc)).toThrow("app.counter: released");
	});

	it("keep each member at release as their object has it: a computed derive is not computed again, a dirty one once", async () => {
		const Twice = local("app.twice", { version: 1, params: {}, members: { a: int(), b: int(), set: method(int()) } });
		const computes: string[] = [];
		const { host } = await loaded((h) =>
			h.serve(Twice, (_, self) => {
				const n = self.writable(2);
				const counted = (name: string, factor: number) =>
					self.derive([n], ([v]) => {
						computes.push(name);
						return v * factor;
					});
				return {
					a: counted("a", 2),
					b: counted("b", 3),
					set: async (value) => {
						n.set(value);
						return null;
					},
				};
			}),
		);
		const first = await host.get(Twice, {}, context);
		const second = await host.get(Twice, {}, context);
		expect(first.a.value).toBe(4);
		computes.length = 0;
		first.release();
		// Computed (at activation, or read): taken as they are.
		expect([first.a.value, first.b.value, computes]).toEqual([4, 6, []]);
		// Changed and read by nobody: dirty, each computes once when the release takes it.
		await second.set(3, context);
		second.release();
		expect([second.a.value, second.b.value, computes]).toEqual([6, 9, ["a", "b"]]);
	});

	it("that never had a value throw their end after release", async () => {
		const { host } = await loaded((h) => h.serve(Viewer, ({ id }) => ({ n: constant(id) })));
		// Its object activates after this turn: the reference was never live.
		const viewer = host.hold(Viewer, { id: 1 }, context);
		viewer.release();
		expect(() => viewer.n.value).toThrow("app.viewer: released");
	});

	it("end their watches when released, while other references keep the object", async () => {
		const { host } = await loaded((h) => h.serve(Counter, (_, self) => serveCounter(self)));
		const first = await host.get(Counter, {}, context);
		const second = await host.get(Counter, {}, context);
		const one = await first.doc.watch(context);
		const two = await second.doc.watch(context);
		first.release();
		expect(await one.closed).toEqual({ kind: "ended" });
		const frames = framesOf(two);
		await second.bump(context);
		await delivered();
		expect(frames.map(([value]) => value)).toEqual([{ n: 1 }]);
	});

	it("declared with self.get keep their object alive and are released when the declaring object ends", async () => {
		const Inner = local("app.inner", { version: 1, params: { id: int() }, members: { n: int() } });
		const inner = vi.fn(() => ({ n: constant(1) }));
		const { host } = await loaded((h) => {
			h.serve(Inner, inner);
			h.serve(Viewer, ({ id }, self) => ({ n: self.get(Inner, { id }).n }));
		});
		const viewer = await host.get(Viewer, { id: 1 }, context);
		const direct = await host.get(Inner, { id: 1 }, context);
		direct.release();
		expect(viewer.n.value).toBe(1);
		expect(inner).toHaveBeenCalledTimes(1);
		viewer.release();
		// The viewer's teardown releases its reference in the background.
		await flushed();
		await host.get(Inner, { id: 1 }, context);
		expect(inner).toHaveBeenCalledTimes(2);
	});
});

describe("cycles (Q5)", () => {
	const A = local("a", { version: 1, params: { n: int() }, members: { v: str() } });
	const B = local("b", { version: 1, params: { n: int() }, members: { v: str() } });
	const C = local("c", { version: 1, params: { n: int() }, members: { v: str() } });

	it("fail a two-object cycle with invalid/cycle and keep nothing", async () => {
		const factories = { a: vi.fn(), b: vi.fn() };
		const { host } = await loaded((h) => {
			h.serve(A, ({ n }, self) => {
				factories.a();
				return { v: self.get(B, { n }).v };
			});
			h.serve(B, ({ n }, self) => {
				factories.b();
				return { v: self.get(A, { n }).v };
			});
		});
		expect(await rejection(host.get(A, { n: 1 }, context))).toEqual({
			code: "invalid",
			reason: "cycle",
			message: "dependency cycle: a(1) → b(1) → a(1)",
		});
		await expect(host.get(A, { n: 1 }, context)).rejects.toThrow("dependency cycle");
		expect([factories.a.mock.calls.length, factories.b.mock.calls.length]).toEqual([2, 2]);
	});

	it("fail a three-object cycle", async () => {
		const { host } = await loaded((h) => {
			h.serve(A, ({ n }, self) => ({ v: self.get(B, { n }).v }));
			h.serve(B, ({ n }, self) => ({ v: self.get(C, { n }).v }));
			h.serve(C, ({ n }, self) => ({ v: self.get(A, { n }).v }));
		});
		expect(await rejection(host.get(A, { n: 1 }, context))).toMatchObject({
			message: "dependency cycle: a(1) → b(1) → c(1) → a(1)",
		});
	});

	it("fail an object that gets itself", async () => {
		const { host } = await loaded((h) => h.serve(A, ({ n }, self) => ({ v: self.get(A, { n }).v })));
		expect(await rejection(host.get(A, { n: 1 }, context))).toMatchObject({
			message: "dependency cycle: a(1) → a(1)",
		});
	});
});

describe("GC", () => {
	// AbortSignal.any keeps cleanup entries per call while its sources live before Node 24.16.0 (nodejs/node#62367): a
	// call's signal is linked to its reference and its attempt only until it settles.
	it.each([
		["without a caller's signal", () => context],
		["with a long-lived caller's signal", () => withAbortSignal(new AbortController().signal, context)],
	])("10,000 calls on one reference retain flat memory, %s", async (_case, caller) => {
		const { host } = await loaded((h) => h.serve(Counter, (_, self) => serveCounter(self)));
		const counter = await host.get(Counter, {}, context);
		const calls = caller();
		const run = async () => {
			for (let i = 0; i < 10_000; i++) await counter.bump(calls);
		};
		await run();
		const before = await settledHeap();
		await run();
		// The leak retained about 350 B per call; a document commit itself retains nothing.
		expect((await settledHeap()) - before).toBeLessThan(500_000);
	});

	it("a released reference keeps neither its contract nor its object, only its last values", async () => {
		const objects: WeakRef<object>[] = [];
		const { host } = await loaded((h) =>
			h.serve(Viewer, ({ id }, self) => {
				objects.push(new WeakRef(self));
				return { n: constant(id) };
			}),
		);
		const { reference, contract } = await (async () => {
			// The caller's own declaration, equal to the served one.
			const Same = local("app.viewer", { version: 1, params: { id: int() }, members: { n: int() } });
			const reference = await host.get(Same, { id: 1 }, context);
			await reference.n.watch(context);
			reference.release();
			return { reference, contract: new WeakRef(Same) };
		})();
		await expectCollected(contract, ...objects);
		expect(reference.n.value).toBe(1);
	});

	it("a released reference whose state was read keeps no host", async () => {
		const { reference, host } = await (async () => {
			const { host } = await loaded((h) => h.serve(Viewer, ({ id }) => ({ n: constant(id) })));
			const reference = await host.get(Viewer, { id: 1 }, context);
			expect(reference.state.value).toEqual({ kind: "live" });
			await (await reference.state.watch(context)).stop();
			reference.release();
			return { reference, host: new WeakRef(host) };
		})();
		await expectCollected(host);
		expect(reference.state.value).toMatchObject({ kind: "ended", error: { code: "released" } });
		// Never read, kept as a plain value: no source, instance or batch (which keeps the host).
		expect(reference.n.value).toBe(1);
	});

	it("a released reference whose state was read after a failure keeps neither the failure's error nor the host", async () => {
		const { reference, refs } = await (async () => {
			const { host } = await loaded((h) =>
				h.serve(Viewer, (_, self) => {
					self.open(
						async () => {
							throw broken(new Error("no configuration"));
						},
						() => {},
					);
					return { n: constant(1) };
				}),
			);
			const reference = host.hold(Viewer, { id: 1 }, context);
			await flushed();
			const state = reference.state.value;
			if (state.kind !== "failed") throw new Error("expected a failure");
			const refs = [new WeakRef(state.cause.error), new WeakRef(host)];
			reference.release();
			return { reference, refs };
		})();
		await expectCollected(...refs);
		expect(reference.state.value).toMatchObject({ kind: "ended", error: { code: "released" } });
	});

	it("a hold released while it waits unbound keeps nothing: the reference and its contract leave the index and its clock", async () => {
		const host = createHost({ onError: () => {} });
		await host.load([], context);
		const refs = (() => {
			const Same = local("app.viewer", { version: 1, params: { id: int() }, members: { n: int() } });
			const reference = host.hold(Same, { id: 1 }, context);
			reference.release();
			return [new WeakRef(reference), new WeakRef(Same)];
		})();
		await expectCollected(...refs);
		expect(host).toBeDefined();
	});

	it("a released hold keeps neither its object, nor its state's watches, nor a remote object without a link", async () => {
		const objects: WeakRef<object>[] = [];
		const { host } = await loaded((h) =>
			h.serve(Viewer, ({ id }, self) => {
				objects.push(new WeakRef(self));
				self.open(
					() => new Promise(() => {}),
					() => {},
				);
				return { n: constant(id) };
			}),
		);
		const client = createHost({ onError: () => {} });
		await client.load([], context);
		const { refs, held } = await (async () => {
			const made = remoteObjects.length;
			const local = host.hold(Viewer, { id: 1 }, context);
			const remote = client.hold(Notes, { session: "S1" }, context);
			const watches = [await local.state.watch(context), await remote.state.watch(context)];
			// A member watch waiting for the first value, and a parked call: both rejected by the release.
			const waits = [local.n.watch(context).catch(() => {}), remote.wait(context).catch(() => {})];
			local.release();
			remote.release();
			await Promise.all(waits);
			const refs = [...watches.map((watch) => new WeakRef(watch)), ...remoteObjects.slice(made)];
			return { refs, held: [local, remote] };
		})();
		await expectCollected(...objects, ...refs);
		expect(held).toHaveLength(2);
	});
});

describe("release", () => {
	it("rejects the calls made through the reference with released and aborts their handlers' contexts", async () => {
		const Slow = local("app.slow", { version: 1, params: {}, members: { wait: method() } });
		const aborted: unknown[] = [];
		const { host } = await loaded((h) =>
			h.serve(Slow, () => ({
				wait: (ctx) =>
					new Promise((resolve) =>
						ctx.abortSignal?.addEventListener("abort", () => {
							aborted.push(ctx.abortSignal?.reason);
							resolve(null);
						}),
					),
			})),
		);
		const first = await host.get(Slow, {}, context);
		const second = await host.get(Slow, {}, context);
		const pending = first.wait(context);
		const other = second.wait(context);
		first.release();
		expect(await rejection(pending)).toEqual({ code: "released", message: "app.slow: released" });
		expect(aborted).toHaveLength(1);
		second.release();
		await other.catch(() => {});
		expect(aborted).toHaveLength(2);
	});

	it("after the object ended, reads keep its last values and watches and calls carry the end's reason; the holder's own release has none", async () => {
		const Ended = local("app.ended", { version: 1, params: {}, members: { n: int(), m: method() } });
		const { host } = await loaded((h) => h.serve(Ended, () => ({ n: constant(1), m: async () => null })));
		const ended = await host.get(Ended, {}, context);
		const released = await host.get(Ended, {}, context);
		released.release();
		await host.close(context);
		const reasonOf = (error: unknown) => {
			const { code, reason } = error as ChordError;
			return `${code}/${reason}`;
		};
		const endOf = (state: RefState) => (state.kind === "ended" ? reasonOf(state.error) : state.kind);
		expect([
			ended.n.value,
			endOf(ended.state.value),
			reasonOf(await ended.n.watch(context).catch((error: unknown) => error)),
			reasonOf(await ended.m(context).catch((error: unknown) => error)),
		]).toEqual([1, "released/ended", "released/ended", "released/ended"]);
		expect([released.n.value, endOf(released.state.value)]).toEqual([1, "released/undefined"]);
	});
});

describe("remote references", () => {
	it("have the plain members always and the grantable ones while granted; granted is empty before live, the last after the release", async () => {
		const Two = remote("app.two", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int(), m: int() },
			methods: { bump: method() },
			ticks: { counter: { gives: ["n", "bump"] }, export: { label: tickLabel("export") } },
		});
		const Holder = local("app.holder", { version: 1, params: {}, members: { n: int() } });
		const seen: unknown[] = [];
		const owner = { kind: "owner" } as const;
		const host = createHost<typeof owner>({ address: Server(), principal: owner, onError: () => {} });
		const facet = defineFacet<typeof owner>((h) => {
			h.serve(Two, () => ({ n: () => constant(0), m: constant(1), bump: async () => null }), {
				admit: () => constant(allow({ granted: ["export"] })),
			});
			h.serve(Holder, (_, self) => {
				const two = self.get(Two, {});
				seen.push(Object.keys(two).sort());
				// In a factory the dependency is not bound yet: every member is there, nothing granted (slice 15 §1.4).
				seen.push([typeof two.n, typeof two.bump, [...two.granted]]);
				return { n: constant(1) };
			});
		});
		await host.load([{ name: "@test/app", facet }], context);
		expect(seen).toEqual([
			["bump", "granted", "m", "n", "release", "retry", "state"],
			["object", "function", []],
		]);
		const two = await host.get(Two, {}, context);
		expect([two.n, two.bump, [...two.granted], two.m.value]).toEqual([undefined, undefined, ["export"], 1]);
		two.release();
		expect([two.n, two.bump, [...two.granted], two.m.value]).toEqual([undefined, undefined, ["export"], 1]);
	});
});

describe("a given member its last grant lacks, at its reference's end (ERNDL-1536)", () => {
	const Two = remote("test.two", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { n: int() },
		ticks: { counter: { gives: ["n"] } },
	});

	/** A reference to `Two` bound without its tick, and the handle of `n` taken before its first binding. */
	async function ungranted() {
		const h = createHost<TestPrincipal>({ address: Server(), principal: { kind: "owner" }, onError: () => {} });
		const facet = defineFacet<TestPrincipal>((host) =>
			host.serve(Two, () => ({ n: () => constant(7) }), { admit: () => constant(allow({})) }),
		);
		await h.load([], context);
		const ref = h.hold(Two, {}, context);
		// Before its first binding every given member is there (slice 15 §1.4).
		const n = ref.n!;
		await h.reload([{ name: "@test/app", facet }], context);
		await waitLive(ref);
		return { h, ref, n };
	}

	// Astra, round 1: the end walked the last grant's members only, so the handle's own failure became the end's error.
	it("read before the release, keeps its own failure after it, its getter answering undefined", async () => {
		const { h, ref, n } = await ungranted();
		expect(() => n.value).toThrow(/has not granted/);
		ref.release();
		expect(() => n.value).toThrow(/has not granted/);
		expect(ref.n).toBeUndefined();
		await h.close(context);
	});

	// Astra, round 1 (part C): a handle never read made no source, so the end had nothing of it to keep.
	it("never read before the release, fails after it as it would have before", async () => {
		const { h, ref, n } = await ungranted();
		ref.release();
		expect(() => n.value).toThrow('test.two has not granted "n"');
		expect(ref.n).toBeUndefined();
		await h.close(context);
	});

	// Opus, round 1 (part C recheck): the member's source ended with nothing kept, so what follows it read the end.
	it("its source keeps the not-granted failure after the release, as the reference's reads do", async () => {
		const { h, ref, n } = await ungranted();
		const source = resolveWatchable(n)!;
		expect(() => source.value).toThrow('test.two has not granted "n"');
		ref.release();
		expect(() => n.value).toThrow('test.two has not granted "n"');
		expect(() => source.value).toThrow('test.two has not granted "n"');
		await h.close(context);
	});

	// Astra, round 1 (part C recheck): a live object's derive wired over the member before its tick was taken back.
	it("a live derive over it keeps the not-granted failure when the reference ends", async () => {
		const Leaf = remote("test.leaf", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int() },
			ticks: { counter: { gives: ["n"] } },
		});
		const Reader = local("test.reader", { version: 1, params: {}, members: { plus: int() } });
		const Prefs = local("test.prefs", { version: 1, params: {}, members: { on: bool(), off: method() } });
		const h = createHost<TestPrincipal>({ address: Server(), principal: { kind: "owner" }, onError: () => {} });
		let dep!: Reference<typeof Leaf>;
		const facet = defineFacet<TestPrincipal>((f) => {
			f.serve(Prefs, (_, self) => {
				const on = self.writable(true);
				return {
					on: self.derive([on], ([value]) => value),
					off: async () => {
						on.set(false);
						return null;
					},
				};
			});
			f.serve(Leaf, () => ({ n: () => constant(7) }), {
				admit: (_, __, self) =>
					self.derive([self.get(Prefs, {}).on], ([on]) => (on ? allow({ granted: ["counter"] }) : allow({}))),
			});
			f.serve(Reader, (_, self) => {
				dep = self.get(Leaf, {});
				return { plus: self.derive([dep.n!], ([n]) => n + 1) };
			});
		});
		try {
			await h.load([{ name: "@test/app", facet }], context);
			const reader = await h.get(Reader, {}, context);
			const n = dep.n!;
			expect(reader.plus.value).toBe(8);
			await (await h.get(Prefs, {}, context)).off(context);
			await waitFor(() => expect(dep.state.value.kind === "live" && dep.n === undefined).toBe(true));
			expect(() => reader.plus.value).toThrow('test.leaf has not granted "n"');
			dep.release();
			expect(reader.state.value.kind).toBe("live");
			expect(() => n.value).toThrow('test.leaf has not granted "n"');
			expect(() => reader.plus.value).toThrow('test.leaf has not granted "n"');
		} finally {
			await h.close(context);
		}
	});

	// Astra, round 1 (recheck 2): the not-granted error made at the end kept the closed host through its stack's frames.
	it("a released re-exposure of it keeps the not-granted failure but not the closed host (GC)", async () => {
		const Leaf = remote("test.leaf", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int() },
			ticks: { counter: { gives: ["n"] } },
		});
		const Reader = local("test.reader", { version: 1, params: {}, members: { plus: int() } });
		const Prefs = local("test.prefs", { version: 1, params: {}, members: { on: bool(), off: method() } });
		const { reader, closed } = await (async () => {
			const h = createHost<TestPrincipal>({ address: Server(), principal: { kind: "owner" }, onError: () => {} });
			let dep!: Reference<typeof Leaf>;
			const facet = defineFacet<TestPrincipal>((f) => {
				f.serve(Prefs, (_, self) => {
					const on = self.writable(true);
					return {
						on: self.derive([on], ([value]) => value),
						off: async () => {
							on.set(false);
							return null;
						},
					};
				});
				f.serve(Leaf, () => ({ n: () => constant(7) }), {
					admit: (_, __, self) =>
						self.derive([self.get(Prefs, {}).on], ([on]) => (on ? allow({ granted: ["counter"] }) : allow({}))),
				});
				f.serve(Reader, (_, self) => {
					dep = self.get(Leaf, {});
					return { plus: dep.n! };
				});
			});
			try {
				await h.load([{ name: "@test/app", facet }], context);
				const reader = await h.get(Reader, {}, context);
				expect(reader.plus.value).toBe(7);
				await (await h.get(Prefs, {}, context)).off(context);
				await waitFor(() => expect(dep.state.value.kind === "live" && dep.n === undefined).toBe(true));
				dep.release();
				reader.release();
				return { reader, closed: new WeakRef(h) };
			} finally {
				await h.close(context);
			}
		})();
		await expectCollected(closed);
		expect(() => reader.plus.value).toThrow('test.leaf has not granted "n"');
	});

	// Astra, round 1 (part C recheck): denied on its first admission, it never had a live grant that could lack a member.
	it("a reference never live (denied first) has no last grant: a handle reads the end's error", async () => {
		const h = createHost<TestPrincipal>({ address: Server(), principal: { kind: "owner" }, onError: () => {} });
		const facet = defineFacet<TestPrincipal>((f) =>
			f.serve(Two, () => ({ n: () => constant(7) }), { admit: () => constant(deny("not admitted")) }),
		);
		try {
			await h.load([], context);
			const ref = h.hold(Two, {}, context);
			const n = ref.n!;
			await h.reload([{ name: "@test/app", facet }], context);
			await waitFor(() => expect(ref.state.value.kind).toBe("failed"));
			expect(() => n.value).toThrow("not admitted");
			ref.release();
			expect(() => n.value).toThrow("test.two: released");
		} finally {
			await h.close(context);
		}
	});
});

describe('a binding moved by a retry alone (decision "References share one wire hold")', () => {
	it("keeps its reference, member handles, state watch and member watch; the sibling it leaves stays failed", async () => {
		const { client, peer } = await rawProvider({ limits: { part: 64 } });
		const a = client.hold(Notes, { session: "S1" }, context);
		const b = client.hold(Notes, { session: "S1" }, context);
		const hold = await bindNext(peer);
		await waitLive(a);
		const member = a.count;
		const states = statesOf(await a.state.watch(context));
		const counts = changesOf(await a.count.watch(context));
		const ops = jsonPart([["r", [{ text: "x".repeat(100) }]]]);
		peer.send({
			kind: "state",
			holds: [{ hold, members: [{ member: EDITOR.state.notes!, ops }], failed: [], retired: [], fresh: [] }],
		});
		await delivered();
		a.retry();
		const { hold: own } = await peer.next("hold");
		bindHold(peer, own, [{ text: "a" }]);
		await waitLive(a);
		await delivered();
		expect([a.count, a.count.value, b.state.value.kind]).toEqual([member, 1, "failed"]);
		expect(states.map((state) => state.replace(/:.*/, ""))).toEqual(["failed", "loading", "live"]);
		expect(valuesOf(counts)).toEqual([{ failed: expect.stringContaining("over the wire limit") }, 1]);
		a.release();
		b.release();
	});
});

describe("remote reference types (slice 15 §1.4)", () => {
	const Two = remote("app.two", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { n: int(), m: int() },
		methods: { bump: method(), read: method() },
		ticks: { counter: { gives: ["n", "bump"] }, export: { label: tickLabel("export") } },
	});

	it("have the plain members, the grantable ones optional, and granted", () => {
		type Ref = Reference<typeof Two>;
		expectTypeOf<Ref["m"]["value"]>().toEqualTypeOf<number>();
		expectTypeOf<Ref["n"]>().toEqualTypeOf<Watchable<number> | undefined>();
		expectTypeOf<Ref["bump"]>().toEqualTypeOf<((ctx: Context) => Promise<null>) | undefined>();
		expectTypeOf<Ref["read"]>().toEqualTypeOf<(ctx: Context) => Promise<null>>();
		expectTypeOf<Ref["granted"]>().toEqualTypeOf<ReadonlySet<"counter" | "export" | "n" | "bump">>();
		expectTypeOf<keyof Ref>().toEqualTypeOf<
			"n" | "m" | "bump" | "read" | "granted" | "release" | "retry" | "state"
		>();
		expectTypeOf<Reference<typeof Counter>>().not.toHaveProperty("granted");
		expectTypeOf<Ref["state"]>().toEqualTypeOf<NativeWatchable<RefState>>();
		expectTypeOf<Ref["retry"]>().toEqualTypeOf<() => void>();
	});

	it("refuse a call of a grantable method without a check", () => {
		const call = (ref: Reference<typeof Two>) => {
			// @ts-expect-error: `bump` may not be granted
			void ref.bump(BACKGROUND_CONTEXT);
			if (ref.bump !== undefined) void ref.bump(BACKGROUND_CONTEXT);
			void ref.read(BACKGROUND_CONTEXT);
		};
		expectTypeOf(call).toBeFunction();
	});
});

describe("keyed state members (slice 6a §12)", () => {
	const NoteSchema = obj({ title: str() });
	const Memo = defineDocument("memo", {
		schema: NoteSchema,
		version: 1,
		initial: () => ({ title: "" }),
		keyed: true,
	});
	const NoteStore = local("app.note-store", {
		version: 1,
		params: {},
		members: { notes: keyed(NoteSchema), write: method(obj({ id: str(), title: str() })), remove: method(str()) },
	});
	const Relay = local("app.relay", { version: 1, params: {}, members: { notes: keyed(NoteSchema) } });
	/** A view of note `id`; views of one note with another `copy` are other objects. */
	const NoteView = local("app.note-view", {
		version: 1,
		params: { id: str(), copy: int() },
		members: { note: NoteSchema },
	});

	/** Serves the store, a relay re-exposing its keyed member, and views pinning one key each; `memos()` is the store's. */
	async function notes(options: { readonly viewOf?: "store" | "relay" } = {}) {
		let memos: KeyedHandle<{ title: string }> | undefined;
		const pinned: Watchable<{ title: string }>[] = [];
		const refs: object[] = [];
		const { host, errors } = await loaded((h) => {
			h.serve(NoteStore, (_, self) => {
				memos = self.document(Memo);
				return {
					notes: memos,
					write: async ({ id, title }, ctx) => {
						await memos!.change(
							id,
							(draft) => {
								draft.title = title;
							},
							ctx,
						);
						return null;
					},
					remove: async (id, ctx) => {
						await memos!.retire(id, ctx);
						return null;
					},
				};
			});
			h.serve(Relay, (_, self) => ({ notes: self.get(NoteStore, {}).notes }));
			h.serve(NoteView, ({ id }, self) => {
				const source = options.viewOf === "relay" ? self.get(Relay, {}) : self.get(NoteStore, {});
				refs.push(source);
				const note = source.notes.at(id);
				pinned.push(note);
				return { note };
			});
		});
		const store = await host.get(NoteStore, {}, context);
		return { host, errors, store, memos: () => memos!, pinned, refs };
	}

	it("a consumer's at(key) is the provider's per-key source, loaded before it goes live; retirement carries the flag", async () => {
		const { host, store } = await notes();
		await store.write({ id: "a", title: "x" }, context);
		const view = await host.get(NoteView, { id: "a", copy: 1 }, context);
		expect(view.note.value).toEqual({ title: "x" });
		const changes = changesOf(await view.note.watch(context));
		await store.write({ id: "a", title: "y" }, context);
		await delivered();
		await store.remove("a", context);
		await delivered();
		expect(changes).toEqual([
			{ kind: "value", value: { title: "y" }, ops: [["s", ["title"], "y"]], retired: false },
			{ kind: "value", value: { title: "" }, ops: [["r", { title: "" }]], retired: true },
		]);
		view.release();
		await host.close(context);
	});

	it("two consumers of one key each hold their own pin (references own their keys); each released once, with its reference", async () => {
		const { host, store, memos, pinned } = await notes();
		await store.write({ id: "a", title: "x" }, context);
		const first = await host.get(NoteView, { id: "a", copy: 1 }, context);
		const second = await host.get(NoteView, { id: "a", copy: 2 }, context);
		const slot = (memos() as unknown as { slot: { source(key: string): { pins: number } | undefined } }).slot;
		const [one, two] = pinned.map((at) => (at as unknown as { source: object }).source);
		// Each reference's own source of the key, on the store's instance (decision "References are the only indirection").
		expect(one).not.toBe(two);
		const shared = slot.source("a")!;
		expect(shared.pins).toBe(2);
		first.release();
		await flushed();
		expect([slot.source("a"), shared.pins]).toEqual([shared, 1]);
		second.release();
		await flushed();
		expect(slot.source("a")).toBeUndefined();
		await host.close(context);
	});

	it("a re-exposed keyed member resolves to the ultimate provider's source (no second tracker)", async () => {
		const { host, store, memos } = await notes({ viewOf: "relay" });
		await store.write({ id: "a", title: "x" }, context);
		const view = await host.get(NoteView, { id: "a", copy: 1 }, context);
		expect(view.note.value).toEqual({ title: "x" });
		const slot = (memos() as unknown as { slot: { source(key: string): { pins: number } | undefined } }).slot;
		// One pin on the ultimate slot, through the relay's key and the store's.
		expect(slot.source("a")!.pins).toBe(1);
		await store.write({ id: "a", title: "y" }, context);
		expect(view.note.value).toEqual({ title: "y" });
		await host.close(context);
	});

	it("ref.member.get and watch work anywhere; at(key) only in a factory", async () => {
		const { host, store } = await notes();
		expect(await store.notes.get("a", context)).toBeUndefined();
		expect(await store.notes.watch("a", context)).toBeUndefined();
		await store.write({ id: "a", title: "x" }, context);
		expect(await store.notes.get("a", context)).toEqual({ title: "x" });
		const watch = (await store.notes.watch("a", context))!;
		expect(watch.value).toEqual({ title: "x" });
		expect(() => store.notes.at("a")).toThrow("valid only in the factory");
		store.release();
		expect(await watch.closed).toEqual({ kind: "ended" });
		await host.close(context);
	});

	it("a watch(key) settling after its reference was released is ended at once with its pin; it rejects released", async () => {
		const { host, store, memos } = await notes();
		await store.write({ id: "a", title: "x" }, context);
		const slot = (memos() as unknown as { slot: { source(key: string): object | undefined } }).slot;
		const watching = store.notes.watch("a", context);
		// The slot's watch is underway: the release lands before the reference follows it.
		await Promise.resolve();
		await Promise.resolve();
		store.release();
		expect(await rejection(watching)).toMatchObject({ code: "released" });
		await flushed();
		expect(slot.source("a")).toBeUndefined();
		await host.close(context);
	});

	it("a retained released factory reference keeps no provider: its at(key) keeps the last value, not the source", async () => {
		const from = chordObjects.length;
		const { host, store, refs, pinned } = await notes();
		await store.write({ id: "a", title: "x" }, context);
		const view = await host.get(NoteView, { id: "a", copy: 1 }, context);
		view.release();
		store.release();
		await host.close(context);
		// The factory's reference and its at(key) are still held here (and by the host's factory).
		expect(refs).toHaveLength(1);
		await expectCollected(...chordObjects.slice(from));
		const at = pinned[0] as unknown as Watchable<unknown>;
		// A read of what it kept makes no error (Astra, round 1: the released error was made for every read).
		let made = 0;
		Object.defineProperty(ChordError.prototype, "name", {
			configurable: true,
			set() {
				made++;
			},
		});
		try {
			expect(at.value).toEqual({ title: "x" });
			expect(at.value).toEqual({ title: "x" });
		} finally {
			Reflect.deleteProperty(ChordError.prototype, "name");
		}
		expect(made).toBe(0);
		expect(await rejection(at.watch(context))).toMatchObject({ code: "released" });
	});

	/** Serves `NoteStore` over `definition` (persisted) on `store`, and views pinning one key each. */
	async function persistedNotes(store: Store, definition: ReturnType<typeof persistedMemo>) {
		return loaded(
			(h) => {
				h.serve(NoteStore, (_, self) => {
					const memos = self.document(definition);
					return {
						notes: memos,
						write: async ({ id, title }, ctx) => {
							await memos.change(
								id,
								(draft) => {
									draft.title = title;
								},
								ctx,
							);
							return null;
						},
						remove: async () => null,
					};
				});
				h.serve(NoteView, ({ id }, self) => ({ note: self.get(NoteStore, {}).notes.at(id) }));
			},
			{ store },
		);
	}

	/** A persisted keyed `memo` at `version`, whose `migrate` (from older versions) throws. */
	function persistedMemo(version: number) {
		return defineDocument("memo", {
			schema: NoteSchema,
			version,
			initial: () => ({ title: "" }),
			migrate: () => {
				throw new Error("cannot migrate");
			},
			keyed: true,
			persist: true,
			checkpointWhen: () => false,
		});
	}

	/** A store holding memo `a` = "x" at version 1, written by a host of its own. */
	async function seeded(): Promise<ChordStore> {
		const store = await memoryStore();
		const { host } = await persistedNotes(store, persistedMemo(1));
		await (await host.get(NoteStore, {}, context)).write({ id: "a", title: "x" }, context);
		await host.close(context);
		return store;
	}

	it("a persisted key a consumer pins is loaded from the store before the consumer goes live", async () => {
		const store = await seeded();
		const { host } = await persistedNotes(store, persistedMemo(1));
		const view = await host.get(NoteView, { id: "a", copy: 1 }, context);
		expect(view.note.value).toEqual({ title: "x" });
		await host.close(context);
		await store.close(context);
	});

	it("a pin load that fails its provider parks the consumer failed { waiting } on it (a dependency failure)", async () => {
		const store = await seeded();
		const { host, errors } = await persistedNotes(store, persistedMemo(2));
		const provider = await host.get(NoteStore, {}, context);
		const view = host.hold(NoteView, { id: "a", copy: 1 }, context);
		await waitFor(() => expect(view.state.value.kind).toBe("failed"));
		expect(view.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "waiting", error: { message: expect.stringContaining("cannot migrate") } },
		});
		expect(provider.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } });
		expect(errors.map(({ kind }) => kind)).toContain("object_failed");
		view.release();
		await host.close(context);
		await store.close(context);
	});

	it("a failed provider's ref.member.get rejects with the failure's cause", async () => {
		const store = await seeded();
		const { host } = await persistedNotes(store, persistedMemo(2));
		const provider = await host.get(NoteStore, {}, context);
		expect(await rejection(provider.notes.get("a", context))).toMatchObject({
			message: expect.stringContaining("cannot migrate"),
		});
		expect(await rejection(provider.notes.get("b", context))).toMatchObject({
			message: expect.stringContaining("cannot migrate"),
		});
		await host.close(context);
		await store.close(context);
	});

	it("a provider returning something else for a keyed member fails broken", async () => {
		const { host } = await loaded((h) => {
			// Plugin code returning a wrong value for the keyed member.
			h.serve(
				NoteStore,
				() => ({ notes: constant({}), write: async () => null, remove: async () => null }) as never,
			);
		});
		expect(await rejection(host.get(NoteStore, {}, context))).toMatchObject({
			message: expect.stringContaining("notes: a keyed member is a keyed document handle"),
		});
		await host.close(context);
	});
});

describe("a binding released while it binds (fix round 5)", () => {
	it("ends cleanly when its object's hold releases it at once, keeping nothing (Sol)", async () => {
		const Type = local("app.reentrant", { version: 1, params: {}, members: { x: int() } });
		const facet = defineFacet((h) => h.serve(Type, () => ({ x: constant(1) })));
		const host = createHost({ onError: () => {} });
		await host.load([{ name: "@app/reentrant", facet }], context);
		let ref = await host.get(Type, {}, context);
		const released = new WeakRef(ref);
		// The type is removed: the reference waits, with its last values.
		await host.reload([], context);
		const bind = Binding.prototype.bind;
		const failures: unknown[] = [];
		const binding = vi.spyOn(Binding.prototype, "bind").mockImplementation(function (this: Binding, target) {
			try {
				bind.call(this, target);
			} catch (error) {
				failures.push(error);
				throw error;
			}
		});
		// `ChordObject.hold` lets a presence derive release a holder synchronously: the binding ends inside its bind.
		const hold = ChordObject.prototype.hold;
		const holding = vi.spyOn(ChordObject.prototype, "hold").mockImplementation(function (this: ChordObject, holder) {
			hold.call(this, holder);
			ref.release();
		});
		try {
			await host.reload([{ name: "@app/reentrant", facet }], context);
			expect(holding).toHaveBeenCalledOnce();
		} finally {
			holding.mockRestore();
			binding.mockRestore();
		}
		expect(failures).toEqual([]);
		expect(ref.state.value.kind).toBe("ended");
		ref = undefined as never;
		await expectCollected(released);
		await host.close(context);
	});
});

describe("a reference's grant while it waits (review round 1, Astra 5)", () => {
	const Board = remote("test.waiting-board", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { title: str(), history: arr(str()) },
		ticks: { historian: { gives: ["history"] } },
	});
	/** The board's plugin, granting every holder `granted`. */
	const serving = (granted: "historian"[]) =>
		defineFacet((h) =>
			h.serve(Board, () => ({ title: constant("t"), history: () => constant(["a"]) }), {
				admit: () => constant(allow({ granted })),
			}),
		);

	it("keeps its last grant and its members while its provider is removed; a new binding replaces the grant", async () => {
		const host = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await host.load([{ name: "@test/board", facet: serving(["historian"]) }], context);
		const board = await host.get(Board, {}, context);
		expect(board.history?.value).toEqual(["a"]);
		await host.reload([], context);
		await flushed();
		expect(board.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
		// Waiting, it keeps its grant with its values: `history` is still there, with its last value.
		expect([...board.granted]).toEqual(["historian", "history"]);
		expect(board.history?.value).toEqual(["a"]);
		await host.reload([{ name: "@test/board", facet: serving([]) }], context);
		await waitLive(board);
		expect([board.granted.size, board.history]).toEqual([0, undefined]);
		await host.close(context);
	});
});

describe("a reference's grant (review round 2, Sol 1 and 4)", () => {
	it("a first denial removes the grantable members it showed while it loaded", async () => {
		const { client, server, admit } = await desk();
		await admit("none");
		const held = client.hold(Desk, {}, context);
		// Loading: every grantable member is there, its calls park until the binding decides.
		expect(held.write).toBeDefined();
		await waitFor(async () =>
			expect(await (() => held.state.value)()).toMatchObject({ kind: "failed", cause: { kind: "denied" } }),
		);
		expect([[...held.granted], held.write]).toEqual([[], undefined]);
		await client.close(context);
		await server.close(context);
	});

	it("an older consumer on the same host is granted only the names its version declares", async () => {
		const V1 = remote("test.versions", {
			version: 1,
			params: {},
			hostAddress: Server,
			methods: { first: method() },
			ticks: { one: { gives: ["first"] } },
		});
		const V2 = evolve(V1, (e) => e.addMethod("second", nul(), nul()).addTick("two", { gives: ["second"] }));
		const host = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const facet = defineFacet((h) =>
			h.serve(V2, () => ({ first: async () => null, second: async () => null }), {
				admit: () => constant(allow({ granted: ["one", "two"] })),
				accepts: { 1: {} },
			}),
		);
		await host.load([{ name: "test", facet }], context);
		const older = await host.get(V1, {}, context);
		expect([...older.granted]).toEqual(["one", "first"]);
		await host.close(context);
	});

	it("an older consumer on the same host reads renamed and split ticks back; a current one's grant is the target's set (D153 Q1)", async () => {
		const V1 = remote("test.versions-ticks", {
			version: 1,
			params: {},
			hostAddress: Server,
			methods: { a: method(), c: method(), e: method() },
			ticks: { ace: { gives: ["a", "c", "e"] }, export: {} },
		});
		const V2 = evolve(V1, (e) =>
			e.renameTick("export", "download").splitTick("ace", { ac: { gives: ["a", "c"] }, only_e: { gives: ["e"] } }),
		);
		const host = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const run = async () => null;
		const granted = { value: ["ac", "only_e", "download"] as ("ac" | "only_e" | "download")[] };
		const facet = defineFacet((h) =>
			h.serve(V2, () => ({ a: run, c: run, e: run }), {
				admit: () => constant(allow({ granted: granted.value })),
				accepts: { 1: {} },
			}),
		);
		await host.load([{ name: "test", facet }], context);
		const [current, other, older] = [
			await host.get(V2, {}, context),
			await host.get(V2, {}, context),
			await host.get(V1, {}, context),
		];
		expect([[...current.granted].sort(), [...older.granted].sort()]).toEqual([
			["a", "ac", "c", "download", "e", "only_e"],
			["a", "ace", "c", "e", "export"],
		]);
		expect([current.granted === other.granted, older.granted === current.granted]).toEqual([true, false]);
		current.release();
		other.release();
		older.release();
		// Granted only part of the split: the older version has no `ace`, but the members granted by name.
		granted.value = ["ac"];
		const narrow = await host.get(V1, {}, context);
		expect([...narrow.granted].sort()).toEqual(["a", "c"]);
		await host.close(context);
	});

	// Found by the review of round 2 (Opus S1): decision 10's restart half. An older consumer that binds while a
	// restart's old attempt drains a call reads its names back through that attempt's history (`grantedFor` through the
	// instance shown); through the live attempt alone it would get the current version's names. It binds once the
	// successor's admission ran (review of round 3: a signal, not a count of turns).
	it("an older consumer bound while a restart's old attempt drains reads renamed ticks back through it", async () => {
		const V1 = remote("test.restart-ticks", {
			version: 1,
			params: {},
			hostAddress: Server,
			state: { list: arr(str()) },
			methods: { wait: method() },
			ticks: { read: { gives: ["list"] }, export: {} },
		});
		const V2 = evolve(V1, (e) => e.renameTick("export", "download"));
		const gate = Promise.withResolvers<null>();
		const admitting = Promise.withResolvers<void>();
		const facet = (successor: boolean) =>
			defineFacet((h) =>
				h.serve(V2, () => ({ list: () => constant(["a"]), wait: () => gate.promise }), {
					// The successor's admission runs while the old attempt drains (design §6: only its factory waits for the
					// teardown); staging records the derive without running it, so this signals the successor's own attempt.
					admit: (_params, _principal, self) =>
						self.derive([], () => {
							if (successor) admitting.resolve();
							return allow({ granted: ["read", "download"] });
						}),
					accepts: { 1: {} },
				}),
			);
		const host = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await host.load([{ name: "test", facet: facet(false) }], context);
		const current = await host.get(V2, {}, context);
		const running = current.wait(context);
		const reloading = host.reload([{ name: "test", facet: facet(true) }], context);
		await admitting.promise;
		const older = await host.get(V1, {}, context);
		expect([...older.granted].sort()).toEqual(["export", "list", "read"]);
		gate.resolve(null);
		await running;
		await reloading;
		older.release();
		current.release();
		await host.close(context);
	});

	it("keeps its last grant while a replacement provider loads; the grant it binds live with replaces it", async () => {
		const Counter = remote("test.counter", {
			version: 1,
			params: {},
			hostAddress: Server,
			state: { number: str() },
			ticks: { counting: { gives: ["number"] } },
		});
		const host = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const gate = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		const granting = defineFacet((h) =>
			h.serve(Counter, () => ({ number: () => constant("one") }), {
				admit: () => constant(allow({ granted: ["counting"] })),
			}),
		);
		// The replacement grants nothing, and opens a native that waits for the gate.
		const replacement = defineFacet((h) =>
			h.serve(
				Counter,
				(_params, _principal, _admitted, self) => {
					self.open(
						async () => {
							started.resolve();
							await gate.promise;
						},
						() => {},
					);
					return { number: () => constant("two") };
				},
				{ admit: () => constant(allow({})) },
			),
		);
		await host.load([{ name: "test", facet: granting }], context);
		const ref = await host.get(Counter, {}, context);
		await host.reload([], context);
		expect([...ref.granted]).toEqual(["counting", "number"]);
		await host.reload([{ name: "test", facet: replacement }], context);
		await started.promise;
		expect([ref.state.value.kind, [...ref.granted], ref.number?.value]).toEqual([
			"loading",
			["counting", "number"],
			"one",
		]);
		gate.resolve();
		await waitFor(async () => expect(await (() => ref.state.value.kind)()).toBe("live"));
		expect([[...ref.granted], ref.number]).toEqual([[], undefined]);
		await host.close(context);
	});
});

describe("a reference's grant is its own binding's (review round 2, granttest F4)", () => {
	const Flagged = remote("test.flagged", {
		version: 1,
		params: {},
		hostAddress: Server,
		state: { s0: str() },
		ticks: { f0: { label: tickLabel("f0") }, reader: { gives: ["s0"] } },
	});
	const serveFlagged = (h: FacetHost<TestPrincipal>): void =>
		h.serve(Flagged, () => ({ s0: () => constant("s0") }), {
			admit: () => constant(allow({ granted: ["f0", "reader"] })),
		});

	it("one made while its link is down joins the shared hold without its grant (F4a)", async () => {
		const { server, client, links } = await linked(serveFlagged);
		const first = client.hold(Flagged, {}, context);
		await waitLive(first);
		expect([...first.granted]).toEqual(["f0", "reader", "s0"]);
		links[1].close();
		await waitFor(async () => expect(await (() => first.state.value.kind)()).toBe("loading"));
		const second = client.hold(Flagged, {}, context);
		expect([second.state.value.kind, [...second.granted]]).toEqual(["loading", []]);
		await client.close(context);
		await server.close(context);
	});

	it("one on the provider's host refused at its version has none of the object's grant (F4b)", async () => {
		const Tick = obj({ y: int() });
		const V1 = remote("test.ticks", {
			version: 1,
			params: {},
			hostAddress: Server,
			state: { s1: str() },
			events: { e0: Tick },
			ticks: { reader: { gives: ["s1"] } },
		});
		const V2 = evolve(V1, (e) => e.event("e0", obj({ y: str() })));
		const host = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const facet = defineFacet((h) =>
			h.serve(V2, (_p, _principal, _admitted, self) => ({ s1: () => constant("s1"), e0: self.events() }), {
				admit: () => constant(allow({ granted: ["reader"] })),
				accepts: { 1: { events: { e0: "refuse" } } },
			}),
		);
		await host.load([{ name: "test", facet }], context);
		const current = await host.get(V2, {}, context);
		const older = host.hold(V1, {}, context);
		await waitFor(async () =>
			expect(await (() => older.state.value)()).toMatchObject({ kind: "failed", cause: { kind: "waiting" } }),
		);
		expect([[...current.granted], [...older.granted]]).toEqual([["reader", "s1"], []]);
		await host.close(context);
	});
});

describe("a reference's followed member (ERNDL-1242)", () => {
	const Panel = local("app.panel", { version: 1, params: {}, members: { shown: whileFollowed(int()), plain: int() } });

	it("has a value only while something follows it through the reference, even over a value the object always has", async () => {
		const { host } = await loaded((h) => h.serve(Panel, () => ({ shown: constant(1), plain: constant(2) })));
		const panel = await host.get(Panel, {}, context);
		expect(panel.plain.value).toBe(2);
		expect(() => panel.shown.value).toThrow("shown: a followed member has a value only while something follows it");
		const watch = await panel.shown.watch(context);
		expect([watch.value, panel.shown.value]).toEqual([1, 1]);
		await watch.stop();
		expect(() => panel.shown.value).toThrow("a followed member has a value only while something follows it");
		await host.close(context);
	});

	it("marks the derives over it when following gives it a value: a derive that found none computes, without a write", async () => {
		const Outer = local("app.outer", { version: 1, params: {}, members: { next: whileFollowed(int()) } });
		const { host } = await loaded((h) => {
			h.serve(Panel, () => ({ shown: constant(7), plain: constant(2) }));
			h.serve(Outer, (_params, self) => ({ next: self.derive([self.get(Panel, {}).shown], ([n]) => n + 1) }));
		});
		const outer = await host.get(Outer, {}, context);
		const watch = await outer.next.watch(context);
		expect(watch.value).toBe(8);
		await watch.stop();
		// Unfollowed, the derive lost its input again: the next watch computes anew.
		expect((await outer.next.watch(context)).value).toBe(8);
		await host.close(context);
	});

	it("keeps no last value of a failed member once nothing follows it: its next watch waits for the derive to heal", async () => {
		const Failing = local("app.failing", {
			version: 1,
			params: {},
			members: { shown: whileFollowed(int()), fail: method(), heal: method() },
		});
		const { host } = await loaded((h) =>
			h.serve(Failing, (_params, self) => {
				const failing = self.writable(false);
				return {
					shown: self.derive([failing], ([fails]) => {
						if (fails) throw new Error("shown failed");
						return 1;
					}),
					fail: async () => {
						failing.set(true);
						return null;
					},
					heal: async () => {
						failing.set(false);
						return null;
					},
				};
			}),
		);
		const failing = await host.get(Failing, {}, context);
		const watch = await failing.shown.watch(context);
		expect(watch.value).toBe(1);
		await failing.fail(context);
		await watch.stop();
		// Followed again, its watch has no last good value to open at: it waits through the failure (ERNDL-1797)...
		let opened = false;
		const again = failing.shown.watch(context).then((next) => {
			opened = true;
			return next;
		});
		await delivered();
		expect(opened).toBe(false);
		expect(() => failing.shown.value).toThrow("shown failed");
		// ...and opens at the value the derive computes once it heals.
		await failing.heal(context);
		expect((await again).value).toBe(1);
		await host.close(context);
	});

	it("becoming followed by a reload keeps an older reference's member followed: its value stays and follows writes", async () => {
		const V1 = remote("app.older", { version: 1, params: {}, hostAddress: () => Server(), state: { n: int() } });
		const V2 = evolve(V1, (e) => e.state("n", whileFollowed(int())));
		const world = await followedWorld();
		const provider = {
			name: "@test/followed",
			facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)),
		};
		await world.server.reload(
			[
				provider,
				{
					name: "@test/older",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(V1, (_params, _principal, self) => ({
							n: self.count(self.get(FollowedStore, {}).notes.of, { board: "b" }),
						})),
					),
				},
			],
			context,
		);
		const store = await world.server.get(FollowedStore, {}, context);
		await store.add({ board: "b", id: 1, author: "x" }, context);
		const older = await world.server.get(V1, {}, context);
		await flushed();
		expect(older.n.value).toBe(1);
		await world.server.reload(
			[
				provider,
				{
					name: "@test/older",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(
							V2,
							(_params, _principal, self) => ({
								n: self.count(self.get(FollowedStore, {}).notes.of, { board: "b" }),
							}),
							{
								accepts: { 1: { state: { n: (n) => n } } },
							},
						),
					),
				},
			],
			context,
		);
		await flushed();
		expect(older.n.value).toBe(1);
		await store.add({ board: "b", id: 2, author: "x" }, context);
		await flushed();
		expect(older.n.value).toBe(2);
		await world.close();
	});

	it.each([
		["shows it loading", "state"],
		["holds a dependent's plain derive back", "dependent"],
		["lets go of the member when its getter is cancelled", "cancel"],
	] as const)("of an older contract, while its first read is held, %s", async (_case, mode) => {
		const V1 = local("app.implied", { version: 1, params: {}, members: { n: int() } });
		const V2 = evolve(V1, (e) => e.state("n", whileFollowed(int())));
		// With params: not an object of the host's life (one with empty params would hold V1 from the start).
		const Summary = local("app.summary", { version: 1, params: { s: str() }, members: { n: int() } });
		const world = await followedWorld();
		const sources: { n?: unknown } = {};
		await world.server.reload(
			[
				{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
				{
					name: "@test/implied",
					facet: defineFacet<TestPrincipal>((h) => {
						h.serve(
							V2,
							(_params, self) => {
								const n = self.count(self.get(FollowedStore, {}).notes.of, { board: "b" });
								sources.n = n;
								return { n };
							},
							{ accepts: { 1: { state: { n: (n) => n } } } },
						);
						h.serve(Summary, (_params, self) => ({ n: self.derive([self.get(V1, {}).n], ([n]) => n + 1) }));
					}),
				},
			],
			context,
		);
		await world.server.get(FollowedStore, {}, context);
		// A holder of the current version: the object is live, its count paused.
		const current = await world.server.get(V2, {}, context);
		const entered = Promise.withResolvers<void>();
		const held = Promise.withResolvers<void>();
		const fetch = Read.prototype.fetch;
		Read.prototype.fetch = async function (...args) {
			const run = await fetch.apply(this, args);
			entered.resolve();
			await held.promise;
			return run;
		};
		try {
			if (mode === "state") {
				const older = world.server.hold(V1, {}, context);
				await entered.promise;
				await flushed();
				expect(older.state.value.kind).toBe("loading");
				held.resolve();
				await until(() => older.state.value.kind === "live");
				expect(older.n.value).toBe(0);
				older.release();
			} else if (mode === "dependent") {
				let seen = "waiting";
				const getting = world.server.get(Summary, { s: "1" }, context).then((summary) => {
					seen = String(summary.n.value);
				});
				await entered.promise;
				await flushed();
				expect(seen).toBe("waiting");
				held.resolve();
				await getting;
				expect(seen).toBe("1");
			} else {
				const cancel = withCancel(context);
				const getting = world.server.get(V1, {}, cancel.context).catch(() => undefined);
				await entered.promise;
				cancel.cancel();
				await getting;
				await flushed();
				expect((sources.n as Source).followers).toBe(0);
			}
		} finally {
			held.resolve();
			Read.prototype.fetch = fetch;
			await flushed();
			current.release();
			await world.close();
		}
	});

	it.each([
		["before", "before"],
		["after", "after"],
	] as const)(
		"of an older contract gets its events once hydrated, its listener taken %s it is live",
		async (_case, when) => {
			const V1 = local("app.pinged", { version: 1, params: {}, members: { n: int(), ping: event(int()) } });
			const V2 = evolve(V1, (e) => e.state("n", whileFollowed(int())));
			const world = await followedWorld();
			let emitter: { emit(value: number): void } | undefined;
			await world.server.reload(
				[
					{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
					{
						name: "@test/pinged",
						facet: defineFacet<TestPrincipal>((h) =>
							h.serve(
								V2,
								(_params, self) => {
									const ping = self.events<number>();
									emitter = ping;
									return { n: self.count(self.get(FollowedStore, {}).notes.of, { board: "b" }), ping };
								},
								{ accepts: { 1: { state: { n: (n) => n } } } },
							),
						),
					},
				],
				context,
			);
			await world.server.get(FollowedStore, {}, context);
			const current = await world.server.get(V2, {}, context);
			const entered = Promise.withResolvers<void>();
			const held = Promise.withResolvers<void>();
			const fetch = Read.prototype.fetch;
			Read.prototype.fetch = async function (...args) {
				const run = await fetch.apply(this, args);
				entered.resolve();
				await held.promise;
				return run;
			};
			try {
				const older = world.server.hold(V1, {}, context);
				await entered.promise;
				expect(older.state.value.kind).toBe("loading");
				const seen: number[] = [];
				const control: number[] = [];
				await current.ping.on(({ value }) => {
					control.push(value);
				}, context);
				const listen = () =>
					older.ping.on(({ value }) => {
						seen.push(value);
					}, context);
				if (when === "before") await listen();
				// Before it is live: no event of its binding.
				emitter!.emit(1);
				await flushed();
				held.resolve();
				await until(() => older.state.value.kind === "live");
				if (when === "after") await listen();
				emitter!.emit(2);
				await flushed();
				expect([control, seen]).toEqual([[1, 2], [2]]);
				older.release();
			} finally {
				held.resolve();
				Read.prototype.fetch = fetch;
				current.release();
				await world.close();
			}
		},
	);

	it("of an older contract that has it plain is followed for the reference's life: hydrated once it has a value", async () => {
		const V1 = remote("app.older", { version: 1, params: {}, hostAddress: () => Server(), state: { n: int() } });
		const V2 = evolve(V1, (e) => e.state("n", whileFollowed(int())));
		const world = await followedWorld();
		const counter = defineFacet<TestPrincipal>((h) =>
			h.serve(
				V2,
				(_params, _principal, self) => ({ n: self.count(self.get(FollowedStore, {}).notes.of, { board: "b" }) }),
				{
					accepts: { 1: { state: { n: (n) => n } } },
				},
			),
		);
		await world.server.reload(
			[
				{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
				{ name: "@test/older", facet: counter },
			],
			context,
		);
		await (await world.server.get(FollowedStore, {}, context)).add({ board: "b", id: 1, author: "x" }, context);
		// A holder of the current version first: the object is live and its count paused (nothing follows it).
		const current = await world.server.get(V2, {}, context);
		await flushed();
		expect(() => current.n.value).toThrow("a followed member has a value only while something follows it");
		// The older version has it plain: its reference is hydrated once the count ran for it, and it stays followed.
		const older = await world.server.get(V1, {}, context);
		expect(older.n.value).toBe(1);
		await (await world.server.get(FollowedStore, {}, context)).add({ board: "b", id: 2, author: "x" }, context);
		await flushed();
		expect(older.n.value).toBe(2);
		await world.close();
	});
});

describe("a hold's declared follow set (ERNDL-1476)", () => {
	const Panel = remote("app.declared", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { rows: whileFollowed(int()), label: str() },
	});

	/**
	 * A client of a server serving `Panel` (`rows` 7), over a memory link whose client-to-server frames past the first
	 * `hold` are held back while `holdBack` says so (an ordered link that delivers the hold before the frames behind it,
	 * which the server answers first); `sent` the kinds the client sent.
	 */
	async function world() {
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await server.load(
			[
				{
					name: "@test/app",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(Panel, () => ({ rows: constant(7), label: constant("panel") })),
					),
				},
			],
			context,
		);
		const client = createHost<TestPrincipal>({ onError: () => {} });
		await client.load([], context);
		const [toClient, toServer] = memoryLinkPair();
		const codec = testCodec();
		const sent: string[] = [];
		const queued: Uint8Array[] = [];
		const gate = { holdBack: false };
		const up = toServer.send.bind(toServer);
		toServer.send = (message: Uint8Array) => {
			const kind = codec.decode(message).kind;
			sent.push(kind);
			if (gate.holdBack && kind !== "hold") queued.push(message);
			else up(message);
		};
		const release = () => {
			gate.holdBack = false;
			for (const message of queued.splice(0)) up(message);
		};
		server.accept(toClient, { principal: { kind: "owner" }, codec }, context);
		client.connect(toServer, { principal: { kind: "server" }, codec }, context);
		const close = async () => {
			release();
			await client.close(context);
			await server.close(context);
		};
		return { client, sent, gate, release, close };
	}

	/** The values a reference shows each time it goes live, `rows` or the error a read throws. */
	async function livesOf(ref: Reference<typeof Panel>): Promise<unknown[]> {
		const lives: unknown[] = [];
		const states = await ref.state.watch(context);
		const read = () => {
			try {
				return ref.rows.value;
			} catch (error) {
				return (error as Error).message;
			}
		};
		if (states.value.kind === "live") lives.push(read());
		states.start(async (call) => {
			if (call.kind === "value" && call.value.kind === "live") lives.push(read());
		});
		return lives;
	}

	it("travels in the hold: the first live state carries the member, also when frames behind the hold wait", async () => {
		const w = await world();
		w.gate.holdBack = true;
		const ref = w.client.hold(Panel, {}, context, { follow: ["rows"] });
		const lives = await livesOf(ref);
		await until(() => lives.length > 0);
		expect(lives).toEqual([7]);
		expect(w.sent.filter((kind) => kind === "follow")).toEqual([]);
		ref.release();
		await w.close();
	});

	it("joining a live shared hold: the joiner is live only with its member, the first holder stays live", async () => {
		const w = await world();
		const first = await w.client.get(Panel, {}, context);
		const firstLives = await livesOf(first);
		const joiner = w.client.hold(Panel, {}, context, { follow: ["rows"] });
		expect(joiner.state.value.kind).toBe("loading");
		const lives = await livesOf(joiner);
		await until(() => lives.length > 0);
		expect(lives).toEqual([7]);
		// One follow for the shared hold (the joiner's), and the first holder never left live (seen live once, at the start).
		expect(w.sent.filter((kind) => kind === "follow")).toEqual(["follow"]);
		expect([first.state.value.kind, firstLives.length]).toEqual(["live", 1]);
		first.release();
		joiner.release();
		await w.close();
	});

	it("a getter resolves with the member; a local hold is live with it", async () => {
		const w = await world();
		const got = await w.client.get(Panel, {}, context, { follow: "all" });
		expect(got.rows.value).toBe(7);
		got.release();
		await w.close();
		const Local = local("app.declared-local", { version: 1, params: {}, members: { shown: whileFollowed(int()) } });
		const { host } = await loaded((h) => h.serve(Local, () => ({ shown: constant(3) })));
		const held = host.hold(Local, {}, context, { follow: ["shown"] });
		await until(() => held.state.value.kind === "live");
		expect(held.shown.value).toBe(3);
		await host.close(context);
	});

	it("refuses a name that is no followed member at once, holding nothing", async () => {
		const w = await world();
		expect(() => w.client.hold(Panel, {}, context, { follow: ["label" as never] })).toThrow(
			expect.objectContaining({ code: "invalid", reason: "member" }),
		);
		await transported();
		expect(w.sent.filter((kind) => kind === "hold")).toEqual([]);
		await w.close();
	});

	it("is the reference's for its life: its watches closing let go of nothing, its release of everything but the last value", async () => {
		const w = await world();
		const ref = await w.client.get(Panel, {}, context, { follow: ["rows"] });
		const watch = await ref.rows.watch(context);
		await watch.stop();
		await transported();
		expect(ref.rows.value).toBe(7);
		expect(w.sent.filter((kind) => kind === "follow")).toEqual([]);
		ref.release();
		// Followed when it ended: its last value stays readable; nothing follows it any more.
		expect(ref.rows.value).toBe(7);
		expect(() => followMembers(ref, ["rows"])).toThrow("released");
		await w.close();
	});

	it("a followed member not followed through its reference when it ends keeps no value: its read throws the end", async () => {
		const w = await world();
		// Another reference sharing the hold follows it: the replica has a value, which is not this reference's.
		const other = await w.client.get(Panel, {}, context, { follow: ["rows"] });
		const ref = await w.client.get(Panel, {}, context);
		ref.release();
		expect(() => ref.rows.value).toThrow("released");
		expect(other.rows.value).toBe(7);
		other.release();
		await w.close();
	});

	it("over a link, the provider's bound carries a member whose outcome comes later: no fresh start", async () => {
		const w = await followedWorld();
		// Another link of the same reader holds the board live without its list: the list's reader starts with the hold.
		const other = await (await w.client("reader")).host.get(Board, { board: "a" }, context);
		const c = await w.client("reader");
		const ref = c.host.hold(Board, { board: "a" }, context, { follow: ["list"] });
		await until(() => ref.state.value.kind === "live");
		expect(ref.list.value.rows).toEqual([]);
		await transported();
		// One `bound` and nothing after it: the hold waited for the list's first outcome (a live query behind it).
		expect(c.received.filter((kind) => kind === "bound" || kind === "state")).toEqual(["bound"]);
		ref.release();
		other.release();
		await w.close();
	});

	it("on the object's host, a holder is live only once a member whose reader starts with it has one", async () => {
		const w = await followedWorld();
		const other = await w.server.get(Board, { board: "a" }, context);
		const ref = w.server.hold(Board, { board: "a" }, context, { follow: ["list"] });
		const firstLive: unknown[] = [];
		const states = await ref.state.watch(context);
		const read = () => {
			try {
				return ref.list.value.rows;
			} catch (error) {
				return (error as Error).message;
			}
		};
		if (states.value.kind === "live") firstLive.push(read());
		states.start(async (call) => {
			if (call.kind === "value" && call.value.kind === "live" && firstLive.length === 0) firstLive.push(read());
		});
		await until(() => firstLive.length > 0);
		expect(firstLive).toEqual([[]]);
		ref.release();
		other.release();
		await w.close();
	});

	it("a member not granted counts as its first outcome, beside a granted one that has its value", async () => {
		const w = await followedWorld();
		const c = await w.client("reader");
		const ref = await c.host.get(Board, { board: "a" }, context, { follow: ["list", "mine"], readyTimeout: 1500 });
		expect(ref.state.value.kind).toBe("live");
		expect(ref.mine).toBeUndefined();
		expect(ref.list.value.rows).toEqual([]);
		ref.release();
		await w.close();
	});

	const Counted = local("app.declared-counted", { version: 1, params: {}, members: { rows: whileFollowed(int()) } });

	it("a member that failed counts as its first outcome: a joiner of a live object is live with it", async () => {
		let set!: (n: number) => void;
		const { host } = await loaded((h) =>
			h.serve(Counted, (_params, self) => {
				const n = self.writable(0);
				set = (value) => n.set(value);
				return {
					rows: self.derive([n], ([value]) => {
						if (value !== 0) throw new Error("member failed");
						return value;
					}),
				};
			}),
		);
		const first = await host.get(Counted, {}, context);
		set(1);
		const joiner = await host.get(Counted, {}, context, { follow: "all", readyTimeout: 1500 });
		expect(joiner.state.value.kind).toBe("live");
		expect(() => joiner.rows.value).toThrow("member failed");
		set(0);
		expect(joiner.rows.value).toBe(0);
		expect(first.state.value.kind).toBe("live");
		first.release();
		joiner.release();
		await host.close(context);
	});

	/**
	 * Holds back the first store read that runs from now on, after it ran and before its owner gets the result (a live
	 * query's first outcome, delayed with no clock): `entered` once it is held, `letGo` sends it, `clean` restores reads.
	 */
	function holdFirstRead() {
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const fetch = Read.prototype.fetch;
		let first = true;
		Read.prototype.fetch = async function (this: Read, ...args: Parameters<Read["fetch"]>) {
			const held = first;
			first = false;
			const run = await fetch.apply(this, args);
			if (held) {
				entered.resolve();
				await gate.promise;
			}
			return run;
		} as Read["fetch"];
		return {
			entered: entered.promise,
			letGo: () => gate.resolve(),
			clean: () => {
				Read.prototype.fetch = fetch;
				gate.resolve();
			},
		};
	}

	// Astra, round 3, must 1: the provider's hold waited on the follow set it had, not the one its consumer follows now.
	it.each(["the declared holder released", "a reconnect", "a reload"])(
		"a pending hold waits for what its consumer follows now: %s while the list has no outcome",
		async (mode) => {
			const w = await followedWorld();
			const keep = await (await w.client("reader")).host.get(Board, { board: "a" }, context);
			const c = await w.client("reader");
			const read = holdFirstRead();
			try {
				const declared = c.host.hold(Board, { board: "a" }, context, { follow: ["list"] });
				const plain = c.host.hold(Board, { board: "a" }, context);
				await read.entered;
				await transported();
				expect(declared.state.value.kind).toBe("loading");
				expect(c.received).not.toContain("bound");
				if (mode === "the declared holder released") {
					declared.release();
					await transported();
					// Its `follow([])` lets the shared hold bind: the plain holder needs nothing of the read still held back.
					expect([plain.state.value.kind, plain.title.value]).toEqual(["live", "a"]);
				} else if (mode === "a reconnect") {
					c.drop();
					await transported();
					declared.release();
					c.reconnect();
					await until(() => plain.state.value.kind === "live");
					expect(plain.title.value).toBe("a");
				} else {
					const reloaded = w.server.reload(
						[{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)) }],
						context,
					);
					read.letGo();
					await reloaded;
					await until(() => declared.state.value.kind === "live");
					expect(declared.list.value.rows).toEqual([]);
					declared.release();
				}
				plain.release();
			} finally {
				read.clean();
				await transported();
				keep.release();
				await w.close();
			}
		},
	);

	// Astra, round 3, must 2: during a restart to a new base the wait read the old instance's grants with the new
	// contract.
	it("a reload to a new base mid-wait reads the instance the hold would bind: the holder fails as unfit", async () => {
		const w = await followedWorld();
		const followed = { name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)) };
		const V1 = remote("test.generation", {
			version: 1,
			params: { board: str() },
			hostAddress: () => Server(),
			state: { size: whileFollowed(int()) },
		});
		const V2 = remote("test.generation", {
			version: 2,
			params: { board: str() },
			hostAddress: () => Server(),
			state: { size: whileFollowed(int()) },
		});
		const old = {
			name: "@test/generation",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(V1, ({ board }, _principal, self) => ({
					size: self.count(self.get(FollowedStore, {}).notes.of, { board }),
				})),
			),
		};
		const next = {
			name: "@test/generation",
			facet: defineFacet<TestPrincipal>((h) => h.serve(V2, () => ({ size: constant(9) }))),
		};
		const errors: unknown[] = [];
		// A throw out of the provider's notification is recorded, so the host still tears down.
		const moved = Hold.prototype.moved;
		const spy = vi.spyOn(Hold.prototype, "moved").mockImplementation(function (this: Hold) {
			try {
				moved.call(this);
			} catch (error) {
				errors.push(error);
			}
		});
		let read: ReturnType<typeof holdFirstRead> | undefined;
		try {
			await w.server.reload([followed, old], context);
			const prior = await (await w.client("reader")).host.get(V1, { board: "a" }, context);
			const c = await w.client("reader");
			read = holdFirstRead();
			const pending = c.host.hold(V1, { board: "a" }, context, { follow: ["size"] });
			await read.entered;
			expect(pending.state.value.kind).toBe("loading");
			await w.server.reload([followed, next], context);
			read.letGo();
			await transported();
			expect(errors).toEqual([]);
			pending.release();
			prior.release();
		} finally {
			read?.clean();
			spy.mockRestore();
			await transported();
			await w.close();
		}
	});

	// Astra, round 3, should 3: a denial dropped the binding and kept the replica a joiner had waited for.
	it("a denial keeps the replica a joiner waited for as a last value: collected once its last holder goes (GC)", async () => {
		const { client, peer } = await rawProvider();
		const Rows = remote("test.denied-wait", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { rows: whileFollowed(int()) },
		});
		const plain = client.hold(Rows, {}, context);
		const { hold } = await peer.next("hold");
		peer.send({ kind: "bound", holds: [{ hold, granted: [], members: [], failed: [] }] });
		await until(() => plain.state.value.kind === "live");
		const has = FirstOutcomes.prototype.has;
		let waited: WeakRef<Replica> | undefined;
		FirstOutcomes.prototype.has = function (this: FirstOutcomes, source) {
			const answer = has.call(this, source);
			if (!answer && source instanceof Replica) waited = new WeakRef(source);
			return answer;
		};
		try {
			const joiner = client.hold(Rows, {}, context, { follow: ["rows"] });
			expect(joiner.state.value.kind).toBe("loading");
			await peer.next("follow");
			const error = { kind: "chord", error: { code: "forbidden", message: "no access" } } as const;
			peer.send({ kind: "failed", hold, cause: { kind: "denied", error } });
			await until(() => plain.state.value.kind === "failed");
			joiner.release();
			await transported();
			expect(waited).toBeDefined();
			// The denied binding keeps its replicas as last values, as any failed one: they go with its last holder.
			plain.release();
			await expectCollected(waited!);
		} finally {
			FirstOutcomes.prototype.has = has;
			plain.release();
			await client.close(context);
		}
	});

	it("a getter whose member never has an outcome rejects unavailable and lets go of its wire hold", async () => {
		const w = await followedWorld();
		const keep = await (await w.client("reader")).host.get(Board, { board: "a" }, context);
		const c = await w.client("reader");
		const read = holdFirstRead();
		try {
			const got = c.host
				.get(Board, { board: "a" }, context, { follow: ["list"], readyTimeout: 150 })
				.catch((e) => e);
			await read.entered;
			expect(await got).toMatchObject({
				code: "unavailable",
				message: expect.stringMatching(/did not become live/),
			});
			await transported();
			expect(c.sent).toContain("release");
			expect(c.received).not.toContain("bound");
		} finally {
			read.clean();
			await transported();
			keep.release();
			await w.close();
		}
	});

	// Astra, round 3, should 4: each state read after hydration asked each declared member again, computing it.
	it("a state read after hydration computes no declared member, as with a later lease", async () => {
		for (const declared of [true, false]) {
			let computes = 0;
			let set!: (n: number) => void;
			const { host } = await loaded((h) =>
				h.serve(Counted, (_params, self) => {
					const n = self.writable(0);
					set = (value) => n.set(value);
					return {
						rows: self.derive([n], ([value]) => {
							computes += 1;
							return value;
						}),
					};
				}),
			);
			const ref = await host.get(Counted, {}, context, declared ? { follow: ["rows"] } : {});
			const stop = declared ? () => {} : followMembers(ref, ["rows"]);
			expect(ref.rows.value).toBe(0);
			const before = computes;
			set(1);
			expect(ref.state.value.kind).toBe("live");
			set(2);
			expect(ref.state.value.kind).toBe("live");
			expect(computes - before).toBe(0);
			expect(ref.rows.value).toBe(2);
			stop();
			ref.release();
			await host.close(context);
		}
	});

	/** Holds back every store read from now on after it ran, until `letGo`; `entered` once one is held. */
	function holdReads() {
		const entered = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const fetch = Read.prototype.fetch;
		Read.prototype.fetch = async function (this: Read, ...args: Parameters<Read["fetch"]>) {
			const run = await fetch.apply(this, args);
			entered.resolve();
			await gate.promise;
			return run;
		} as Read["fetch"];
		return {
			entered: entered.promise,
			letGo: () => gate.resolve(),
			clean: () => {
				Read.prototype.fetch = fetch;
				gate.resolve();
			},
		};
	}

	const Scoped = local("test.scope", {
		version: 1,
		params: { board: str() },
		members: { n: whileFollowed(int()), count: whileFollowed(int()) },
	});

	// Astra, round 4, should 3: another holder's first outcome made a hydrated holder forget its scope and recompute.
	it("another holder's first outcome recomputes nothing for a holder hydrated on the same instance", async () => {
		const w = await followedWorld();
		const followed = { name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)) };
		let runs = 0;
		let set!: (n: number) => void;
		const scoped = {
			name: "@test/scope",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(Scoped, ({ board }, self) => {
					const a = self.writable(0);
					set = (n) => a.set(n);
					return {
						n: self.derive([a], ([value]) => {
							runs += 1;
							return value;
						}),
						count: self.count(self.get(FollowedStore, {}).notes.of, { board }),
					};
				}),
			),
		};
		let reads: ReturnType<typeof holdReads> | undefined;
		try {
			await w.server.reload([followed, scoped], context);
			const first = await w.server.get(Scoped, { board: "a" }, context, { follow: ["n"] });
			expect(first.n.value).toBe(0);
			reads = holdReads();
			const later = w.server.hold(Scoped, { board: "a" }, context, { follow: ["count"] });
			await reads.entered;
			expect([later.state.value.kind, first.state.value.kind]).toEqual(["loading", "live"]);
			const before = runs;
			set(1);
			reads.letGo();
			await until(() => later.state.value.kind === "live");
			await transported();
			expect(runs - before).toBe(0);
			expect([first.n.value, later.count.value]).toEqual([1, 0]);
			first.release();
			later.release();
		} finally {
			reads?.clean();
			await w.close();
		}
	});

	const Draining = remote("test.drain", {
		version: 1,
		params: { board: str() },
		hostAddress: () => Server(),
		state: { a: whileFollowed(int()), b: whileFollowed(int()) },
		methods: { busy: method() },
	});
	// Its replacement at the same version: index 1 is `b` to the old instance's holds, `c` to the new contract.
	const Replacing = remote("test.drain", {
		version: 1,
		params: { board: str() },
		hostAddress: () => Server(),
		state: { a: whileFollowed(int()), c: whileFollowed(int()) },
		methods: { busy: method() },
	});

	/** A server serving `Draining` whose `busy` runs until `finish`; its replacement; two clients of one reader. */
	async function draining() {
		const w = await followedWorld();
		const followed = { name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)) };
		const finish = Promise.withResolvers<null>();
		const called = Promise.withResolvers<void>();
		const old = {
			name: "@test/drain",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(Draining, ({ board }, _principal, self) => ({
					a: self.count(self.get(FollowedStore, {}).notes.of, { board }),
					b: constant(7),
					busy: () => {
						called.resolve();
						return finish.promise;
					},
				})),
			),
		};
		const next = {
			name: "@test/drain",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(Replacing, () => ({ a: constant(1), c: constant(2), busy: async () => null })),
			),
		};
		await w.server.reload([followed, old], context);
		const [one, two] = [await w.client("reader"), await w.client("reader")];
		// A call keeps the old instance draining (open) after the reload until it finishes.
		const keep = await one.host.get(Draining, { board: "a" }, context);
		const busy = keep.busy(context);
		await called.promise;
		const replace = () => w.server.reload([followed, next], context);
		const close = async () => {
			finish.resolve(null);
			await busy;
			keep.release();
			await transported();
			await w.close();
		};
		return { two, replace, finish, close };
	}

	// Astra, round 4, must 1: a follow on a draining instance's pending hold was read off the replacement's contract.
	it("a follow reaching a pending hold on a draining instance names members by that instance's contract", async () => {
		const d = await draining();
		const reads = holdReads();
		try {
			const first = d.two.host.hold(Draining, { board: "a" }, context, { follow: ["a"] });
			await reads.entered;
			expect(first.state.value.kind).toBe("loading");
			const reloading = d.replace();
			await transported();
			const b = d.two.host.hold(Draining, { board: "a" }, context, { follow: ["b"] });
			first.release();
			await until(() => b.state.value.kind === "live");
			expect(b.b.value).toBe(7);
			b.release();
			reads.letGo();
			d.finish.resolve(null);
			await reloading;
		} finally {
			reads.clean();
			await d.close();
		}
	});

	// The same reading on main's path (no declared follow): a watch on a hold bound to a draining instance.
	it("a follow reaching a bound hold on a draining instance names its members by that instance's contract", async () => {
		const d = await draining();
		try {
			const plain = await d.two.host.get(Draining, { board: "a" }, context);
			const reloading = d.replace();
			await transported();
			const watch = await plain.b.watch(context);
			await until(() => {
				try {
					return plain.b.value === 7;
				} catch {
					return false;
				}
			});
			await watch.stop();
			plain.release();
			d.finish.resolve(null);
			await reloading;
		} finally {
			await d.close();
		}
	});

	const Counting = local("test.failed-successor", {
		version: 1,
		params: { board: str() },
		members: { count: whileFollowed(int()) },
	});

	// Astra, round 4, should 4: a successor that failed left the detached instance's wait holding its source.
	it("an instance's first-outcome waits end when it detaches, also when its successor fails (GC)", async () => {
		const w = await followedWorld();
		const followed = { name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)) };
		const old = {
			name: "@test/obsolete",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(Counting, ({ board }, self) => ({
					count: self.count(self.get(FollowedStore, {}).notes.of, { board }),
				})),
			),
		};
		const next = {
			name: "@test/obsolete",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(Counting, (_params, self) => {
					self.open(
						async () => {
							throw broken(new Error("cannot open"));
						},
						() => {},
					);
					return { count: constant(2) };
				}),
			),
		};
		const has = FirstOutcomes.prototype.has;
		let waited: WeakRef<object> | undefined;
		let reads: ReturnType<typeof holdReads> | undefined;
		try {
			await w.server.reload([followed, old], context);
			const keep = await w.server.get(Counting, { board: "a" }, context);
			reads = holdReads();
			FirstOutcomes.prototype.has = function (this: FirstOutcomes, source) {
				const answer = has.call(this, source);
				if (!answer) waited = new WeakRef(source);
				return answer;
			};
			const pending = w.server.hold(Counting, { board: "a" }, context, { follow: ["count"] });
			await reads.entered;
			expect([pending.state.value.kind, waited !== undefined]).toEqual(["loading", true]);
			await w.server.reload([followed, next], context);
			reads.letGo();
			await until(() => pending.state.value.kind === "failed");
			await transported();
			// Both holders still mounted: the old instance's source goes with the instance.
			await expectCollected(waited!);
			pending.release();
			keep.release();
		} finally {
			FirstOutcomes.prototype.has = has;
			reads?.clean();
			await transported();
			await w.close();
		}
	});

	// Astra, round 4, must 2: a detached reference lost the last value of a declared member nobody had read.
	it.each(["unread", "read"])(
		"a detached reference keeps the last value of a member its hold declared: %s",
		async (mode) => {
			const Last = local("test.last", {
				version: 1,
				params: { a: str() },
				members: { n: whileFollowed(int()), plain: int() },
			});
			const { host } = await loaded((h) => h.serve(Last, () => ({ n: constant(7), plain: constant(4) })));
			try {
				const ref = await host.get(Last, { a: "a" }, context, { follow: ["n"] });
				if (mode === "read") expect(ref.n.value).toBe(7);
				await host.reload([], context);
				await until(() => ref.state.value.kind === "failed");
				expect([ref.plain.value, ref.n.value]).toEqual([4, 7]);
				ref.release();
			} finally {
				await host.close(context);
			}
		},
	);

	// Astra, round 5, must 1: a replacement's consumer arriving during the drain was read off the draining old instance.
	it.each(["its hold", "a joiner's follow", "a new base"])(
		"a consumer of the replacement arriving during a drain names its members by the replacement: %s",
		async (mode) => {
			const Old = remote("test.drain2", {
				version: 1,
				params: { board: str() },
				hostAddress: () => Server(),
				state: { a: whileFollowed(int()), b: whileFollowed(int()) },
				methods: { busy: method() },
			});
			const Next = remote("test.drain2", {
				version: mode === "a new base" ? 2 : 1,
				params: { board: str() },
				hostAddress: () => Server(),
				state: { a: whileFollowed(int()), c: whileFollowed(int()) },
				methods: { busy: method() },
			});
			const w = await followedWorld();
			const finish = Promise.withResolvers<null>();
			const called = Promise.withResolvers<void>();
			const old = {
				name: "@test/drain2",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Old, () => ({
						a: constant(3),
						b: constant(7),
						busy: () => {
							called.resolve();
							return finish.promise;
						},
					})),
				),
			};
			const next = {
				name: "@test/drain2",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Next, () => ({ a: constant(1), c: constant(2), busy: async () => null })),
				),
			};
			try {
				await w.server.reload([old], context);
				const [one, two] = [await w.client("reader"), await w.client("reader")];
				const keep = await one.host.get(Old, { board: "a" }, context);
				const busy = keep.busy(context);
				await called.promise;
				// The old instance drains its call: the replacement isn't live yet.
				const reloading = w.server.reload([next], context);
				await transported();
				const plain = mode === "a joiner's follow" ? two.host.hold(Next, { board: "a" }, context) : undefined;
				if (plain !== undefined) await transported();
				const ref = two.host.hold(Next, { board: "a" }, context, { follow: ["c"] });
				await transported();
				expect(ref.state.value.kind).toBe("loading");
				expect(two.sent).toContain(mode === "a joiner's follow" ? "follow" : "hold");
				finish.resolve(null);
				await busy;
				await reloading;
				await until(() => ref.state.value.kind === "live");
				expect(ref.c.value).toBe(2);
				ref.release();
				plain?.release();
				keep.release();
			} finally {
				finish.resolve(null);
				await transported();
				await w.close();
			}
		},
	);

	// Astra, round 5, should 1 (and round 4's restart cases): the one detach point ends an instance's waits on any path.
	it.each(["a denial", "a readmission", "a live failure"])(
		"an instance's first-outcome waits end at its detach, both holders mounted: %s",
		async (mode) => {
			const Life = remote("test.life", {
				version: 1,
				params: { board: str() },
				hostAddress: () => Server(),
				admission: obj({ who: str() }),
				state: { count: whileFollowed(int()) },
			});
			const Policy = local("test.policy", { version: 1, params: {}, members: { who: str(), set: method(str()) } });
			const w = await followedWorld();
			const followed = {
				name: "@test/followed",
				facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)),
			};
			let selfOf: WeakRef<Self> | undefined;
			const life = {
				name: "@test/life",
				facet: defineFacet<TestPrincipal>((h) => {
					h.serve(Policy, (_params, self) => {
						const who = self.writable("x");
						return {
							who: self.derive([who], ([value]) => value),
							set: async (value) => {
								who.set(value);
								return null;
							},
						};
					});
					h.serve(
						Life,
						({ board }, _principal, { who }, self) => {
							selfOf = new WeakRef(self as Self);
							return {
								count: who === "x" ? self.count(self.get(FollowedStore, {}).notes.of, { board }) : constant(9),
							};
						},
						{
							admit: (_params, _principal, self) =>
								self.derive([self.get(Policy, {}).who], ([who]) =>
									who === "no" ? deny("closed") : allow({ who }),
								),
						},
					);
				}),
			};
			const has = FirstOutcomes.prototype.has;
			let waited: WeakRef<Source> | undefined;
			let reads: ReturnType<typeof holdReads> | undefined;
			try {
				await w.server.reload([followed, life], context);
				const policy = await w.server.get(Policy, {}, context);
				const keep = await w.server.get(Life, { board: "a" }, context);
				reads = holdReads();
				FirstOutcomes.prototype.has = function (this: FirstOutcomes, source) {
					const answer = has.call(this, source);
					if (!answer && waited === undefined) waited = new WeakRef(source);
					return answer;
				};
				const pending = w.server.hold(Life, { board: "a" }, context, { follow: ["count"] });
				await reads.entered;
				expect([pending.state.value.kind, waited !== undefined]).toEqual(["loading", true]);
				if (mode === "a live failure") {
					failLive(chordObjects, selfOf!.deref()!, new ChordError({ code: "unavailable", message: "boom" }));
				} else {
					await policy.set(mode === "a denial" ? "no" : "y", context);
				}
				if (mode === "a live failure") {
					// A failed attempt's admission stays watched for a recovery (it keeps its members): the wait itself ends,
					// at the detach, while the read it waited for is still held back (no outcome ended it).
					await until(() => (waited!.deref()?.dependents.size ?? 0) === 0);
				}
				reads.letGo();
				await until(() => pending.state.value.kind === (mode === "a readmission" ? "live" : "failed"));
				if (mode === "a readmission") expect(pending.count.value).toBe(9);
				if (mode === "a denial") expect(pending.state.value).toMatchObject({ cause: { kind: "denied" } });
				if (mode !== "a live failure") {
					await expectCollected(waited!);
				}
				pending.release();
				keep.release();
				policy.release();
			} finally {
				FirstOutcomes.prototype.has = has;
				reads?.clean();
				await transported();
				await w.close();
			}
		},
	);

	// Astra, round 5, should 2: one live failure reached a waiting consumer as two or three identical `failed` frames.
	it("one live failure reaches a pending hold and a bound one once each", async () => {
		const Failing = remote("test.failure-frames", {
			version: 1,
			params: { board: str() },
			hostAddress: () => Server(),
			state: { count: whileFollowed(int()) },
		});
		const w = await followedWorld();
		const followed = { name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)) };
		let selfOf: WeakRef<Self> | undefined;
		const failing = {
			name: "@test/failure",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(Failing, ({ board }, _principal, self) => {
					selfOf = new WeakRef(self as Self);
					return { count: self.count(self.get(FollowedStore, {}).notes.of, { board }) };
				}),
			),
		};
		let reads: ReturnType<typeof holdReads> | undefined;
		try {
			await w.server.reload([followed, failing], context);
			const [one, two] = [await w.client("reader"), await w.client("reader")];
			const keep = await one.host.get(Failing, { board: "a" }, context);
			reads = holdReads();
			const pending = two.host.hold(Failing, { board: "a" }, context, { follow: ["count"] });
			await reads.entered;
			expect(pending.state.value.kind).toBe("loading");
			failLive(chordObjects, selfOf!.deref()!, new ChordError({ code: "unavailable", message: "boom" }));
			reads.letGo();
			await until(() => pending.state.value.kind === "failed");
			await transported();
			expect([one.received, two.received].map((kinds) => kinds.filter((kind) => kind === "failed").length)).toEqual([
				1, 1,
			]);
			pending.release();
			keep.release();
		} finally {
			reads?.clean();
			await transported();
			await w.close();
		}
	});

	/** v1 of a counter whose v2 serves v1 through a mapping (`n * 10`), with a method a test keeps running. */
	const Rolled = remote("test.downgrade", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { n: whileFollowed(int()) },
		methods: { busy: method() },
	});
	const RolledV2 = evolve(Rolled, (e) => e.state("n", whileFollowed(int())));

	/**
	 * The second client's reads of `Rolled` while v2's instance drains a call and a rollback to v1 waits for it: v2 (`n`
	 * 7, v1 read as 70) is replaced by v1 (`n` 3). `declared`: the first client holds with `{ follow: ["n"] }`, else it
	 * watches `n`.
	 */
	async function rolledBack(declared: boolean, read: (two: Host<TestPrincipal>) => Promise<Reference<typeof Rolled>>) {
		const w = await followedWorld();
		const finish = Promise.withResolvers<null>();
		const called = Promise.withResolvers<void>();
		const newer = {
			name: "@test/downgrade",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(
					RolledV2,
					() => ({
						n: constant(7),
						busy: () => {
							called.resolve();
							return finish.promise;
						},
					}),
					{ accepts: { 1: { state: { n: (raw) => raw * 10 } } } },
				),
			),
		};
		const older = {
			name: "@test/downgrade",
			facet: defineFacet<TestPrincipal>((h) => h.serve(Rolled, () => ({ n: constant(3), busy: async () => null }))),
		};
		try {
			await w.server.reload([newer], context);
			const [one, two] = [await w.client("reader"), await w.client("reader")];
			const keep = await one.host.get(Rolled, {}, context, declared ? { follow: ["n"] } : {});
			const watched = declared ? undefined : await keep.n.watch(context);
			await until(() => keep.n.value === 70);
			const busy = keep.busy(context);
			await called.promise;
			const reloading = w.server.reload([older], context);
			await transported();
			const ref = await read(two.host);
			await until(() => ref.state.value.kind === "live");
			const during = ref.n.value;
			finish.resolve(null);
			await busy;
			await reloading;
			await until(() => ref.n.value === 3);
			ref.release();
			await watched?.stop();
			keep.release();
			return during;
		} finally {
			finish.resolve(null);
			await transported();
			await w.close();
		}
	}

	// Astra, round 6, must 1: a hold on the draining instance emitted its raw member, skipping its consumer's mapping.
	it.each(["its hold", "a joiner's follow"])(
		"a hold on a draining instance reads it through that instance's mapping for its version: %s",
		async (mode) => {
			const during = await rolledBack(true, async (two) => {
				if (mode === "a joiner's follow") await two.get(Rolled, {}, context);
				return two.hold(Rolled, {}, context, { follow: ["n"] });
			});
			expect(during).toBe(70);
		},
	);

	// The same on main's path, no declared follow: a plain watch reaching a hold bound to the draining instance.
	it("a watch through a hold on a draining instance reads that instance's mapping (no declared follow)", async () => {
		let watch: WatchHandle<number> | undefined;
		const during = await rolledBack(false, async (two) => {
			const plain = await two.get(Rolled, {}, context);
			watch = await plain.n.watch(context);
			return plain;
		});
		await watch?.stop();
		expect(during).toBe(70);
	});

	const Paused = remote("test.demand-drain", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { n: whileFollowed(int()) },
		methods: { busy: method() },
	});

	/** `ref.n`'s value now, or `undefined` while it has none. */
	const valueNow = (ref: { readonly n: { readonly value: number } }): number | undefined => {
		try {
			return ref.n.value;
		} catch {
			return undefined;
		}
	};

	// Outside the common case (round 6's must 2 moved to ERNDL-1490): a holder bound to a draining instance binds as
	// without a follow set, and its declared member, followed through the reference, runs there and comes by its own
	// start.
	it.each(["over a link", "on the object's host"])(
		"a declared member of a holder bound to a draining instance comes by its own start, before the drain ends (%s)",
		async (mode) => {
			const w = await followedWorld();
			const followed = {
				name: "@test/followed",
				facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)),
			};
			const finish = Promise.withResolvers<null>();
			const called = Promise.withResolvers<void>();
			const prior = {
				name: "@test/works",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Paused, (_params, _principal, self) => ({
						n: self.count(self.get(FollowedStore, {}).notes.of, { board: "a" }),
						busy: () => {
							called.resolve();
							return finish.promise;
						},
					})),
				),
			};
			const next = {
				name: "@test/works",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Paused, () => ({ n: constant(3), busy: async () => null })),
				),
			};
			try {
				await w.server.reload([followed, prior], context);
				const [one, two] = [await w.client("reader"), await w.client("reader")];
				const [first, second] = mode === "over a link" ? [one.host, two.host] : [w.server, w.server];
				// The plain holder keeps the count paused (it reads nothing).
				const keep = await first.get(Paused, {}, context);
				const busy = keep.busy(context);
				await called.promise;
				const reloading = w.server.reload([followed, next], context);
				await transported();
				const before = w.runs();
				const ref = await second.get(Paused, {}, context, { follow: ["n"] });
				await until(() => valueNow(ref) === 0);
				expect(w.runs() - before).toBe(1);
				ref.release();
				finish.resolve(null);
				await busy;
				await reloading;
				keep.release();
			} finally {
				finish.resolve(null);
				await transported();
				await w.close();
			}
		},
	);

	// Outside the common case (round 6's must 3 moved to ERNDL-1490): a holder of an older version binds as without a
	// follow set; its declared member, followed through the reference, runs through the mapping and comes by its own
	// start.
	it.each([
		["over a link", "removed"],
		["on the object's host", "removed"],
		["over a link", "kept"],
		["on the object's host", "kept"],
	])(
		"a declared member of an older version comes through its mapping by its own start: %s, %s since",
		async (mode, shape) => {
			const V1 = remote("test.removed", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { n: whileFollowed(int()) },
			});
			const V2 = evolve(V1, (e) =>
				shape === "removed"
					? e.removeState("n").addState("count", whileFollowed(int()))
					: e.state("n", whileFollowed(int())),
			);
			const w = await followedWorld();
			const followed = {
				name: "@test/followed",
				facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)),
			};
			const now = {
				name: "@test/now",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(
						V2,
						(_params, _principal, self) =>
							({
								[shape === "removed" ? "count" : "n"]: self.count(self.get(FollowedStore, {}).notes.of, {
									board: "a",
								}),
							}) as never,
						{
							accepts: {
								1: { state: { n: (s: never) => (shape === "removed" ? (s as { count: number }).count : s) } },
							},
						} as never,
					),
				),
			};
			let reads: ReturnType<typeof holdReads> | undefined;
			try {
				await w.server.reload([followed, now], context);
				const [one, two] = [await w.client("reader"), await w.client("reader")];
				const [first, second] = mode === "over a link" ? [one.host, two.host] : [w.server, w.server];
				const keep = await first.get(V2, {}, context);
				reads = holdReads();
				const ref = second.hold(V1, {}, context, { follow: ["n"] });
				// Its mapping's input runs for it, though nothing waits for it: on the object's host the reference is live at
				// once, over a link the provider's `bound` goes at once (the consumer's reference waits for the member's start).
				await reads.entered;
				await transported();
				if (mode === "over a link") expect(two.received.filter((kind) => kind === "bound")).toHaveLength(1);
				else expect(ref.state.value.kind).toBe("live");
				reads.letGo();
				await until(() => ref.state.value.kind === "live" && valueNow(ref) === 0);
				ref.release();
				keep.release();
			} finally {
				reads?.clean();
				await transported();
				await w.close();
			}
		},
	);

	// Astra, round 8, must 1: the reference checked its hydration against the caller's array, which a next hold changed.
	it.each(["over a link", "on the object's host"])(
		"reusing a mutable follow array for the next hold cannot change what an outstanding hold waits for (%s)",
		async (mode) => {
			const Fixed = remote("test.fixed-follows", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { n: whileFollowed(int()), badge: whileFollowed(int()) },
			});
			const w = await followedWorld();
			const followed = {
				name: "@test/followed",
				facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)),
			};
			const fixed = {
				name: "@test/fixed",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Fixed, (_params, _principal, self) => ({
						n: self.count(self.get(FollowedStore, {}).notes.of, { board: "a" }),
						badge: constant(7),
					})),
				),
			};
			let reads: ReturnType<typeof holdReads> | undefined;
			try {
				await w.server.reload([followed, fixed], context);
				const reader = await w.client("reader");
				const host = mode === "over a link" ? reader.host : w.server;
				const keep = await host.get(Fixed, {}, context);
				reads = holdReads();
				const names: ("n" | "badge")[] = ["n"];
				const pending = host.hold(Fixed, {}, context, { follow: names });
				await reads.entered;
				expect(pending.state.value.kind).toBe("loading");
				names[0] = "badge";
				const other = host.hold(Fixed, {}, context, { follow: names });
				await transported();
				expect([pending.state.value.kind, valueNow(pending)]).toEqual(["loading", undefined]);
				reads.letGo();
				await until(() => pending.state.value.kind === "live" && valueNow(pending) === 0);
				expect(other.badge.value).toBe(7);
				other.release();
				pending.release();
				keep.release();
			} finally {
				reads?.clean();
				await transported();
				await w.close();
			}
		},
	);

	// Opus, round 6, nit 13: main's path, no declared follow: a v1 hold pending on its implied member gets one `failed`.
	it("one live failure reaches a hold pending on an older version's implied member once", async () => {
		const V1 = remote("test.implied-failure", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int() },
		});
		const V2 = evolve(V1, (e) => e.state("n", whileFollowed(int())));
		const w = await followedWorld();
		const followed = { name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, w.probe)) };
		let selfOf: WeakRef<Self> | undefined;
		const now = {
			name: "@test/implied-failure",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(
					V2,
					(_params, _principal, self) => {
						selfOf = new WeakRef(self as Self);
						return { n: self.count(self.get(FollowedStore, {}).notes.of, { board: "a" }) };
					},
					{ accepts: { 1: { state: { n: (count) => count } } } },
				),
			),
		};
		let reads: ReturnType<typeof holdReads> | undefined;
		try {
			await w.server.reload([followed, now], context);
			const [one, two] = [await w.client("reader"), await w.client("reader")];
			const keep = await one.host.get(V2, {}, context);
			reads = holdReads();
			const pending = two.host.hold(V1, {}, context);
			await reads.entered;
			expect(pending.state.value.kind).toBe("loading");
			failLive(chordObjects, selfOf!.deref()!, new ChordError({ code: "unavailable", message: "boom" }));
			reads.letGo();
			await until(() => pending.state.value.kind === "failed");
			await transported();
			expect(two.received.filter((kind) => kind === "failed")).toHaveLength(1);
			pending.release();
			keep.release();
		} finally {
			reads?.clean();
			await transported();
			await w.close();
		}
	});

	// Astra, round 2, must 1: placing the hold read the reference's own state again through its member, 680 calls deep.
	it("placing a hold with a constant declared member reads no state of its own again", async () => {
		const { host } = await loaded((h) => h.serve(Counted, () => ({ rows: constant(7) })));
		const none = Binding.prototype.none;
		let depth = 0;
		let deepest = 0;
		const spy = vi.spyOn(Binding.prototype, "none").mockImplementation(function (this: Binding) {
			depth += 1;
			deepest = Math.max(deepest, depth);
			try {
				return none.call(this);
			} finally {
				depth -= 1;
			}
		});
		try {
			const ref = await host.get(Counted, {}, context, { follow: ["rows"] });
			expect(ref.rows.value).toBe(7);
			expect(deepest).toBeLessThanOrEqual(1);
			ref.release();
		} finally {
			spy.mockRestore();
			await host.close(context);
		}
	});

	// Astra, round 2, should 3: a hidden subscriber kept the member computing after hydration; now as a later lease.
	it("once live, the declared member computes only when read, as one a later lease follows", async () => {
		for (const declared of [true, false]) {
			let computes = 0;
			let set!: (n: number) => void;
			const { host } = await loaded((h) =>
				h.serve(Counted, (_params, self) => {
					const n = self.writable(0);
					set = (value) => n.set(value);
					return {
						rows: self.derive([n], ([value]) => {
							computes += 1;
							return value;
						}),
					};
				}),
			);
			const ref = await host.get(Counted, {}, context, declared ? { follow: ["rows"] } : {});
			const stop = declared ? () => {} : followMembers(ref, ["rows"]);
			expect(ref.rows.value).toBe(0);
			const before = computes;
			set(1);
			set(2);
			expect(computes - before).toBe(0);
			expect(ref.rows.value).toBe(2);
			stop();
			ref.release();
			await host.close(context);
		}
	});

	// Opus, round 2, nit 4: the declared follow set is per-binding state: collected with its reference.
	it("a released reference held with a follow set is collected while another holder keeps the object (GC)", async () => {
		const { host } = await loaded((h) => h.serve(Counted, () => ({ rows: constant(7) })));
		const keeper = await host.get(Counted, {}, context);
		const ref = await (async () => {
			const declared = await host.get(Counted, {}, context, { follow: ["rows"] });
			expect(declared.rows.value).toBe(7);
			declared.release();
			return new WeakRef(declared);
		})();
		await expectCollected(ref);
		keeper.release();
		await host.close(context);
	});

	// Astra, round 2, must 2: a kept ended reference held with a declared follow set kept its closed host.
	it("a kept released reference held with a declared follow set keeps no closed host (GC)", async () => {
		const { ref, host } = await (async () => {
			const { host } = await loaded((h) => h.serve(Counted, () => ({ rows: constant(7) })));
			const ref = await host.get(Counted, {}, context, { follow: ["rows"] });
			ref.release();
			await host.close(context);
			return { ref, host: new WeakRef(host) };
		})();
		await expectCollected(host);
		expect(ref.state.value.kind).toBe("ended");
	});
});

describe("followMembers: a lease on followed members by name (ERNDL-1476)", () => {
	const Panel = local("app.named", {
		version: 1,
		params: {},
		members: { shown: whileFollowed(int()), other: whileFollowed(int()), plain: int() },
	});
	const NOT_FOLLOWED = "a followed member has a value only while something follows it";
	const serve = (h: FacetHost) =>
		h.serve(Panel, () => ({ shown: constant(1), other: constant(3), plain: constant(2) }));

	it("follows the named members until the lease ends, the others not", async () => {
		const { host } = await loaded(serve);
		const panel = await host.get(Panel, {}, context);
		const stop = followMembers(panel, ["shown"]);
		expect(panel.shown.value).toBe(1);
		expect(() => panel.other.value).toThrow(NOT_FOLLOWED);
		stop();
		expect(() => panel.shown.value).toThrow(NOT_FOLLOWED);
		// Once: a second call takes no follower the lease no longer has.
		stop();
		await host.close(context);
	});

	it('"all" follows every followed member of the contract', async () => {
		const { host } = await loaded(serve);
		const panel = await host.get(Panel, {}, context);
		const stop = followMembers(panel, "all");
		expect([panel.shown.value, panel.other.value]).toEqual([1, 3]);
		stop();
		await host.close(context);
	});

	it("two leases of one member: the member stays followed until the last ends", async () => {
		const { host } = await loaded(serve);
		const panel = await host.get(Panel, {}, context);
		const first = followMembers(panel, ["shown"]);
		const second = followMembers(panel, ["shown"]);
		first();
		expect(panel.shown.value).toBe(1);
		second();
		expect(() => panel.shown.value).toThrow(NOT_FOLLOWED);
		await host.close(context);
	});

	it("over a link: taken in the hold's turn, it leaves with the hold; the reference live with the member", async () => {
		const world = await followedWorld();
		const client = await world.client("reader");
		const store = await world.server.get(FollowedStore, {}, context);
		await store.add({ board: "b", id: 1, author: "ann" }, context);
		await transported();
		const before = client.sent.length;
		const board = client.host.hold(Board, { board: "b" }, context);
		const stop = followMembers(board, ["list"]);
		const rows: unknown[] = [];
		const states = await board.state.watch(context);
		states.start(async (call) => {
			if (call.kind === "value" && call.value.kind === "live") rows.push(board.list.value.rows.map(({ id }) => id));
		});
		await transported();
		// One wave: the follow went right behind the hold, before any answer was acknowledged.
		expect(client.sent.slice(before, before + 2)).toEqual(["hold", "follow"]);
		expect(rows).toEqual([[1]]);
		stop();
		await states.stop();
		await world.close();
	});

	it("over a link: the lease outlives the watches; a watch opened again starts at the value, no message", async () => {
		const world = await followedWorld();
		const client = await world.client("reader");
		const board = await client.host.get(Board, { board: "b" }, context);
		const store = await world.server.get(FollowedStore, {}, context);
		const stop = followMembers(board, ["list"]);
		const first = await board.list.watch(context);
		await first.stop();
		await store.add({ board: "b", id: 1, author: "ann" }, context);
		await until(() => board.list.value.rows.length === 1);
		const before = client.sent.length;
		const again = await board.list.watch(context);
		expect(again.value.rows.map(({ id }) => id)).toEqual([1]);
		await again.stop();
		await transported();
		expect(client.sent.slice(before)).toEqual([]);
		stop();
		await transported();
		expect(client.sent.slice(before)).toEqual(["follow"]);
		expect(() => board.list.value).toThrow(NOT_FOLLOWED);
		await world.close();
	});

	it("refuses a name that is no followed member, and a released reference", async () => {
		const { host } = await loaded(serve);
		const panel = await host.get(Panel, {}, context);
		expect(() => followMembers(panel, ["plain"])).toThrow(
			expect.objectContaining({ code: "invalid", reason: "member" }),
		);
		panel.release();
		expect(() => followMembers(panel, ["shown"])).toThrow(expect.objectContaining({ code: "released" }));
		await host.close(context);
	});

	it("a local reference leased in the turn of its hold is live with the member", async () => {
		const { host } = await loaded(serve);
		const panel = host.hold(Panel, {}, context);
		const stop = followMembers(panel, ["shown"]);
		await until(() => panel.state.value.kind === "live");
		expect(panel.shown.value).toBe(1);
		panel.release();
		// The release ended it: its end afterwards changes nothing.
		expect(() => stop()).not.toThrow();
		await host.close(context);
	});

	it("a lease kept after its reference's release holds no reference alive; its call then is harmless (GC)", async () => {
		const { host } = await loaded(serve);
		const kept: (() => void)[] = [];
		const ref = await (async () => {
			const panel = await host.get(Panel, {}, context);
			kept.push(followMembers(panel, ["shown"]));
			panel.release();
			return new WeakRef(panel);
		})();
		await expectCollected(ref);
		expect(() => kept[0]!()).not.toThrow();
		await host.close(context);
	});

	it("a stopped lease its caller keeps holds no reference alive (GC)", async () => {
		const { host } = await loaded(serve);
		const kept: (() => void)[] = [];
		const ref = await (async () => {
			const panel = await host.get(Panel, {}, context);
			const stop = followMembers(panel, "all");
			stop();
			kept.push(stop);
			panel.release();
			return new WeakRef(panel);
		})();
		await expectCollected(ref);
		expect(kept).toHaveLength(1);
		await host.close(context);
	});
});

// Astra, ERNDL-1797 review round 1: the direct keyed opens are outside the wait (design §11): an older reader's pinned
// key is a mapping derive that can fail with no last value while live.
describe("a pinned key failed with no last value (ERNDL-1797)", () => {
	it("rejects `at(key).watch` with the failure, while the same key re-exposed as a member waits for its value", async () => {
		const V1 = local("test.key", { version: 1, params: {}, members: { rows: keyed(int()), set: method(int()) } });
		const V2 = evolve(V1, (e) => e.keyed("rows", obj({ n: int() })));
		const Rows = defineDocument("rows", {
			version: 1,
			schema: obj({ n: int() }),
			initial: () => ({ n: 0 }),
			keyed: true,
		});
		const View = local("test.view", { version: 1, params: {}, members: { n: int() } });
		let pin!: Watchable<number>;
		const { host } = await loaded((h) => {
			h.serve(
				V2,
				(_params, self) => {
					const rows = self.document(Rows);
					return {
						rows,
						set: async (n, ctx) => {
							await rows.change(
								"a",
								(draft) => {
									draft.n = n;
								},
								ctx,
							);
							return null;
						},
					};
				},
				{
					accepts: {
						1: {
							keyed: {
								rows: (current) => {
									if (!current.n) throw new Error("unmapped");
									return current.n;
								},
							},
						},
					},
				},
			);
			h.serve(View, (_params, self) => {
				pin = self.get(V1, {}).rows.at("a");
				return { n: pin };
			});
		});
		const reader = await host.get(View, {}, context);
		expect(() => pin.value).toThrow("unmapped");
		await expect(pin.watch(context)).rejects.toThrow("unmapped");
		const reexposed = reader.n.watch(context);
		await delivered();
		await (await host.get(V2, {}, context)).set(9, context);
		expect((await reexposed).value).toBe(9);
		expect(pin.value).toBe(9);
		await host.close(context);
	});
});

describe("what a refused reference keeps (hot swap)", () => {
	const Placed = remote("gc.placed", { version: 1, params: {}, hostAddress: () => Server(), state: { n: int() } });

	/**
	 * The provider's plugin at generation `generation`: its copy of the type places by its own code, which throws at
	 * generation 0 (an Error with a cause, of the plugin's code); a weak reference to that code.
	 */
	function provider(generation: number) {
		const code = { generation };
		const Type = remote("gc.placed", {
			version: 1,
			params: {},
			hostAddress: () => {
				if (code.generation === 0) throw new Error("no address", { cause: new Error("below") });
				return Server();
			},
			state: { n: int() },
		});
		const facet = defineFacet((h) => h.serve(Type, () => ({ n: constant(1) })));
		return { plugins: [{ name: "@gc/placed", facet }], code: new WeakRef(code) };
	}

	it("on its own host: refused broken by the provider's placement, it keeps none of that code once replaced", async () => {
		const server = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const code = await (async () => {
			const { plugins, code } = provider(0);
			await server.load(plugins, context);
			return code;
		})();
		const client: Host = server;
		try {
			const ref = client.hold(Placed, {}, context);
			await waitFor(() => expect(ref.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } }));
			await server.reload(provider(1).plugins, context);
			await expectCollected(code);
			expect(ref.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } });
			ref.release();
		} finally {
			if (client !== server) await client.close(context);
			await server.close(context);
		}
	});
});
