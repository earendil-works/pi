import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { describe, expect, it, vi } from "vitest";
import { abortOrigin } from "../../src/context/abort-origin.ts";
import { BACKGROUND_CONTEXT as context, withAbortSignal, withTelemetry } from "../../src/context/index.ts";
import { int, local, method, remote, str } from "../../src/contracts/index.ts";
import { CALL_CHAIN } from "../../src/host/call-chain.ts";
import { type CallContext, withLinkedAbortSignal, withOwnAbortSignal } from "../../src/host/ctx.ts";
import type { ChordHost } from "../../src/host/host.ts";
import { type Ctx, createHost, defineFacet, type FacetHost, type Host, type Reference } from "../../src/host/index.ts";
import { memoryLinkPair } from "../../src/link/index.ts";
import { defineRegistry, type RegistryValue } from "../../src/registries/index.ts";
import { constant } from "../../src/state/index.ts";
import {
	flushed,
	incarnationOf,
	linked,
	loaded,
	rawParent,
	rejection,
	Server,
	Session,
	type TestPrincipal,
	testCodec,
} from "../support.ts";

const Item = local("app.item", { version: 1, params: { id: int() }, members: { id: int() } });
const Desk = local("app.desk", {
	version: 1,
	params: {},
	members: { use: method(undefined, int()), leak: method(), late: method(), who: method(undefined, str()) },
});

/** A desk whose handlers use `ctx.get`; what they got and their contexts are recorded. */
async function desk() {
	const seen: { ctx?: Ctx; item?: Reference<typeof Item>; late?: Promise<unknown>; factories: number } = {
		factories: 0,
	};
	const { host } = await loaded((h) => {
		h.serve(Item, ({ id }) => {
			seen.factories++;
			return { id: constant(id) };
		});
		h.serve(Desk, () => ({
			use: async (ctx) => {
				const item = await ctx.get(Item, { id: 1 });
				return item.id.value;
			},
			leak: async (ctx) => {
				seen.ctx = ctx;
				seen.item = await ctx.get(Item, { id: 2 });
				return null;
			},
			late: async (ctx) => {
				seen.late = ctx.get(Item, { id: 3 }).catch((error: unknown) => error);
				return null;
			},
			who: async (ctx) => `${ctx.principal?.kind ?? "none"} ${ctx.incarnation}`,
		}));
	});
	return { host, seen, desk: await host.get(Desk, {}, context) };
}

