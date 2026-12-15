// Tests of a reference's members (`ReferenceSource`; slice 6a §1.2, §1.4; decision "References are the only
// indirection"): consumers' watches and derives over `ref.member` pass straight through to the instance's member while
// live, keep the last value while it points at nothing (one `failed` call for a failure), move by name to the next
// instance (one frame, whole after a failure).

import { describe, expect, it } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, bool, int, keyed, local, method, obj, remote, str, whileFollowed } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { defineDocument, type SingletonHandle } from "../../src/documents/index.ts";
import {
	allow,
	createHost,
	defineFacet,
	followMembers,
	type Reference,
	type Self,
	type StoreSelf,
} from "../../src/host/index.ts";
import { ChordObject } from "../../src/host/object.ts";
import { resolveWatchable } from "../../src/host/reference.ts";
import { ReferenceSource } from "../../src/host/reference-source.ts";
import { Replica } from "../../src/remote/replica.ts";
import { constant } from "../../src/state/index.ts";
import { Batch, FramedSource, type Source, type Subscriber, type WatchStart } from "../../src/state/internal.ts";
import type { WatchHandle } from "../../src/watch.ts";
import {
	changesOf,
	delivered,
	expectCollected,
	failLive,
	flushed,
	holdNextCommit,
	instancesOf,
	linked,
	loaded,
	memoryStore,
	metered,
	pendingWatch,
	Server,
	transported,
	until,
	valuesOf,
} from "../support.ts";

const attempted = instancesOf(ChordObject, "attempt");

const List = defineDocument("list", { schema: obj({ items: arr(str()) }), version: 1, initial: () => ({ items: [] }) });
const Store = local("app.store", {
	version: 1,
	params: {},
	members: { list: obj({ items: arr(str()) }), count: int(), add: method(obj({ text: str() })) },
});
const Viewer = local("app.count-viewer", { version: 1, params: {}, members: { tens: int() } });

/** Serves `Store` (a list, its count, `add`) and `Viewer` (a derive over the store's count); `attempts` are the store's. */
async function served(options: Parameters<typeof loaded>[1] = {}) {
	const attempts: Self[] = [];
	const lists: SingletonHandle<{ items: string[] }>[] = [];
	const { host, errors } = await loaded((h) => {
		h.serve(Store, (_, self) => {
			attempts.push(self);
			const list = self.document(List);
			lists.push(list);
			return {
				list,
				count: self.derive([list], ([l]) => l.items.length),
				add: async ({ text }: { text: string }, ctx: Context) => {
					await list.change((draft) => void draft.items.push(text), ctx);
					return null;
				},
			};
		});
		h.serve(Viewer, (_, self) => ({ tens: self.derive([self.get(Store, {}).count], ([n]) => n * 10) }));
	}, options);
	const store = await host.get(Store, {}, context);
	const fail = (): void =>
		failLive(attempted, attempts.at(-1)!, new ChordError({ code: "unavailable", message: "boom" }));
	return { host, errors, store, attempts, lists, fail };
}

describe("following the live attempt", () => {
	it("passes the member's frames on as they are, and keeps a derive member lazy while nothing watches it", async () => {
		const { telemetry, counts } = await metered();
		const { host, store, lists: handles } = await served({ telemetry });
		expect(store.count.value).toBe(0);
		const computes = (): number => counts()["chord.derive.computes"] ?? 0;
		const before = computes();
		expect(before).toBeGreaterThan(0);
		await store.add({ text: "a" }, context);
		await store.add({ text: "b" }, context);
		// Unwatched: marked only, computed by the next read.
		expect(computes()).toBe(before);
		expect(store.count.value).toBe(2);
		const watch = await store.count.watch(context);
		const counted = changesOf(watch);
		const lists = changesOf(await store.list.watch(context));
		const own = changesOf(await handles[0]!.watch(context));
		await store.add({ text: "c" }, context);
		await delivered();
		expect(counted).toEqual([{ kind: "value", value: 3, ops: [["r", 3]], retired: false }]);
		// The slot's own change, not a copy.
		expect(lists).toHaveLength(1);
		expect(lists[0]).toBe(own[0]);
		await watch.stop();
		await delivered();
		const stopped = computes();
		await store.add({ text: "d" }, context);
		expect(computes()).toBe(stopped);
		await host.close(context);
	});
});

describe("a failed object's members", () => {
	it("keep their last values and get the failure once; a new watch opens at the last value (slice 6a §1.4)", async () => {
		const { host, store, lists, fail } = await served();
		await store.add({ text: "a" }, context);
		const counted = changesOf(await store.count.watch(context));
		fail();
		await delivered();
		expect(store.state.value.kind).toBe("failed");
		const late = await store.count.watch(context);
		expect(late.value).toBe(1);
		const lately = changesOf(late);
		const listed = changesOf(await store.list.watch(context));
		// The failed attempt's handle is sealed; the slot changes only through a new attempt.
		expect(lists[0]!.value).toEqual({ items: ["a"] });
		store.retry();
		await (await host.get(Store, {}, context)).add({ text: "b" }, context);
		await delivered();
		// The failure once; after it, whole values: the next instance's (unchanged) 1, then 2.
		expect(valuesOf(counted)).toEqual([{ failed: "boom" }, 1, 2]);
		// Opened while failed: at the last value, the failure once, then whole values.
		expect(valuesOf(listed)).toEqual([{ failed: "boom" }, { items: ["a"] }, { items: ["a", "b"] }]);
		expect(valuesOf(lately)).toEqual([{ failed: "boom" }, 1, 2]);
		await host.close(context);
	});

	it("re-exposed from another object hold with the re-exposing object; the provider's source goes on", async () => {
		const Note = obj({ title: str() });
		const Memo = defineDocument("memo", { schema: Note, version: 1, initial: () => ({ title: "" }), keyed: true });
		const Own = defineDocument("own", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });
		const Provider = local("app.provider", {
			version: 1,
			params: {},
			members: { n: int(), notes: keyed(Note), set: method(int()) },
		});
		const Exposer = local("app.exposer", { version: 1, params: {}, members: { n: int(), note: Note } });
		let exposer: Self | undefined;
		const { host } = await loaded((h) => {
			h.serve(Provider, (_, self) => {
				const memos = self.document(Memo);
				const n = self.derive([memos.at("a")], ([note]) => note.title.length);
				return {
					n,
					notes: memos,
					set: async (length, ctx) => {
						await memos.change(
							"a",
							(draft) => {
								draft.title = "x".repeat(length);
							},
							ctx,
						);
						return null;
					},
				};
			});
			h.serve(Exposer, (_, self) => {
				exposer = self;
				self.document(Own);
				const provider = self.get(Provider, {});
				return { n: provider.n, note: provider.notes.at("a") };
			});
		});
		const provider = await host.get(Provider, {}, context);
		const exposed = await host.get(Exposer, {}, context);
		await provider.set(1, context);
		const exposedN = changesOf(await exposed.n.watch(context));
		const exposedNote = changesOf(await exposed.note.watch(context));
		const providerN = changesOf(await provider.n.watch(context));
		failLive(attempted, exposer!, new ChordError({ code: "unavailable", message: "boom" }));
		await delivered();
		await provider.set(7, context);
		await delivered();
		expect(exposed.state.value.kind).toBe("failed");
		expect([exposed.n.value, exposed.note.value]).toEqual([1, { title: "x" }]);
		expect([exposedN, exposedNote].map((calls) => calls.map((call) => call.kind))).toEqual([["failed"], ["failed"]]);
		expect(provider.n.value).toBe(7);
		expect(valuesOf(providerN)).toEqual([7]);
		await host.close(context);
	});
});

describe("the window of a live failure", () => {
	it("every member follows on while an admitted commit of the object runs, then all hold (audit A10)", async () => {
		const Counter = defineDocument("counter", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });
		const Persisted = defineDocument("own", {
			schema: obj({ n: int() }),
			version: 1,
			initial: () => ({ n: 0 }),
			persist: true,
			checkpointWhen: () => false,
		});
		const Provider = local("app.provider", { version: 1, params: {}, members: { n: int(), set: method(int()) } });
		const Exposer = local("app.exposer", { version: 1, params: {}, members: { n: int(), own: obj({ n: int() }) } });
		const store = await memoryStore();
		let exposer: StoreSelf | undefined;
		let own: SingletonHandle<{ n: number }> | undefined;
		const { host } = await loaded(
			(h) => {
				h.serve(Provider, (_, self) => {
					const doc = self.document(Counter);
					return {
						n: self.derive([doc], ([d]) => d.n),
						set: async (n, ctx) => {
							await doc.change((draft) => {
								draft.n = n;
							}, ctx);
							return null;
						},
					};
				});
				h.serve(Exposer, (_, self) => {
					exposer = self;
					own = self.document(Persisted);
					return { n: self.get(Provider, {}).n, own };
				});
			},
			{ store },
		);
		const provider = await host.get(Provider, {}, context);
		const exposed = await host.get(Exposer, {}, context);
		await provider.set(1, context);
		const frames = changesOf(await exposed.n.watch(context));
		const owned = changesOf(await exposed.own.watch(context));
		const held = holdNextCommit(store);
		const change = own!.change((draft) => {
			draft.n = 5;
		}, context);
		await held.entered;
		failLive(attempted, exposer!, new ChordError({ code: "unavailable", message: "boom" }));
		await provider.set(9, context);
		await delivered();
		// A re-exposed member shows one more change of its provider in the window.
		expect([exposed.n.value, frames.map((call) => call.kind)]).toEqual([9, ["value"]]);
		held.release();
		await change;
		await delivered();
		// The object's own admitted commit still publishes once; then every member holds (the failure once).
		expect(valuesOf(owned)).toEqual([{ n: 5 }, { failed: "boom" }]);
		expect([exposed.n.value, frames.map((call) => call.kind)]).toEqual([9, ["value", "failed"]]);
		await host.close(context);
		await store.close(context);
	});
});