describe("ctx", () => {
	it("ctx.get references are released when the handler settles", async () => {
		const { desk: ref, seen } = await desk();
		expect(await ref.use(context)).toBe(1);
		await ref.leak(context);
		// Released, it keeps its last state (never read by the handler: every member of its binding).
		expect(seen.item!.state.value).toMatchObject({ kind: "ended", error: { code: "released" } });
		expect(seen.item!.id.value).toBe(2);
		// The object ended with its last reference: a new get creates it anew.
		await ref.use(context);
		expect(seen.factories).toBe(3);
	});

	it("ctx.get after the handler settled throws released", async () => {
		const { desk: ref, seen } = await desk();
		await ref.leak(context);
		expect(await rejection(seen.ctx!.get(Item, { id: 1 }))).toEqual({
			code: "released",
			reason: "settled",
			message: "app.item: ctx.get after its call settled",
		});
	});

	it("ctx.get of a handler whose call was aborted checks the signal first: nothing is created", async () => {
		let factories = 0;
		let got: Promise<unknown> | undefined;
		const gate = Promise.withResolvers<void>();
		const { host } = await loaded((h) => {
			h.serve(Item, ({ id }) => {
				factories++;
				return { id: constant(id) };
			});
			h.serve(Desk, () => ({
				use: async (ctx) => {
					await gate.promise;
					got = ctx.get(Item, { id: 1 }).catch((error: unknown) => error);
					return 0;
				},
				leak: async () => null,
				late: async () => null,
				who: async () => "",
			}));
		});
		const ref = await host.get(Desk, {}, context);
		const caller = new AbortController();
		const call = ref.use(withAbortSignal(caller.signal, context)).catch(() => {});
		await flushed();
		caller.abort(new Error("caller gave up"));
		gate.resolve();
		await call;
		await flushed();
		expect(await got).toEqual(new Error("caller gave up"));
		expect(factories).toBe(0);
	});

	it("a ctx.get finishing after its handler settled is released at once (race 11)", async () => {
		const { desk: ref, seen } = await desk();
		await ref.late(context);
		expect(await seen.late).toMatchObject({
			code: "released",
			reason: "settled",
			message: "app.item: ctx.get after its call settled",
		});
		await flushed();
		// The late reference's object ended with it.
		expect(seen.factories).toBe(1);
	});

	it("a ctx.get still waiting when its handler settles gives up: its reference is released at once", async () => {
		const Far = remote("app.far", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int() },
		});
		const Starter = local("app.starter", { version: 1, params: {}, members: { start: method() } });
		let pending: Promise<unknown> | undefined;
		const { host } = await loaded((h) =>
			h.serve(Starter, () => ({
				start: async (ctx) => {
					pending = ctx.get(Far, {}).catch((error: unknown) => error);
					return null;
				},
			})),
		);
		// A host of any principal type takes a parent link.
		const parent = await rawParent(host as Host<TestPrincipal>);
		await (await host.get(Starter, {}, context)).start(context);
		const { hold } = await parent.next("hold");
		expect(await parent.next("release")).toMatchObject({ hold });
		expect(await pending).toMatchObject({
			code: "released",
			reason: "settled",
			message: "app.far: ctx.get after its call settled",
		});
	});

	it("a local handler's ctx.principal is the host's, its incarnation this host's", async () => {
		const { desk: ref, host } = await desk();
		expect(await ref.who(context)).toBe(`none ${(host as ChordHost).incarnation}`);
	});
});

describe("ctx.registry (a registry read where it is used)", () => {
	const Rules = defineRegistry<string, readonly string[]>("app.rules", { version: 1 });
	const Judge = local("app.judge", {
		version: 1,
		params: {},
		members: { read: method(undefined, str()), leak: method(), late: method() },
	});

	/** A host with a judge whose handlers read `Rules` with `ctx.registry`, and a provider of it with `rule`, if any. */
	async function judge(rule?: string) {
		const seen: { ctx?: Ctx; kept?: RegistryValue<readonly string[]>; late?: Promise<unknown> } = {};
		const provider = (given: string) => ({
			name: "rules",
			facet: defineFacet((h) => h.serve(Rules, { compose: () => [given] })),
		});
		const reader = {
			name: "judge",
			facet: defineFacet((h) =>
				h.serve(Judge, () => ({
					read: async (ctx) => {
						seen.kept = await ctx.trace("read", {}, (child) => child.registry(Rules));
						return seen.kept.value.join();
					},
					leak: async (ctx) => {
						seen.ctx = ctx;
						return null;
					},
					late: async (ctx) => {
						seen.late = ctx.registry(Rules).catch((error: unknown) => error);
						return null;
					},
				})),
			),
		};
		const host = createHost({ onError: () => {} });
		await host.load(rule === undefined ? [reader] : [reader, provider(rule)], context);
		const give = (given?: string) => host.reload(given === undefined ? [reader] : [reader, provider(given)], context);
		return { host, seen, give, judge: await host.get(Judge, {}, context) };
	}

	it("gives the composed value, whose `value` is the composition at each read", async () => {
		const { judge: ref, seen, give } = await judge("one");
		expect(await ref.read(context)).toBe("one");
		await give("two");
		expect(seen.kept!.value).toEqual(["two"]);
		expect(await ref.read(context)).toBe("two");
	});

	it("waits for a provider, its object live without one", async () => {
		const { judge: ref, give } = await judge();
		const read = ref.read(context);
		await flushed();
		await give("come");
		expect(await read).toBe("come");
	});

	it("refuses `released` once the handler settled, a waiting one too", async () => {
		const { judge: ref, seen } = await judge();
		await ref.leak(context);
		const refused = {
			code: "released",
			reason: "settled",
			message: "registry app.rules: ctx.registry after its call settled",
		};
		expect(await rejection(seen.ctx!.registry(Rules))).toEqual(refused);
		await ref.late(context);
		expect(await seen.late).toMatchObject(refused);
	});

	it("is the host's own value: the call's end leaves it", async () => {
		const { host, judge: ref, seen } = await judge("one");
		await ref.read(context);
		expect(seen.kept).toBe(await host.registry(Rules, context));
	});
});