describe("re-binding when a new attempt goes live", () => {
	it("recovers a consumer's derive that failed on the provider's earlier error, and the derives downstream", async () => {
		const Counted = local("app.counted", { version: 1, params: {}, members: { count: int(), add: method(str()) } });
		const Tens = local("app.tens", { version: 1, params: {}, members: { tens: int(), hundreds: int() } });
		const selves: Self[] = [];
		const { host } = await loaded((h) => {
			h.serve(Counted, (_, self) => {
				selves.push(self);
				const first = selves.length === 1;
				const list = self.document(List);
				return {
					count: self.derive([list], ([l]) => {
						if (first && l.items.length === 1) throw new Error("count broke");
						return l.items.length;
					}),
					add: async (text, ctx) => {
						await list.change((draft) => void draft.items.push(text), ctx);
						return null;
					},
				};
			});
			h.serve(Tens, (_, self) => {
				const tens = self.derive([self.get(Counted, {}).count], ([n]) => n * 10);
				return { tens, hundreds: self.derive([tens], ([n]) => n * 10) };
			});
		});
		const counted = await host.get(Counted, {}, context);
		const tens = await host.get(Tens, {}, context);
		await counted.add("a", context);
		expect(() => tens.tens.value).toThrow("count broke");
		expect(() => tens.hundreds.value).toThrow("count broke");
		failLive(attempted, selves[0]!, new ChordError({ code: "unavailable", message: "boom" }));
		counted.retry();
		(await host.get(Counted, {}, context)).release();
		expect([tens.tens.value, tens.hundreds.value]).toEqual([10, 100]);
		const frames = changesOf(await tens.hundreds.watch(context));
		await counted.add("b", context);
		await delivered();
		expect(valuesOf(frames)).toEqual([200]);
		await host.close(context);
	});

	it("re-binds a consumer's derive over a retried provider's derive member, and its watches get frames again", async () => {
		const { host, store, fail } = await served();
		const viewer = await host.get(Viewer, {}, context);
		const tens = changesOf(await viewer.tens.watch(context));
		const counted = changesOf(await store.count.watch(context));
		await store.add({ text: "a" }, context);
		await delivered();
		fail();
		await delivered();
		expect([store.count.value, viewer.tens.value]).toEqual([1, 10]);
		store.retry();
		await (await host.get(Store, {}, context)).add({ text: "b" }, context);
		await delivered();
		expect(viewer.state.value.kind).toBe("live");
		expect([store.count.value, viewer.tens.value]).toEqual([2, 20]);
		// A derive over the held member keeps its last value (no failure); the member's watch gets it once.
		expect(valuesOf(tens)).toEqual([10, 20]);
		expect(valuesOf(counted)).toEqual([1, { failed: "boom" }, 1, 2]);
		await host.close(context);
	});

	it("sends one frame from the last value when the new attempt's member differs", async () => {
		const Shown = local("app.shown", { version: 1, params: {}, members: { label: str() } });
		const labels = ["old", "new"];
		let attempt = 0;
		const selves: Self[] = [];
		const { host } = await loaded((h) =>
			h.serve(Shown, (_, self) => {
				selves.push(self);
				self.document(List);
				const label = labels[attempt++]!;
				return { label: self.derive([], () => label) };
			}),
		);
		const shown = await host.get(Shown, {}, context);
		const frames = changesOf(await shown.label.watch(context));
		failLive(attempted, selves[0]!, new ChordError({ code: "unavailable", message: "boom" }));
		shown.retry();
		(await host.get(Shown, {}, context)).release();
		await delivered();
		expect(shown.label.value).toBe("new");
		expect(frames).toEqual([{ kind: "value", value: "new", ops: [["r", "new"]], retired: false }]);
		await host.close(context);
	});
});

describe("subscribers", () => {
	it("a hold over a link on a remote object re-exposing a local member gets frames again after the local retry", async () => {
		const Count = local("app.count", { version: 1, params: {}, members: { n: obj({ n: int() }), add: method() } });
		const View = remote("app.view", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: obj({ n: int() }) },
		});
		const Counter = defineDocument("counter", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });
		const selves: Self[] = [];
		const { server, client } = await linked((h) => {
			h.serve(Count, (_, self) => {
				selves.push(self);
				const counter = self.document(Counter);
				return {
					n: self.derive([counter], ([c]) => ({ n: c.n * 10 })),
					add: async (ctx: Context) => {
						await counter.change((draft) => void draft.n++, ctx);
						return null;
					},
				};
			});
			h.serve(View, (_, _principal, self) => ({ n: self.get(Count, {}).n }));
		});
		const count = await server.get(Count, {}, context);
		const view = await client.get(View, {}, context);
		const frames = changesOf(await view.n.watch(context));
		await count.add(context);
		await transported();
		failLive(attempted, selves[0]!, new ChordError({ code: "unavailable", message: "boom" }));
		count.retry();
		await (await server.get(Count, {}, context)).add(context);
		await transported();
		expect(view.n.value).toEqual({ n: 20 });
		expect(valuesOf(frames)).toEqual([{ n: 10 }, { n: 20 }]);
		await client.close(context);
		await server.close(context);
	});
});

describe("subscribers, directly", () => {
	it("are fed the member's calls: a failure, then its recovery at the re-bind as a root replacement", async () => {
		const Counted = local("app.counted", { version: 1, params: {}, members: { count: int(), add: method(str()) } });
		const selves: Self[] = [];
		const { host } = await loaded((h) =>
			h.serve(Counted, (_, self) => {
				selves.push(self);
				const first = selves.length === 1;
				const list = self.document(List);
				return {
					count: self.derive([list], ([l]) => {
						if (first && l.items.length === 2) throw new Error("count broke");
						return l.items.length;
					}),
					add: async (text, ctx) => {
						await list.change((draft) => void draft.items.push(text), ctx);
						return null;
					},
				};
			}),
		);
		const counted = await host.get(Counted, {}, context);
		const source = resolveWatchable(counted.count) as Source;
		const events: unknown[] = [];
		const subscriber: Subscriber = {
			advance: (call) =>
				void events.push(call.kind === "value" ? [call.value, call.ops] : (call.error as Error).message),
			end: (end) => void events.push(end.kind),
			endAfterDelivery: () => void events.push("ended"),
		};
		expect(source.value).toBe(0);
		source.subscribe(subscriber);
		await counted.add("a", context);
		await counted.add("b", context);
		failLive(attempted, selves[0]!, new ChordError({ code: "unavailable", message: "boom" }));
		counted.retry();
		await (await host.get(Counted, {}, context)).add("c", context);
		expect(counted.count.value).toBe(3);
		expect(events).toEqual([[1, [["r", 1]]], "count broke", [2, [["r", 2]]], [3, [["r", 3]]]]);
		await host.close(context);
	});
});

describe("an ended reference's source (ERNDL-1536)", () => {
	const batch = new Batch(() => {}, undefined);
	const owner = { none: () => new ChordError({ code: "not_ready", message: "none" }) };
	const end = new ChordError({ code: "released", message: "app.x: released" });

	it("reads, before its end, the bound member's value, its held value while its target failed, its own failure; keeps it", () => {
		const bound = new ReferenceSource(batch, owner);
		batch.commit(() => bound.bind(constant(1) as unknown as Source), context);
		const held = new ReferenceSource(batch, owner);
		batch.commit(() => held.bind(constant(2) as unknown as Source), context);
		batch.commit(
			() => held.fail(new ChordError({ code: "unavailable", message: "its object failed" }), context),
			context,
		);
		const lacking = new ReferenceSource(batch, owner);
		const forbidden = new ChordError({ code: "forbidden", message: "not granted" });
		batch.commit(() => lacking.vanish(forbidden, context), context);
		const never = new ReferenceSource(batch, owner);
		batch.commit(() => {
			for (const source of [bound, held, lacking, never]) source.end(end, source.kept);
		}, context);
		expect([bound.value, held.value]).toEqual([1, 2]);
		expect(() => lacking.value).toThrow("not granted");
		expect(() => never.value).toThrow("app.x: released");
		// What a new watch starts at (a re-exposure's holder): the kept value, which never moves; else a failure.
		expect([bound.start(), lacking.start(), never.start()]).toEqual([
			{ kind: "value", value: 1 },
			{ kind: "failed", error: forbidden, last: undefined },
			{ kind: "failed", error: end, last: undefined },
		]);
	});

	it("keeps the state it is handed at its end, marks its dependents (an admission learns of the end so), ends its subscribers", () => {
		const source = new ReferenceSource(batch, owner);
		batch.commit(() => source.bind(constant(1) as unknown as Source), context);
		const told: string[] = [];
		source.dependents.add({ invalidate: () => void told.push("marked"), sourceRetired: () => {} });
		source.subscribe({ advance: () => {}, end: (ended) => void told.push(ended.kind), endAfterDelivery: () => {} });
		// It keeps what it is handed (read before its reference let go), not what its member reads at the end.
		batch.commit(() => source.end(end, { kind: "value", value: 2 }), context);
		expect(told).toEqual(["ended", "marked"]);
		expect(source.value).toBe(2);
	});
});

describe("a member the new attempt was not granted (slice 15 §1.4)", () => {
	it("fails: its watch gets one failure call and stays open, reads throw forbidden; a later grant brings it back", async () => {
		const Two = remote("app.two", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int(), m: int() },
			ticks: { counter: { gives: ["n"] } },
		});
		const Grants = local("app.grants", { version: 1, params: {}, members: { n: bool(), set: method(bool()) } });
		const owner = { kind: "owner" } as const;
		const host = createHost<typeof owner>({ address: Server(), principal: owner, onError: () => {} });
		let built = 0;
		const facet = defineFacet<typeof owner>((h) => {
			h.serve(Grants, (_params, self) => {
				const granted = self.writable(true);
				return {
					n: self.derive([granted], ([value]) => value),
					set: async (next) => {
						granted.set(next);
						return null;
					},
				};
			});
			h.serve(Two, () => ({ n: () => constant(++built), m: constant(0) }), {
				admit: (_params, _principal, self) =>
					self.derive([self.get(Grants, {}).n], ([n]) => (n ? allow({ granted: ["counter"] }) : allow({}))),
			});
		});
		await host.load([{ name: "@test/app", facet }], context);
		const two = await host.get(Two, {}, context);
		const grants = await host.get(Grants, {}, context);
		const n = two.n!;
		const calls = changesOf(await n.watch(context));
		await grants.set(false, context);
		await until(() => two.state.value.kind === "live" && two.n === undefined);
		await delivered();
		expect(calls).toEqual([{ kind: "failed", error: expect.objectContaining({ code: "forbidden" }) }]);
		expect(() => n.value).toThrow('app.two has not granted "n"');
		await grants.set(true, context);
		await until(() => two.n !== undefined);
		await delivered();
		expect(two.n).toBe(n);
		expect(n.value).toBe(2);
		expect(calls.at(-1)).toEqual({ kind: "value", value: 2, ops: [["r", 2]], retired: false });
		await host.close(context);
	});
});

describe("an ended object's members", () => {
	const Paged = local("app.paged", { version: 1, params: { id: int() }, members: { n: int() } });

	/** Ends the object `app.paged(1)`, which a live consumer declared. */
	function endPaged(): void {
		for (const object of attempted) {
			const paged = object.deref();
			if (paged?.label === "app.paged(1)") paged.end();
		}
	}

	it("mark the derives over them: a live consumer's derive computes once more, on the last value", async () => {
		const Reader = local("app.reader", { version: 1, params: {}, members: { twice: int() } });
		let computes = 0;
		const { host } = await loaded((h) => {
			h.serve(Paged, () => ({ n: constant(4) }));
			h.serve(Reader, (_, self) => ({
				twice: self.derive([self.get(Paged, { id: 1 }).n], ([n]) => {
					computes++;
					return n * 2;
				}),
			}));
		});
		const reader = await host.get(Reader, {}, context);
		expect([reader.twice.value, computes]).toEqual([8, 1]);
		endPaged();
		// The consumer stays live (its dependency check is behind it): the dependency's last value, as over a link.
		expect([reader.twice.value, computes, reader.state.value.kind]).toEqual([8, 2, "live"]);
		await host.close(context);
	});

	it("re-exposed, keep the last value: a watch through it ends with the dependency, a new one opens at that value", async () => {
		const Reader = local("app.reader", { version: 1, params: {}, members: { n: int() } });
		const { host } = await loaded((h) => {
			h.serve(Paged, () => ({ n: constant(4) }));
			h.serve(Reader, (_, self) => ({ n: self.get(Paged, { id: 1 }).n }));
		});
		const reader = await host.get(Reader, {}, context);
		const watch = await reader.n.watch(context);
		endPaged();
		expect(await watch.closed).toEqual({ kind: "ended" });
		expect(reader.n.value).toBe(4);
		const again = await reader.n.watch(context);
		expect(again.value).toBe(4);
		await again.stop();
		await host.close(context);
	});
});