describe('the call chain (decision "Reload restarts every affected object": old work)', () => {
	it("a method's ctx is its own chain node, above it the chain of the call that made it; a root's has none", async () => {
		const Inner = local("app.inner", { version: 1, params: {}, members: { run: method() } });
		const Outer = local("app.outer", { version: 1, params: {}, members: { run: method() } });
		const seen: { inner?: Ctx; outer?: Ctx; root?: Ctx } = {};
		const { host } = await loaded((h) => {
			h.serve(Inner, () => ({
				run: async (ctx) => {
					seen.inner = ctx;
					return null;
				},
			}));
			h.serve(Outer, () => ({
				run: async (ctx) => {
					seen.outer = ctx;
					await (await ctx.get(Inner, {})).run(ctx);
					return null;
				},
			}));
		});
		await host.root(async (root) => {
			seen.root = root;
			await (await root.get(Outer, {})).run(root);
		}, context);
		const inner = seen.inner!.value(CALL_CHAIN);
		expect(inner).toBe(seen.inner);
		expect(inner!.up()).toBe(seen.outer);
		expect(inner!.up()!.up()).toBeUndefined();
		expect(seen.root!.value(CALL_CHAIN)).toBeUndefined();
		await host.close(context);
	});
});

describe('a commit up the call chain (§6, "A call that committed answers")', () => {
	it("marks the call and every call above it on this host; a call marked already ends the walk", async () => {
		const Inner = local("app.inner", { version: 1, params: {}, members: { run: method() } });
		const Outer = local("app.outer", { version: 1, params: {}, members: { run: method() } });
		// A method's ctx is its call's `CallContext`, the chain node a commit marks.
		const seen: { inner?: CallContext; outer?: CallContext } = {};
		const { host } = await loaded((h) => {
			h.serve(Inner, () => ({
				run: async (ctx) => {
					seen.inner = ctx as CallContext;
					return null;
				},
			}));
			h.serve(Outer, () => ({
				run: async (ctx) => {
					seen.outer = ctx as CallContext;
					await (await ctx.get(Inner, {})).run(ctx);
					return null;
				},
			}));
		});
		await host.root(async (root) => (await root.get(Outer, {})).run(root), context);
		const [inner, outer] = [seen.inner!, seen.outer!];
		expect([inner.committed, outer.committed]).toEqual([false, false]);
		inner.commit();
		expect([inner.committed, outer.committed]).toEqual([true, true]);
		// Marked: a second commit asks nothing above it.
		const up = vi.spyOn(inner, "up");
		inner.commit();
		expect(up).not.toHaveBeenCalled();
		await host.close(context);
	});
});

describe("local handlers act as the host (§4, audit)", () => {
	it("a local object called from a remote handler's ctx.get runs with this host's principal and incarnation", async () => {
		const Store = local("app.local-store", { version: 1, params: {}, members: { who: method(undefined, str()) } });
		const Gate = remote("app.gate", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			methods: { who: method(undefined, str()), through: method(undefined, str()) },
		});
		const who = (ctx: Ctx<TestPrincipal>) => `${ctx.principal?.kind ?? "none"} ${ctx.incarnation}`;
		const { server, client } = await linked((h) => {
			h.serve(Store, () => ({ who: async (ctx) => who(ctx) }));
			h.serve(Gate, () => ({
				who: async (ctx) => who(ctx),
				through: async (ctx) => (await ctx.get(Store, {})).who(ctx),
			}));
		});
		const gate = await client.get(Gate, {}, context);
		// The remote handler acts as its caller; the local object it reaches acts as this host, both halves.
		expect(await gate.who(context)).toBe(`owner ${incarnationOf(client)}`);
		expect(await gate.through(context)).toBe(`server ${incarnationOf(server)}`);
	});
});