describe("member sources and memory", () => {
	it("a failed attempt is collected after a retry while the object, its member source and a retained watch live", async () => {
		const attempts: WeakRef<Self>[] = [];
		const { host } = await loaded((h) =>
			h.serve(Store, (_, self) => {
				attempts.push(new WeakRef(self));
				const list = self.document(List);
				return {
					list,
					count: self.derive([list], ([l]) => l.items.length),
					add: async ({ text }, ctx) => {
						await list.change((draft) => void draft.items.push(text), ctx);
						return null;
					},
				};
			}),
		);
		const store = await host.get(Store, {}, context);
		const frames = changesOf(await store.count.watch(context));
		failLive(attempted, attempts[0]!.deref()!, new ChordError({ code: "unavailable", message: "boom" }));
		store.retry();
		(await host.get(Store, {}, context)).release();
		await store.add({ text: "a" }, context);
		await delivered();
		expect(valuesOf(frames)).toEqual([1]);
		await expectCollected(attempts[0]!);
		expect(attempts[1]!.deref()).toBeDefined();
		await host.close(context);
	});

	it("an ended object's member sources are collected with it", async () => {
		const refs = await (async () => {
			const { host, store } = await served();
			const source = resolveWatchable(store.count);
			expect(source?.value).toBe(0);
			const ref = new WeakRef(source!);
			await host.close(context);
			return [ref];
		})();
		await expectCollected(...refs);
	});
});

describe('what a reference keeps (decision "References are the only indirection")', () => {
	it("keeps nothing of an ended instance while it waits with an open watch, its failure's error included", async () => {
		const Count = local("app.kept", { version: 1, params: {}, members: { n: int() } });
		const Doc = defineDocument("kept", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 5 }) });
		const selves: WeakRef<object>[] = [];
		const facet = defineFacet((h) =>
			h.serve(Count, (_, self) => {
				selves.push(new WeakRef(self));
				const doc = self.document(Doc);
				return { n: self.derive([doc], ([value]) => value.n) };
			}),
		);
		const host = createHost({ onError: () => {} });
		const from = attempted.length;
		await host.load([{ name: "@app/kept", facet }], context);
		let ref: Reference<typeof Count> | undefined = await host.get(Count, {}, context);
		const watch = await ref.n.watch(context);
		const calls = changesOf(watch);
		const objects = attempted.slice(from);
		const documents = objects.map((object) => new WeakRef(object.deref()!.documents));
		// Removed: the reference waits with its last value and its failure; the instance ends.
		await host.reload([], context);
		await delivered();
		const state = ref.state.value;
		if (state.kind !== "failed") throw new Error("expected failed");
		const kept = state.cause.error;
		expect([ref.n.value, valuesOf(calls)]).toEqual([5, [{ failed: kept.message }]]);
		await expectCollected(...selves, ...objects, ...documents);
		// Released: its last values and bindings go with it.
		const released = new WeakRef(ref);
		await watch.stop();
		ref.release();
		ref = undefined;
		await expectCollected(released);
		expect(kept.code).toBe("unavailable");
		await host.close(context);
	});

	it("never takes values from an instance it never attached to: a reference made while its object is failed has none", async () => {
		const { host, store, fail } = await served();
		await store.add({ text: "a" }, context);
		fail();
		await delivered();
		const late = host.hold(Store, {}, context);
		expect(store.count.value).toBe(1);
		expect(() => late.count.value).toThrow("boom");
		late.release();
		await host.close(context);
	});

	it("computes a consumer's derive over a watched reference member once per commit (cost guard)", async () => {
		const { telemetry, counts } = await metered();
		const { host, store } = await served({ telemetry });
		const viewer = await host.get(Viewer, {}, context);
		const counted = changesOf(await store.count.watch(context));
		const tens = changesOf(await viewer.tens.watch(context));
		await store.add({ text: "a" }, context);
		await delivered();
		const before = counts()["chord.derive.computes"] ?? 0;
		for (const text of ["b", "c", "d"]) await store.add({ text }, context);
		await delivered();
		// The store's count and the viewer's tens: one compute each per commit, nothing for passing through.
		expect((counts()["chord.derive.computes"] ?? 0) - before).toBe(6);
		expect([valuesOf(counted), valuesOf(tens)]).toEqual([
			[1, 2, 3, 4],
			[10, 20, 30, 40],
		]);
		await host.close(context);
	});
});

describe("a reference keeps the last values of what its attached instance granted (final review)", () => {
	it("keeps an unread member of a remote contract served on its host when the type is removed (Astra)", async () => {
		const Type = remote("app.remote-unread", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int() },
		});
		const owner = { kind: "owner" } as const;
		const facet = defineFacet<typeof owner>((h) => h.serve(Type, () => ({ n: constant(7) })));
		const host = createHost<typeof owner>({ address: Server(), principal: owner, onError: () => {} });
		await host.load([{ name: "@app/remote-unread", facet }], context);
		const ref = await host.get(Type, {}, context);
		// `n` never read: the removal takes its last value from what the instance granted (the object is live no more).
		await host.reload([], context);
		await delivered();
		expect(ref.n.value).toBe(7);
		ref.release();
		await host.close(context);
	});
});

describe("a failed object lets its ended instance go (final review)", () => {
	it("collects the instance while a reference keeps its last value with an open watch (Astra, GC)", async () => {
		const Type = local("app.failed-gc", { version: 1, params: {}, members: { n: int() } });
		let self: Self | undefined;
		const facet = defineFacet((h) =>
			h.serve(Type, (_, declared) => {
				self = declared;
				return { n: constant(7) };
			}),
		);
		const host = createHost({ onError: () => {} });
		await host.load([{ name: "@app/failed-gc", facet }], context);
		const ref = await host.get(Type, {}, context);
		changesOf(await ref.n.watch(context));
		const instance = new WeakRef(self!);
		failLive(attempted, self!, new ChordError({ code: "unavailable", message: "boom" }));
		self = undefined;
		await flushed();
		await delivered();
		// The object stays failed (host lifetime) and its reference keeps 7: neither keeps the ended instance.
		expect(ref.n.value).toBe(7);
		await expectCollected(instance);
		ref.release();
		await host.close(context);
	});
});