describe("linked abort signals", () => {
	it("abort with the caller's signal or the call's, the caller's reason first", () => {
		for (const first of ["caller", "call"] as const) {
			const [caller, call] = [new AbortController(), new AbortController()];
			const { context: linked } = withLinkedAbortSignal(call.signal, withAbortSignal(caller.signal, context));
			(first === "caller" ? caller : call).abort(first);
			expect(linked.abortSignal?.reason).toBe(first);
		}
		const [caller, call] = [new AbortController(), new AbortController()];
		call.abort("call");
		caller.abort("caller");
		const { context: linked } = withLinkedAbortSignal(call.signal, withAbortSignal(caller.signal, context));
		expect(linked.abortSignal?.reason).toBe("caller");
	});

	it("detach from both sources on release: a later abort reaches nothing", () => {
		const [caller, call] = [new AbortController(), new AbortController()];
		const linked = withLinkedAbortSignal(call.signal, withAbortSignal(caller.signal, context));
		linked.release();
		caller.abort("late");
		call.abort("late");
		expect(linked.context.abortSignal?.aborted).toBe(false);
	});

	it("is the call's own signal without a caller's", () => {
		const call = new AbortController();
		const linked = withLinkedAbortSignal(call.signal, context);
		expect(linked.context.abortSignal).toBe(call.signal);
		linked.release();
	});
});

describe("an own abort signal (a call on an admitted attempt)", () => {
	it("aborts with its own abort or the caller's signal, naming the one that aborted it", () => {
		const caller = new AbortController();
		const call = withOwnAbortSignal(withAbortSignal(caller.signal, context));
		caller.abort("caller");
		expect(call.context.abortSignal?.reason).toBe("caller");
		expect(abortOrigin(call.context.abortSignal!)).toBe(caller.signal);
		const own = withOwnAbortSignal(withAbortSignal(new AbortController().signal, context));
		own.abort.abort("own");
		expect(own.context.abortSignal?.reason).toBe("own");
	});

	it("is aborted at once under an aborted caller, and detaches from it on release", () => {
		const done = new AbortController();
		done.abort("gone");
		expect(withOwnAbortSignal(withAbortSignal(done.signal, context)).context.abortSignal?.reason).toBe("gone");
		const caller = new AbortController();
		const call = withOwnAbortSignal(withAbortSignal(caller.signal, context));
		call.release();
		caller.abort("late");
		expect(call.context.abortSignal?.aborted).toBe(false);
	});

	it("is its own abort's signal without a caller's", () => {
		const call = withOwnAbortSignal(context);
		expect(call.context.abortSignal).toBe(call.abort.signal);
		call.release();
	});
});

describe("ctx.trace (C11, slice 9)", () => {
	const Traced = local("app.traced", {
		version: 1,
		params: {},
		members: { work: method(undefined, int()), failing: method() },
	});

	/** A host recording to `telemetry`, serving `Traced`, whose `work` runs two child spans and gets an item in one. */
	async function traced(telemetry: InMemoryTelemetryContext | undefined) {
		const seen: { inner?: Ctx; outer?: Ctx; item?: Reference<typeof Item> } = {};
		const { host } = await loaded(
			(h) => {
				h.serve(Item, ({ id }) => ({ id: constant(id) }));
				h.serve(Traced, () => ({
					work: async (ctx) => {
						seen.outer = ctx;
						return ctx.trace("app.step", { n: 1 }, async (inner) => {
							seen.inner = inner;
							seen.item = await inner.get(Item, { id: 3 });
							return inner.trace("app.deeper", {}, async () => seen.item!.id.value);
						});
					},
					failing: async (ctx) => {
						await ctx.trace("app.fails", {}, async () => {
							throw new Error("broke");
						});
						return null;
					},
				}));
			},
			{ telemetry },
		);
		return { host, seen };
	}

	it("runs fn in a child span of the handler's, with a child ctx: the same principal, signal and references", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { host, seen } = await traced(telemetry);
		const ref = await host.get(Traced, {}, context);
		await telemetry.startSpan({ name: "caller" }, async (span) => {
			expect(await ref.work(withTelemetry(span, context))).toBe(3);
		});
		const spans = telemetry.getSpans();
		const byName = (name: string) => spans.find((span) => span.name === name)!;
		expect(byName("app.step").parentId).toBe(byName("chord.method").id);
		expect(byName("app.step").attributes).toEqual({ "chord.host": "client", n: 1 });
		expect(byName("app.deeper").parentId).toBe(byName("app.step").id);
		expect(seen.inner).not.toBe(seen.outer);
		expect(seen.inner!.principal).toBe(seen.outer!.principal);
		expect(seen.inner!.incarnation).toBe(seen.outer!.incarnation);
		// The child's references are the handler's: released when the handler settled.
		expect(seen.item!.state.value.kind).toBe("ended");
		await expect(seen.inner!.get(Item, { id: 3 })).rejects.toMatchObject({ code: "released" });
	});

	it("marks its span failed (`trace_failed`) and rethrows", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { host } = await traced(telemetry);
		const ref = await host.get(Traced, {}, context);
		await telemetry.startSpan({ name: "caller" }, async (span) => {
			await expect(ref.failing(withTelemetry(span, context))).rejects.toThrow("broke");
		});
		const failed = telemetry.getSpans().find(({ name }) => name === "app.fails")!;
		expect(failed.status).toEqual({ status: "error", error: { name: "trace_failed", message: "broke" } });
	});

	it("rejects, never throws, when fn throws synchronously, recorded or not (review L5)", async () => {
		for (const telemetry of [new InMemoryTelemetryContext(), undefined]) {
			const { host } = await loaded(
				(h) =>
					h.serve(Traced, () => ({
						work: async (ctx) => {
							const traced = ctx.trace("app.sync", {}, (() => {
								throw new Error("sync");
							}) as () => Promise<number>);
							return traced.catch(() => 7);
						},
						failing: async () => null,
					})),
				{ telemetry },
			);
			const ref = await host.get(Traced, {}, context);
			const work = (caller: typeof context) => ref.work(caller);
			const result =
				telemetry === undefined
					? await work(context)
					: await telemetry.startSpan({ name: "caller" }, (span) => work(withTelemetry(span, context)));
			expect(result).toBe(7);
			if (telemetry !== undefined) expect(telemetry.getSpans().map(({ name }) => name)).toContain("app.sync");
		}
	});

	it("gives fn the handler's own ctx when nothing records", async () => {
		const { host, seen } = await traced(undefined);
		const ref = await host.get(Traced, {}, context);
		expect(await ref.work(context)).toBe(3);
		expect(seen.inner).toBe(seen.outer);
	});
});