describe('a member its reference has not seen (decision "References share one wire hold")', () => {
	/** A source following a replica of `x` failed after 7, its reference not having seen `x` while `seen.now` is false. */
	const unseen = () => {
		const batch = new Batch(() => {}, undefined);
		const replica = new Replica(batch, { kind: "value", value: 7 });
		batch.commit(() => replica.fail(new Error("x threw")), context);
		const seen = { now: false };
		const source = new ReferenceSource(batch, { none: () => new ChordError({ code: "not_ready", message: "none" }) });
		source.unseen(() => seen.now);
		batch.commit(() => source.bind(replica), context);
		return { batch, source, seen };
	};

	it("starts and opens watches as on a fresh failed snapshot: the failure, no last value from before", () => {
		const { source } = unseen();
		expect(source.start()).toEqual({ kind: "failed", error: new Error("x threw"), last: undefined });
		expect(() => source.openWatch(context)).toThrow("x threw");
	});

	it("held or vanished, keeps no last value from before either", () => {
		const held = unseen();
		held.batch.commit(() => held.source.hold(), context);
		expect(held.source.start()).toMatchObject({ kind: "failed", last: undefined });
		const vanished = unseen();
		const error = new ChordError({ code: "invalid", reason: "member", message: "no x" });
		vanished.batch.commit(() => vanished.source.vanish(error, context), context);
		expect(vanished.source.start()).toEqual({ kind: "failed", error, last: undefined });
	});

	it("once seen, starts at the member's last value, and stays seen", () => {
		const { source, seen } = unseen();
		seen.now = true;
		expect(source.start()).toMatchObject({ kind: "failed", last: 7 });
		seen.now = false;
		expect(source.start()).toMatchObject({ kind: "failed", last: 7 });
	});
});

// Astra, ERNDL-1797 review round 1: a watch waiting to open on a reference's member, across a release, a re-exposure of
// an ended reference and a re-bind to a member failed with a last value.
describe("a watch waiting to open on a member failed before its first value (ERNDL-1797)", () => {
	const Leaf = local("app.leaf", {
		version: 1,
		params: { id: int() },
		members: { value: whileFollowed(int()), fail: method() },
	});
	const Relay = local("app.relay", { version: 1, params: {}, members: { value: whileFollowed(int()) } });

	/**
	 * Leaves 1 and 2 failed after a value: 1's member followed by nothing any more (no last value: a followed member
	 * keeps none), 2's still followed by a watch (its last value 2 stays); a relay re-exposing leaf 1's member directly
	 * (no derive between); `swap` reloads the relay onto leaf 2.
	 */
	async function failedLeaves() {
		const host = createHost({ onError: () => {} });
		const leaf = {
			name: "@test/leaf",
			facet: defineFacet((h) =>
				h.serve(Leaf, ({ id }, self) => {
					const bad = self.writable(false);
					return {
						value: self.derive([bad], ([fails]) => {
							if (fails) throw new Error(`member failed ${id}`);
							return id;
						}),
						fail: async () => {
							bad.set(true);
							return null;
						},
					};
				}),
			),
		};
		let dependency!: Reference<typeof Leaf>;
		const relay = (id: number) => ({
			name: "@test/relay",
			facet: defineFacet((h) =>
				h.serve(Relay, (_params, self) => {
					dependency = self.get(Leaf, { id });
					return { value: dependency.value };
				}),
			),
		});
		await host.load([leaf, relay(1)], context);
		const a = await host.get(Leaf, { id: 1 }, context);
		const b = await host.get(Leaf, { id: 2 }, context);
		const view = await host.get(Relay, {}, context);
		const first = await a.value.watch(context);
		await b.value.watch(context);
		await a.fail(context);
		await b.fail(context);
		await first.stop();
		return { host, a, b, view, dependency, swap: () => host.reload([leaf, relay(2)], context) };
	}

	it("rejects with the reference's end, `released`, when the reference is released while it waits", async () => {
		const { host, a } = await failedLeaves();
		const pending = pendingWatch(a.value);
		await delivered();
		expect(pending.result()).toBe("pending");
		expect(() => a.value.value).toThrow("member failed 1");
		a.release();
		await pending.done;
		expect(pending.result()).toMatchObject({ code: "released" });
		// A read keeps the member's own failure (its last state).
		expect(() => a.value.value).toThrow("member failed 1");
		await host.close(context);
	});

	it("rejects at once with the dependency's end through a direct re-exposure of an ended reference", async () => {
		const { host, dependency, view } = await failedLeaves();
		dependency.release();
		expect(view.state.value.kind).toBe("live");
		const source = resolveWatchable(view.value) as Source;
		await expect(view.value.watch(context)).rejects.toMatchObject({ code: "released" });
		// No waiter left behind on the ended reference: nothing follows the relay's member.
		expect(source.followers).toBe(0);
		// Followed, a read shows the dependency's end too.
		const lease = followMembers(view, ["value"]);
		expect(() => view.value.value).toThrow("released");
		lease();
		await host.close(context);
	});

	it("opens at the last value when a re-bind moves it to a member failed with one, as a new watch does", async () => {
		const { host, view, swap } = await failedLeaves();
		const pending = pendingWatch(view.value);
		await delivered();
		expect(pending.result()).toBe("pending");
		expect(() => view.value.value).toThrow("member failed 1");
		const lease = followMembers(view, ["value"]);
		await swap();
		await pending.done;
		expect(pending.result()).toBe(2);
		expect(() => view.value.value).toThrow("member failed 2");
		const second = pendingWatch(view.value);
		await second.done;
		expect(second.result()).toBe(2);
		lease();
		await host.close(context);
	});

	it("lets go of the follow of each subscriber its reference's end drops", async () => {
		const { host, a } = await failedLeaves();
		const source = resolveWatchable(a.value) as Source;
		const cancelled = pendingWatch(a.value);
		await delivered();
		expect(source.followers).toBe(1);
		await cancelled.cancel();
		expect(source.followers).toBe(0);
		const ended = pendingWatch(a.value);
		await delivered();
		a.release();
		await ended.done;
		expect([source.watched, source.followers]).toEqual([false, 0]);
		await host.close(context);
	});

	it("keeps no source through a released reference a waiting watch was on (GC)", async () => {
		const { host, a } = await failedLeaves();
		const source = new WeakRef(resolveWatchable(a.value)!);
		const pending = pendingWatch(a.value);
		await delivered();
		a.release();
		await pending.done;
		await expectCollected(source);
		expect(a.state.value.kind).toBe("ended");
		await host.close(context);
	});
});