describe("ctx.admittedOrigin (the origin an entry point admitted a link from, §4, §8)", () => {
	const Who = remote("app.origin-who", {
		version: 1,
		params: { id: str() },
		// "W…": the worker's, else the server's.
		hostAddress: ({ id }) => (id.startsWith("W") ? Session({ id }) : Server()),
		methods: {
			origin: method(undefined, str()),
			traced: method(undefined, str()),
			through: method(undefined, str()),
			local: method(undefined, str()),
			live: method(undefined, str()),
		},
	});
	const Local = local("app.origin-local", { version: 1, params: {}, members: { origin: method(undefined, str()) } });
	const shown = (ctx: Ctx<TestPrincipal>) => ctx.admittedOrigin ?? "none";

	/** Serves `Who` (counting its objects; its onLive ctx's origin kept) and `Local` on `h`. */
	function serveWho(h: FacetHost<TestPrincipal>, seen: { objects: number; live: string[] }) {
		h.serve(Local, () => ({ origin: async (ctx) => shown(ctx) }));
		h.serve(Who, ({ id }, _principal, self) => {
			seen.objects++;
			self.onLive(async (ctx) => {
				seen.live.push(shown(ctx));
			});
			return {
				origin: async (ctx) => shown(ctx),
				traced: async (ctx) => ctx.trace("app.inner", {}, async (inner) => shown(inner)),
				through: async (ctx) => (await ctx.get(Who, { id: `${id}'` })).origin(ctx),
				local: async (ctx) => (await ctx.get(Local, {})).origin(ctx),
				live: async () => seen.live.join(","),
			};
		});
	}

	/** A server serving `Who`, and a tab over a link it accepted with `admittedOrigin` (none: undefined). */
	async function tabOf(server: Host<TestPrincipal>, admittedOrigin: string | undefined) {
		const tab = createHost<TestPrincipal>({ onError: () => {} });
		await tab.load([], context);
		const [a, b] = memoryLinkPair();
		const origin = admittedOrigin === undefined ? {} : { admittedOrigin };
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec(), ...origin }, context);
		tab.connect(b, { principal: { kind: "server" }, codec: testCodec() }, context);
		return tab;
	}

	async function serverWith(seen: { objects: number; live: string[] }) {
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await server.load([{ name: "@test/app", facet: defineFacet<TestPrincipal>((h) => serveWho(h, seen)) }], context);
		return server;
	}

	it("a call over an accepted link sees the origin it was admitted with, in ctx.trace's child too; none without", async () => {
		const server = await serverWith({ objects: 0, live: [] });
		const admitted = await (await tabOf(server, "https://pi.example")).get(Who, { id: "S" }, context);
		expect(await admitted.origin(context)).toBe("https://pi.example");
		expect(await admitted.traced(context)).toBe("https://pi.example");
		const plain = await (await tabOf(server, undefined)).get(Who, { id: "S" }, context);
		expect(await plain.origin(context)).toBe("none");
		// This host's own call has none.
		expect(await (await server.get(Who, { id: "S" }, context)).origin(context)).toBe("none");
	});

	it("is the link's, not the principal's: one principal's two links share the object, each call sees its own", async () => {
		const seen = { objects: 0, live: [] };
		const server = await serverWith(seen);
		const local = await (await tabOf(server, "http://127.0.0.1:8788")).get(Who, { id: "S" }, context);
		const remote = await (await tabOf(server, "https://pi.example")).get(Who, { id: "S" }, context);
		expect(await local.origin(context)).toBe("http://127.0.0.1:8788");
		expect(await remote.origin(context)).toBe("https://pi.example");
		expect(seen.objects).toBe(1);
	});

	it("goes no further than the call: not to its ctx.get, a local object, or the object's own work", async () => {
		const seen = { objects: 0, live: [] };
		const server = await serverWith(seen);
		const who = await (await tabOf(server, "https://pi.example")).get(Who, { id: "S" }, context);
		// Activated by the admitted link's hold, its onLive ctx has none.
		expect(await who.live(context)).toBe("none");
		expect(await who.through(context)).toBe("none");
		expect(await who.local(context)).toBe("none");
	});

	it("is never sent: a hold relayed to another host has none there", async () => {
		const worker = createHost<TestPrincipal>({
			address: Session({ id: "W" }),
			principal: { kind: "worker", session: "W" },
			onError: () => {},
		});
		await worker.load(
			[{ name: "@test/app", facet: defineFacet<TestPrincipal>((h) => serveWho(h, { objects: 0, live: [] })) }],
			context,
		);
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		server.route(
			Session,
			{
				authorize: () => true,
				resolve: async () => {
					const [a, b] = memoryLinkPair();
					worker.connect(b, { principal: { kind: "server" }, codec: testCodec() }, context);
					return { link: a, principal: { kind: "worker", session: "W" }, codec: testCodec() };
				},
			},
			context,
		);
		await server.load([], context);
		const who = await (await tabOf(server, "https://pi.example")).get(Who, { id: "W" }, context);
		expect(await who.origin(context)).toBe("none");
	});
});