// Astra, ERNDL-1797 review round 2: waiting watches through chains of re-exposing references, and what a repeated
// failure costs the watches that do not wait.
describe("a watch waiting to open through a chain of re-exposures (ERNDL-1797)", () => {
	const Leaf = local("chain.leaf", {
		version: 1,
		params: { id: int() },
		members: { value: whileFollowed(int()), fail: method(), heal: method() },
	});
	const Mid = local("chain.mid", { version: 1, params: { id: int() }, members: { value: whileFollowed(int()) } });
	const Relay = local("chain.relay", { version: 1, params: {}, members: { value: whileFollowed(int()) } });
	const Outer = local("chain.outer", { version: 1, params: {}, members: { value: whileFollowed(int()) } });

	/**
	 * Outer re-exposes Relay's member, Relay Mid(1)'s, Mid(n) Leaf(n)'s (directly, or through a derive); leaf 1 failed
	 * after a value nothing follows any more (no last value). `swap` reloads only Relay, onto Mid(2); `deps` are the
	 * mids' references to their leaves.
	 */
	async function chain(mode: "forward" | "derive" = "forward") {
		const host = createHost({ onError: () => {} });
		const leaf = {
			name: "@test/leaf",
			facet: defineFacet((h) =>
				h.serve(Leaf, ({ id }, self) => {
					const bad = self.writable(false);
					return {
						value: self.derive([bad], ([fails]) => {
							if (fails) throw new Error(`member failed ${id}`);
							return id;
						}),
						fail: async () => {
							bad.set(true);
							return null;
						},
						heal: async () => {
							bad.set(false);
							return null;
						},
					};
				}),
			),
		};
		const deps = new Map<number, Reference<typeof Leaf>>();
		const mid = {
			name: "@test/mid",
			facet: defineFacet((h) =>
				h.serve(Mid, ({ id }, self) => {
					const dependency = self.get(Leaf, { id });
					deps.set(id, dependency);
					return { value: mode === "forward" ? dependency.value : self.derive([dependency.value], ([n]) => n) };
				}),
			),
		};
		const relay = (id: number) => ({
			name: "@test/relay",
			facet: defineFacet((h) => h.serve(Relay, (_params, self) => ({ value: self.get(Mid, { id }).value }))),
		});
		const outer = {
			name: "@test/outer",
			facet: defineFacet((h) => h.serve(Outer, (_params, self) => ({ value: self.get(Relay, {}).value }))),
		};
		await host.load([leaf, mid, relay(1), outer], context);
		const a = await host.get(Leaf, { id: 1 }, context);
		const b = await host.get(Leaf, { id: 2 }, context);
		await host.get(Mid, { id: 2 }, context);
		const view = await host.get(Outer, {}, context);
		const first = await a.value.watch(context);
		await a.fail(context);
		await first.stop();
		return { host, a, b, view, deps, swap: () => host.reload([leaf, mid, relay(2), outer], context) };
	}

	for (const when of ["before", "during", "rebind to already-ended", "rebind then end"] as const)
		it(`rejects with the leaf's end through three re-exposures, its reference released ${when}`, async () => {
			const { host, view, deps, swap, b } = await chain();
			const other = deps.get(2)!;
			if (when === "before") deps.get(1)!.release();
			if (when === "rebind to already-ended") other.release();
			const source = resolveWatchable(view.value) as Source;
			const pending = pendingWatch(view.value);
			await delivered();
			if (when !== "before") {
				expect(pending.result()).toBe("pending");
				expect(() => view.value.value).toThrow("member failed 1");
			}
			if (when === "during") deps.get(1)!.release();
			if (when === "rebind to already-ended" || when === "rebind then end") {
				if (when === "rebind then end") {
					const watch = await b.value.watch(context);
					await b.fail(context);
					await watch.stop();
				}
				await swap();
				expect(deps.get(2)).toBe(other);
				if (when === "rebind then end") {
					await delivered();
					expect(() => view.value.value).toThrow("member failed 2");
					other.release();
				}
			}
			await delivered();
			expect(source.ended).toBe(true);
			const late = pendingWatch(view.value);
			await delivered();
			expect([late.result(), pending.result()]).toMatchObject([{ code: "released" }, { code: "released" }]);
			expect([source.followers, source.watched]).toEqual([0, false]);
			await host.close(context);
		});

	it("still opens at a kept value through an ended chain", async () => {
		const { host, view, deps, a } = await chain();
		await a.heal(context);
		const watch = await view.value.watch(context);
		deps.get(1)!.release();
		expect(await watch.closed).toEqual({ kind: "ended" });
		const late = pendingWatch(view.value);
		await late.done;
		expect(late.result()).toBe(1);
		await host.close(context);
	});

	it("infers no end through a derive between them: the watches wait until cancelled, and follow nothing after", async () => {
		const { host, view, deps } = await chain("derive");
		const source = resolveWatchable(view.value) as Source;
		const first = pendingWatch(view.value);
		await delivered();
		deps.get(1)!.release();
		const second = pendingWatch(view.value);
		await delivered();
		expect(source.ended).toBe(false);
		expect([first.result(), second.result()]).toEqual(["pending", "pending"]);
		await first.cancel();
		await second.cancel();
		expect([source.followers, source.watched]).toEqual([0, false]);
		await host.close(context);
	});

	it("keeps 50 watches waiting across a re-bind to another member failed with no value; a value opens the rest", async () => {
		const { host, b, view, swap } = await chain();
		const watch = await b.value.watch(context);
		await b.fail(context);
		await watch.stop();
		const waiters = Array.from({ length: 50 }, () => pendingWatch(view.value));
		const source = resolveWatchable(view.value) as Source;
		await delivered();
		await swap();
		await delivered();
		expect(waiters.every((waiter) => waiter.result() === "pending")).toBe(true);
		expect(() => view.value.value).toThrow("member failed 2");
		for (const waiter of waiters.slice(0, 8)) await waiter.cancel();
		expect(source.followers).toBe(42);
		await b.heal(context);
		await Promise.all(waiters.map((waiter) => waiter.done));
		expect(waiters.slice(8).every((waiter) => waiter.result() === 2)).toBe(true);
		expect(source.followers).toBe(0);
		await host.close(context);
	});

	it("opens 30 waiting watches at a re-bind to a member failed with a last value: one failure call each, then the value", async () => {
		const { host, b, view, swap } = await chain();
		const kept = await b.value.watch(context);
		await b.fail(context);
		const received: WatchHandle<number>[] = [];
		for (let at = 0; at < 30; at++) void view.value.watch(context).then((watch) => void received.push(watch));
		await delivered();
		await swap();
		await delivered();
		expect(received.length).toBe(30);
		const calls = received.map((watch) => {
			expect(watch.value).toBe(2);
			return changesOf(watch);
		});
		await delivered();
		await b.heal(context);
		await delivered();
		expect(calls.map((each) => each.map(({ kind }) => kind))).toEqual(
			Array.from({ length: 30 }, () => ["failed", "value"]),
		);
		for (const watch of [...received, kept]) await watch.stop();
		expect((resolveWatchable(view.value) as Source).followers).toBe(0);
		await host.close(context);
	});
});

/** A framed source a test fails and sets in batches of its own, counting how often its start is asked. */
class Counted extends FramedSource {
	starts = 0;

	constructor(batch: Batch) {
		super(batch, { label: "counted", report() {} });
	}

	fail(): void {
		this.failWith(new Error("failed"));
	}

	put(): void {
		this.set(null);
	}

	override start(): WatchStart {
		this.starts++;
		return super.start();
	}
}

describe("rechecks of a watch waiting to open through references (ERNDL-1797)", () => {
	const owner = { none: () => new ChordError({ code: "not_ready", message: "test" }) };

	it("passes through two references: no wake for a repeated failure; 100 open at a last value gained, no second failure", async () => {
		const batch = new Batch(() => {}, undefined);
		const fed = new Counted(batch);
		const a = new ReferenceSource(batch, owner);
		a.bind(fed);
		const b = new ReferenceSource(batch, owner);
		b.bind(a);
		const calls: string[] = [];
		const subscriber: Subscriber = { advance: (call) => void calls.push(call.kind), end() {}, endAfterDelivery() {} };
		b.subscribe(subscriber);
		const waiters = Array.from({ length: 100 }, () => pendingWatch(b));
		batch.commit(() => fed.fail(), context);
		await delivered();
		const starts = fed.starts;
		for (let at = 0; at < 10; at++) {
			batch.commit(() => fed.fail(), context);
			await delivered();
		}
		expect(fed.starts).toBe(starts);
		batch.commit(() => {
			fed.put();
			fed.fail();
		}, context);
		await Promise.all(waiters.map((waiter) => waiter.done));
		expect(waiters.every((waiter) => waiter.result() === null)).toBe(true);
		expect(calls).toEqual(["failed"]);
		b.unsubscribe(subscriber);
		expect([fed.followers, a.followers, b.followers]).toEqual([0, 0, 0]);
	});

	it("walks none of 50 open watches for 20 repeated failures with a last value", async () => {
		const batch = new Batch(() => {}, undefined);
		const source = new Counted(batch);
		const ref = new ReferenceSource(batch, owner);
		ref.bind(source);
		batch.commit(() => source.put(), context);
		const opened = await Promise.all(Array.from({ length: 50 }, () => ref.watch(context)));
		let probes = 0;
		for (const watch of opened)
			Object.defineProperty(watch, "recheck", {
				get: () => {
					probes++;
					return undefined;
				},
			});
		batch.commit(() => source.fail(), context);
		for (let at = 0; at < 20; at++) batch.commit(() => source.fail(), context);
		for (const watch of opened) await watch.stop();
		expect(probes).toBe(0);
	});
});

describe("what a released reference keeps of a failure (hot swap)", () => {
	const Thing = local("gc.thing", { version: 1, params: {}, members: { n: int() } });

	for (const read of [true, false]) {
		it(`a lazy derive failed before the release${read ? ", read once" : ", never read"}: it keeps a copy, not the plugin's error`, async () => {
			const host = createHost({ onError: () => {} });
			const { ref, code } = await (async () => {
				const code = { generation: 0 };
				class OwnError extends Error {
					get generation(): number {
						return code.generation;
					}
				}
				let set: (() => void) | undefined;
				const facet = defineFacet((h) =>
					h.serve(Thing, (_, self) => {
						const input = self.writable(0);
						set = () => input.set(1);
						return {
							n: self.derive([input], ([n]) => {
								if (n === 1) throw new OwnError("bad");
								return code.generation;
							}),
						};
					}),
				);
				await host.load([{ name: "@gc/thing", facet }], context);
				const ref = await host.get(Thing, {}, context);
				expect(ref.n.value).toBe(0);
				set!();
				return { ref, code: new WeakRef(code) };
			})();
			if (read) expect(() => ref.n.value).toThrow("bad");
			ref.release();
			const healthy = defineFacet((h) => h.serve(Thing, () => ({ n: constant(2) })));
			await host.reload([{ name: "@gc/thing", facet: healthy }], context);
			const current = await host.get(Thing, {}, context);
			expect(current.n.value).toBe(2);
			current.release();
			await expectCollected(code);
			const kept = (() => {
				try {
					return ref.n.value;
				} catch (error) {
					return error;
				}
			})();
			expect([(kept as Error).constructor, (kept as Error).message]).toEqual([Error, "bad"]);
			await host.close(context);
		});
	}
});
