import { createHook } from "node:async_hooks";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context, withCancel, withTelemetry } from "../../src/context/index.ts";
import {
	arr,
	int,
	local,
	method,
	type NamedQuery,
	type OrderedRows,
	obj,
	opt,
	queries,
	remote,
	str,
	type TickName,
	whileFollowed,
} from "../../src/contracts/index.ts";
import { broken, ChordError, type FailureCause, isChordError, type Principal } from "../../src/data/index.ts";
import { defineDocument, type SingletonHandle } from "../../src/documents/index.ts";
import {
	allow,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	type HostError,
	type ListHandle,
	type Reference,
	type Self,
	type StoreSelf,
	type WholeList,
} from "../../src/host/index.ts";
import { OwnQuery } from "../../src/host/named-query.ts";
import { ChordObject } from "../../src/host/object.ts";
import { Reader } from "../../src/host/query-reader.ts";
import { defineRegistry } from "../../src/registries/index.ts";
import { constant } from "../../src/state/index.ts";
import type { Source } from "../../src/state/internal.ts";
import { query } from "../../src/store/query.ts";
import { Read } from "../../src/store/read.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import { evolveTable } from "../../src/store/table-evolve.ts";
import { TableHandle } from "../../src/store/table-handle.ts";
import { prepareTables } from "../../src/store/table-migration.ts";
import { LoadedFacets, type SetEntry } from "../../src/surfaces/index.ts";
import {
	expectCollected,
	failLive,
	failures,
	fakeTimers,
	flushed,
	instancesOf,
	loaded,
	memoryStore,
	metered,
	rejection,
	Server,
	type TestPrincipal,
	tableOwner,
	tickLabel,
	transported,
	waitLive,
} from "../support.ts";
import {
	Board as FollowedBoard,
	Store as FollowedStore,
	followedWorld,
	serveFollowed,
	upstreamFailure,
} from "./fixtures/followed.ts";

const objects = instancesOf(ChordObject, "attempt");

const List = defineDocument("list", { schema: obj({ items: arr(str()) }), version: 1, initial: () => ({ items: [] }) });
const Page = local("app.page", { version: 1, params: { id: int() }, members: { label: str(), slow: method() } });

describe("failure kinds", () => {
	const Broken = local("app.broken", { version: 1, params: { id: int() }, members: { label: str() } });
	const Bad = defineDocument("bad", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: "x" }) as never });

	it.each<[string, (self: Self) => unknown, string]>([
		[
			"a throwing factory",
			() => {
				throw new Error("factory threw");
			},
			"app.broken(1): factory threw",
		],
		["a missing member", () => ({}), "app.broken(1): label: a state member is a JSON watchable"],
		["an unknown member", () => ({ label: constant(""), extra: 1 }), "app.broken(1): extra: not a member"],
		[
			"a native watchable as state (Q14)",
			() => ({ label: { value: "x", watch: async () => ({}) } }),
			"app.broken(1): label: a state member is a JSON watchable",
		],
		[
			"a throwing first derive",
			(self) => ({
				label: self.derive([], () => {
					throw new Error("derive threw");
				}),
			}),
			"app.broken(1): derive threw",
		],
		[
			"an initial() that fails its schema",
			(self) => ({ label: self.derive([self.document(Bad)], () => "") }),
			"app.broken(1): bad: initial() does not match the schema",
		],
		[
			"an open that throws broken(error)",
			(self) => {
				self.open(
					async () => {
						throw broken(new Error("no remote configured"));
					},
					() => {},
				);
				return { label: constant("") };
			},
			"app.broken(1): no remote configured",
		],
	])(
		"%s fails broken: reported, the get rejects at once with a ChordError, nothing is left",
		async (_, factory, message) => {
			const served = vi.fn((_: { id: number }, self: Self) => factory(self) as never);
			const { host, errors } = await loaded((h) => h.serve(Broken, served));
			const error = await host.get(Broken, { id: 1 }, context).catch((error: unknown) => error);
			expect(isChordError(error) && error.message).toBe(message);
			await expect(host.get(Broken, { id: 1 }, context)).rejects.toThrow(message);
			expect(served).toHaveBeenCalledTimes(2);
			expect(failures(errors)).toEqual(["app.broken(1): broken", "app.broken(1): broken"]);
			// One report per failure: a derive throwing while its attempt activates reports no derive_failed.
			expect(errors.map(({ kind }) => kind)).toEqual(["activation_failed", "activation_failed"]);
		},
	);

	it("an open that throws fails transient: reported, the get waits through retries", async () => {
		const { host, errors } = await loaded((h) =>
			h.serve(Broken, (_, self) => {
				self.open(
					async () => {
						throw new Error("offline");
					},
					() => {},
				);
				return { label: constant("") };
			}),
		);
		expect(await rejection(host.get(Broken, { id: 1 }, context, { readyTimeout: 10 }))).toEqual({
			code: "unavailable",
			message: "app.broken(1): offline",
		});
		expect(errors).toMatchObject([
			{
				kind: "activation_failed",
				object: "app.broken(1)",
				failure: { kind: "transient", error: { code: "unavailable" } },
			},
		]);
		await host.close(context);
	});

	describe("an attempt not live within readyTimeout", () => {
		fakeTimers();

		it("is abandoned and fails transient: the opener's context aborted, what opened closed", async () => {
			let opener: Context | undefined;
			const closes: string[] = [];
			const { host, errors } = await loaded(
				(h) =>
					h.serve(Broken, (_, self) => {
						self.open(
							async () => "a",
							(value, reason) => void closes.push(`${value} ${reason.kind}`),
						);
						self.open(
							async (ctx) => {
								opener = ctx;
								return new Promise<string>(() => {});
							},
							() => {},
						);
						return { label: constant("") };
					}),
				{ readyTimeout: 100 },
			);
			const got = rejection(host.get(Broken, { id: 1 }, context, { readyTimeout: 150 }));
			await vi.advanceTimersByTimeAsync(100);
			expect([opener?.abortSignal?.aborted, closes]).toEqual([true, ["a end"]]);
			const notLive = { code: "unavailable", message: "app.broken(1): did not become live within 100 ms" };
			expect(errors).toMatchObject([{ kind: "activation_failed", failure: { kind: "transient", error: notLive } }]);
			await vi.advanceTimersByTimeAsync(50);
			expect(await got).toEqual(notLive);
		});
	});

	describe("an attempt waiting for its previous instance's teardown", () => {
		fakeTimers();

		it("is bounded by readyTimeout too: abandoned transient without running its factory, retried after it", async () => {
			const closing = Promise.withResolvers<void>();
			let factories = 0;
			const { host, errors } = await loaded(
				(h) =>
					h.serve(Page, (_, self) => {
						factories++;
						self.open(
							async () => "native",
							() => closing.promise,
						);
						return { label: constant("p"), slow: async () => null };
					}),
				{ readyTimeout: 100, closeTimeout: 10_000 },
			);
			(await host.get(Page, { id: 1 }, context)).release();
			const next = host.hold(Page, { id: 1 }, context);
			await vi.advanceTimersByTimeAsync(100);
			expect(factories).toBe(1);
			expect(errors).toMatchObject([
				{
					kind: "activation_failed",
					failure: { kind: "transient", error: { message: "app.page(1): did not become live within 100 ms" } },
				},
			]);
			closing.resolve();
			await vi.advanceTimersByTimeAsync(1_000);
			expect([factories, next.state.value]).toEqual([2, { kind: "live" }]);
		});
	});

	it("a keyed document's initial() failing its schema fails that transaction, not the object", async () => {
		const Keys = defineDocument("keys", {
			schema: obj({ n: int() }),
			version: 1,
			initial: () => ({ n: "x" }) as never,
			keyed: true,
		});
		const { host, errors } = await loaded((h) =>
			h.serve(Page, (_, self) => {
				const keys = self.document(Keys);
				return {
					label: constant("live"),
					slow: async (ctx) => {
						await keys.change("a", () => {}, ctx);
						return null;
					},
				};
			}),
		);
		const page = await host.get(Page, { id: 1 }, context);
		await expect(page.slow(context)).rejects.toThrow("keys: initial() does not match the schema");
		expect([page.label.value, errors]).toEqual(["live", []]);
	});

	it("releases the references it acquired", async () => {
		const pages = vi.fn((_: { id: number }) => ({ label: constant("p"), slow: async () => null }));
		const { host } = await loaded((h) => {
			h.serve(Broken, (_, self) => {
				const page = self.get(Page, { id: 7 });
				const label = self.derive([page.label], (): string => {
					throw new Error("late");
				});
				return { label };
			});
			h.serve(Page, pages);
		});
		await expect(host.get(Broken, { id: 1 }, context)).rejects.toThrow("late");
		expect(pages).toHaveBeenCalledTimes(1);
		await host.get(Page, { id: 7 }, context);
		expect(pages).toHaveBeenCalledTimes(2);
	});
});

describe("ending", () => {
	it("rejects their callers at once; the handler runs on with its context aborted and cannot commit", async () => {
		const started = Promise.withResolvers<void>();
		const proceed = Promise.withResolvers<void>();
		const finished = Promise.withResolvers<{ aborted?: boolean; error?: unknown }>();
		const { host } = await loaded((h) =>
			h.serve(Page, (_, self) => {
				const list = self.document(List);
				return {
					label: constant(""),
					slow: async (ctx) => {
						started.resolve();
						await proceed.promise;
						const tx = self.tx(async (tx) => (await tx.draft(list)).items.push("x"), context);
						finished.resolve({ aborted: ctx.abortSignal?.aborted, error: await rejection(tx) });
						return null;
					},
				};
			}),
		);
		const page = await host.get(Page, { id: 1 }, context);
		const call = page.slow(context);
		await started.promise;
		page.release();
		const released = { code: "released", reason: "ended", message: "app.page(1): ended" };
		expect(await rejection(call)).toEqual(released);
		proceed.resolve();
		expect(await finished.promise).toEqual({ aborted: true, error: released });
	});

	it("rejects a call whose caller's context is already aborted, before the handler runs", async () => {
		const slow = vi.fn(async () => null);
		const { host } = await loaded((h) => h.serve(Page, () => ({ label: constant(""), slow })));
		const page = await host.get(Page, { id: 1 }, context);
		const { context: cancelled, cancel } = withCancel(context);
		cancel(new Error("gone"));
		await expect(page.slow(cancelled)).rejects.toThrow("gone");
		expect(slow).not.toHaveBeenCalled();
	});

	it("waits for the running handlers' own promises (the drain) before the natives close", async () => {
		const events: string[] = [];
		const started = Promise.withResolvers<void>();
		const proceed = Promise.withResolvers<void>();
		const { host } = await loaded((h) =>
			h.serve(Page, (_, self) => {
				self.open(
					async () => "native",
					(value, reason) => void events.push(`close ${value} ${reason.kind}`),
				);
				return {
					label: constant(""),
					slow: async () => {
						started.resolve();
						await proceed.promise;
						events.push("handler settled");
						return null;
					},
				};
			}),
		);
		const page = await host.get(Page, { id: 1 }, context);
		const call = page.slow(context);
		await started.promise;
		page.release();
		await expect(call).rejects.toThrow("app.page(1): ended");
		await flushed();
		expect(events).toEqual([]);
		proceed.resolve();
		await flushed();
		expect(events).toEqual(["handler settled", "close native end"]);
	});

	it("drains a handler that releases its object's last reference before it returns its promise", async () => {
		const events: string[] = [];
		const proceed = Promise.withResolvers<void>();
		let page: Reference<typeof Page> | undefined;
		const { host } = await loaded((h) =>
			h.serve(Page, (_, self) => {
				self.open(
					async () => null,
					() => void events.push("closed"),
				);
				return {
					label: constant(""),
					// Not async: the release runs before the handler has a promise to return.
					slow: () => {
						page!.release();
						return proceed.promise.then(() => {
							events.push("handler settled");
							return null;
						});
					},
				};
			}),
		);
		page = await host.get(Page, { id: 1 }, context);
		const call = page.slow(context);
		await expect(call).rejects.toThrow("app.page(1): ended");
		await flushed();
		expect(events).toEqual([]);
		proceed.resolve();
		await flushed();
		expect(events).toEqual(["handler settled", "closed"]);
	});

	it("refuses transactions at once; documents stay readable until the closes are done", async () => {
		let list: SingletonHandle<{ items: string[] }> | undefined;
		const seen = Promise.withResolvers<unknown[]>();
		const { host } = await loaded((h) =>
			h.serve(Page, (_, self) => {
				const handle = self.document(List);
				list = handle;
				self.open(
					async () => null,
					async () => seen.resolve([handle.value, await rejection(handle.change(() => {}, context))]),
				);
				return { label: constant(""), slow: async () => null };
			}),
		);
		(await host.get(Page, { id: 1 }, context)).release();
		expect(await seen.promise).toEqual([
			{ items: [] },
			{ code: "released", reason: "ended", message: "app.page(1): ended" },
		]);
		await flushed();
		expect(() => list!.value).toThrow("app.page(1): ended");
	});

	describe("the drain", () => {
		fakeTimers();

		it("is bounded by closeTimeout: a handler still running then sees its natives close, which is reported", async () => {
			const closed = vi.fn();
			const { host, errors } = await loaded(
				(h) =>
					h.serve(Page, (_, self) => {
						self.open(async () => null, closed);
						return { label: constant(""), slow: () => new Promise<null>(() => {}) };
					}),
				{ closeTimeout: 1000 },
			);
			const page = await host.get(Page, { id: 1 }, context);
			void page.slow(context).catch(() => {});
			page.release();
			await vi.advanceTimersByTimeAsync(999);
			expect(closed).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(1);
			expect(closed).toHaveBeenCalledTimes(1);
			expect(errors).toEqual([{ kind: "drain_timeout", object: "app.page(1)" }]);
		});

		it("a handler stuck past it no longer counts as a call nor holds its ctx.get references", async () => {
			const Item = local("app.item", { version: 1, params: { id: int() }, members: { label: str() } });
			const got = Promise.withResolvers<void>();
			const { host } = await loaded(
				(h) => {
					h.serve(Item, () => ({ label: constant("item") }));
					h.serve(Page, () => ({
						label: constant(""),
						slow: async (ctx) => {
							await ctx.get(Item, { id: 7 });
							got.resolve();
							return new Promise<null>(() => {});
						},
					}));
				},
				{ closeTimeout: 1000 },
			);
			const items = host.references(Item);
			const page = await host.get(Page, { id: 1 }, context);
			void page.slow(context).catch(() => {});
			await got.promise;
			expect(host.activity.value.calls).toBe(1);
			expect(items.value).toHaveLength(1);
			page.release();
			await vi.advanceTimersByTimeAsync(1000);
			expect(host.activity.value.calls).toBe(0);
			expect(items.value).toEqual([]);
		});
	});
});

describe("declarations", () => {
	it("are valid only while the factory runs", async () => {
		let later: Self | undefined;
		const { host } = await loaded((h) =>
			h.serve(Page, (_, self) => {
				later = self;
				return { label: constant(""), slow: async () => null };
			}),
		);
		await host.get(Page, { id: 1 }, context);
		expect(() => later!.document(List)).toThrow("app.page(1): self.document is valid only in the factory");
		expect(() => later!.derive([], () => 1)).toThrow("self.derive is valid only in the factory");
		expect(() => later!.get(Page, { id: 2 })).toThrow("self.get is valid only in the factory");
		expect(() =>
			later!.open(
				async () => null,
				() => {},
			),
		).toThrow("self.open is valid only in the factory");
		const Names = defineRegistry<string, number>("app.names", { version: 1 });
		expect(() => later!.registry(Names)).toThrow("self.registry is valid only in the factory");
		expect(() => later!.writable(1)).toThrow("self.writable is valid only in the factory");
		expect(() => later!.retryOn()).toThrow("self.retryOn is valid only in the factory");
	});

	it("contribute only in host-lifetime objects (R21): `Self` has no `contribute`, a declaration error at runtime", async () => {
		expectTypeOf<Self>().not.toHaveProperty("contribute");
		expectTypeOf<StoreSelf>().toHaveProperty("contribute");
		const Names = defineRegistry<string, number>("app.names", { version: 1 });
		const Store = local("app.store", { version: 1, params: {}, members: {} });
		const { host } = await loaded((h) => {
			h.serve(Names, { compose: (table) => table.length });
			h.serve(Page, (_, self) => {
				(self as unknown as StoreSelf).contribute(Names, "page");
				return { label: constant(""), slow: async () => null };
			});
			h.serve(Store, (_, self) => {
				self.contribute(Names, "a");
				self.contribute(Names, "b");
				return {};
			});
		});
		await expect(host.get(Page, { id: 1 }, context)).rejects.toThrow(
			"app.page(1): self.contribute is valid only in a local type with empty params",
		);
		await expect(host.get(Store, {}, context)).rejects.toThrow(
			"app.store: registry app.names is contributed to twice",
		);
		await host.close(context);
	});

	it("type a whole list's handle without more, a paged one's with it (ERNDL-1411)", () => {
		type Row = { readonly id: string };
		const whole = (self: Self, rows: OrderedRows<Row>, named: NamedQuery<Row, { group: string }>) =>
			[self.list("rows", rows), self.list("named", [[named, { group: "a" }]])] as const;
		const paged = (self: Self, rows: OrderedRows<Row>) => self.list("rows", rows, { first: 3 });
		expectTypeOf<ReturnType<typeof whole>>().toEqualTypeOf<readonly [WholeList<Row>, WholeList<Row>]>();
		expectTypeOf<ReturnType<typeof paged>>().toEqualTypeOf<ListHandle<Row>>();
		expectTypeOf<WholeList<Row>>().not.toHaveProperty("more");
	});

	// Round 1 (Astra): TypeScript reflects the last overload; the whole forms listed last made `Parameters` and
	// `ReturnType` of `Self["list"]` give the whole form and broke helpers typed by them.
	it("keep the paged forms last: helpers typed by Self['list'] see the options and more", () => {
		expectTypeOf<Parameters<Self["list"]>[2]>().toEqualTypeOf<{ readonly first: number }>();
		expectTypeOf<ReturnType<Self["list"]>>().toEqualTypeOf<ListHandle<unknown>>();
	});

	it("refuse a document definition declared twice", async () => {
		const Twice = local("app.twice", { version: 1, params: { n: int() }, members: {} });
		const { host } = await loaded((h) =>
			h.serve(Twice, (_, self) => {
				[self.document(List), self.document(List)];
				return {};
			}),
		);
		await expect(host.get(Twice, { n: 2 }, context)).rejects.toThrow(
			'app.twice(2): document "list" is declared twice',
		);
	});
});

describe("calls", () => {
	it("check arguments with L1 and pass arguments and results by reference", async () => {
		const seen: unknown[] = [];
		const result = { items: [] };
		const Echo = local("app.echo", {
			version: 1,
			params: {},
			members: { echo: method(obj({ text: str() }), obj({ items: arr(str()) })), none: method() },
		});
		const { host } = await loaded((h) =>
			h.serve(Echo, () => ({
				echo: async (args) => {
					seen.push(args);
					return result;
				},
				// A method without arguments gets only the context.
				none: async (...args) => {
					seen.push(args.length);
					return null;
				},
			})),
		);
		const echo = await host.get(Echo, {}, context);
		const args = { text: "t" };
		expect(await echo.echo(args, context)).toBe(result);
		expect(await echo.none(context)).toBeNull();
		expect(seen).toEqual([args, 1]);
		expect(seen[0]).toBe(args);
		// @ts-expect-error: an unknown field
		expect(await rejection(echo.echo({ text: "t", extra: 1 }, context))).toMatchObject({
			code: "invalid",
			reason: "args",
		});
	});

	it("take a plain value or a synchronous throw from a handler that is no async function", async () => {
		const Plain = local("app.plain", {
			version: 1,
			params: {},
			members: { value: method(undefined, int()), fail: method() },
		});
		const { host } = await loaded((h) =>
			// Plugin code is bundled without type checks.
			h.serve(Plain, () => ({
				value: (() => 7) as never,
				fail: (() => {
					throw new Error("sync throw");
				}) as never,
			})),
		);
		const plain = await host.get(Plain, {}, context);
		expect(await plain.value(context)).toBe(7);
		await expect(plain.fail(context)).rejects.toThrow("sync throw");
	});

	it("cost one validation per call and one compilation per method", async () => {
		const telemetry = await metered();
		// A fresh declaration: compiled checks are cached per contract.
		const Fresh = local("app.store", { version: 1, params: {}, members: { add: method(obj({ text: str() })) } });
		const { host } = await loaded((h) => h.serve(Fresh, () => ({ add: async () => null })));
		const store = await host.get(Fresh, {}, context);
		await store.add({ text: "a" }, telemetry.context);
		await store.add({ text: "b" }, telemetry.context);
		expect(telemetry.counts()).toEqual({ "chord.data.compilations": 1, "chord.data.validations": 2 });
	});
});

describe("the call path's cost", () => {
	it("makes at most 19 promises per local call (a guard: the drain and the cleanups share one reaction)", async () => {
		const Touch = local("app.touch", { version: 1, params: {}, members: { touch: method() } });
		const { host } = await loaded((h) => h.serve(Touch, () => ({ touch: async () => null })));
		const ref = await host.get(Touch, {}, context);
		await ref.touch(context);
		let promises = 0;
		// Every `then` makes a promise: one more reaction per call shows here (HEAD before the cleanups made 20).
		const hook = createHook({
			init: (_id, type) => {
				if (type === "PROMISE") promises++;
			},
		});
		hook.enable();
		try {
			for (let call = 0; call < 100; call++) await ref.touch(context);
		} finally {
			hook.disable();
		}
		expect(promises / 100).toBeLessThanOrEqual(19);
		await host.close(context);
	});
});

describe("given members (slice 15 §1.3, D149)", () => {
	const Two = remote("app.two", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { n: int(), secret: int() },
		events: { pinged: int() },
		methods: { bump: method(), read: method() },
		ticks: {
			seeSecret: { gives: ["secret"] },
			hear: { gives: ["pinged"] },
			bumper: { gives: ["bump"] },
			export: { label: tickLabel("export") },
		},
	});
	const owner = { kind: "owner" } as const;

	/** A host acting as `owner` whose factory for `Two` returns `implementation`; its admission grants `granted`. */
	async function two(implementation: () => unknown, granted: TickName<typeof Two>[]) {
		const errors: HostError[] = [];
		const host = createHost<typeof owner>({
			address: Server(),
			principal: owner,
			onError: (error) => errors.push(error),
		});
		const facet = defineFacet<typeof owner>((h) =>
			h.serve(Two, () => implementation() as never, { admit: () => constant(allow({ granted })) }),
		);
		await host.load([{ name: "@test/app", facet }], context);
		return { host, errors };
	}

	/** An implementation of every member, counting the builders it runs. */
	function counting(built: string[]) {
		return () => ({
			n: constant(1),
			secret: () => {
				built.push("secret");
				return constant(2);
			},
			pinged: () => {
				built.push("pinged");
				return constant(0) as never;
			},
			bump: async () => null,
			read: async () => null,
		});
	}

	it("a builder nobody was granted is never called; the reference has the plain members only", async () => {
		const built: string[] = [];
		const { host } = await two(counting(built), ["export"]);
		const ref = await host.get(Two, {}, context);
		expect(built).toEqual([]);
		expect([ref.n.value, ref.secret, ref.pinged, ref.bump, typeof ref.read]).toEqual([
			1,
			undefined,
			undefined,
			undefined,
			"function",
		]);
		expect([...ref.granted]).toEqual(["export"]);
	});

	it("a granted member is built and there; the factory gets the ticks and the members they give as a set", async () => {
		let seen: ReadonlySet<string> | undefined;
		const built: string[] = [];
		const errors: HostError[] = [];
		const host = createHost<typeof owner>({ address: Server(), principal: owner, onError: (e) => errors.push(e) });
		const facet = defineFacet<typeof owner>((h) =>
			h.serve(
				Two,
				(_params, _principal, { granted }, self) => {
					seen = granted;
					const pinged = self.events<number>();
					return { ...counting(built)(), pinged: () => pinged };
				},
				{ admit: () => constant(allow({ granted: ["seeSecret", "hear", "bumper"] })) },
			),
		);
		await host.load([{ name: "@test/app", facet }], context);
		const ref = await host.get(Two, {}, context);
		expect([...seen!]).toEqual(["bumper", "hear", "seeSecret", "bump", "pinged", "secret"]);
		expect(built).toEqual(["secret"]);
		expect(ref.secret?.value).toBe(2);
		expect(await ref.bump?.(context)).toBe(null);
		expect(errors).toEqual([]);
	});

	it("a call to a grantable method no longer granted fails forbidden, not invalid/member", async () => {
		const Grants = local("app.grants", {
			version: 1,
			params: {},
			members: { names: arr(str()), set: method(arr(str())) },
		});
		const host = createHost<typeof owner>({ address: Server(), principal: owner, onError: () => {} });
		const facet = defineFacet<typeof owner>((h) => {
			h.serve(Grants, (_params, self) => {
				const names = self.writable<string[]>(["bumper"]);
				return {
					names: self.derive([names], ([value]) => value),
					set: async (next) => {
						names.set(next);
						return null;
					},
				};
			});
			h.serve(Two, counting([]), {
				admit: (_params, _principal, self) =>
					self.derive([self.get(Grants, {}).names], ([names]) =>
						allow({ granted: names as TickName<typeof Two>[] }),
					),
			});
		});
		await host.load([{ name: "@test/app", facet }], context);
		const ref = await host.get(Two, {}, context);
		const bump = ref.bump!;
		const grants = await host.get(Grants, {}, context);
		await grants.set([], context);
		await waitLive(ref);
		expect(ref.bump).toBe(undefined);
		// A function taken while it was granted is refused by the rebuilt object.
		expect(await rejection(bump(context))).toEqual({ code: "forbidden", message: 'app.two has not granted "bump"' });
		await host.close(context);
	});

	it.each([
		[
			"a missing plain member",
			() => ({ n: constant(1), secret: () => constant(2), pinged: () => constant(0), bump: async () => null }),
			"read: a method is a function",
		],
		["an extra member", () => ({ ...counting([])(), other: constant(1) }), "other: not a member"],
		[
			"a grantable state member that is no builder",
			() => ({ ...counting([])(), secret: constant(2) }),
			"secret: a grantable member is a function (a builder of its state or events)",
		],
	])("%s fails the activation broken", async (_, implementation, message) => {
		const { host, errors } = await two(implementation, ["seeSecret"]);
		expect(await rejection(host.get(Two, {}, context))).toEqual({
			code: "unavailable",
			message: `app.two: ${message}`,
		});
		expect(failures(errors)).toEqual(["app.two: broken"]);
	});

	it("granted names that are no tick break the attempt naming them: unknown, a plain member, a given member", async () => {
		for (const name of ["missing", "read", "bump"]) {
			const { host, errors } = await two(counting([]), [name as "export"]);
			const failed = await rejection(host.get(Two, {}, context));
			expect(failed).toMatchObject({ code: "unavailable" });
			expect(String((failed as { message: string }).message)).toContain(
				`app.two: its admission granted "${name}": no tick of its contract`,
			);
			expect(failures(errors)).toEqual(["app.two: broken"]);
		}
	});
});

describe("tables", () => {
	const Edits = defineTable("edits", {
		version: 1,
		columns: { id: str(), at: int() },
		key: ["id"],
		indexes: { by_at: ["at"] },
	});
	const Store = local("app.store", { version: 1, params: {}, members: { n: int() } });

	it("a fresh table is created at activation at its version, with its indexes, in one commit", async () => {
		const store = await memoryStore({ outbox: true });
		const { host } = await loaded(
			(h) =>
				h.serve(Store, (_, self) => {
					self.table(Edits);
					return { n: constant(1) };
				}),
			{
				store,
			},
		);
		await host.get(Store, {}, context);
		expect(store.table("app.store:edits")).toMatchObject({
			version: 1,
			state: "ready",
			indexes: { by_at: ["at"] },
		});
		expect((await store.outbox!.read(0, 10, context)).map(({ writes }) => writes.map(({ kind }) => kind))).toEqual([
			["table", "index"],
		]);
		await host.close(context);
		const again = await loaded(
			(h) =>
				h.serve(Store, (_, self) => {
					self.table(Edits);
					return { n: constant(1) };
				}),
			{
				store,
			},
		);
		await again.host.get(Store, {}, context);
		expect(store.lastSeq).toBe(1);
		await again.host.close(context);
		await store.close(context);
	});

	it.each<[string, (self: StoreSelf) => void, string]>([
		[
			"declared twice",
			(self) => {
				self.table(Edits);
				self.table(Edits);
			},
			'table "edits" is declared twice',
		],
		[
			"another version recorded",
			(self) => self.table(defineTable("edits", { version: 2, columns: { id: str() }, key: ["id"] })),
			"older than the history's base 2",
		],
		[
			"another definition at the same version",
			(self) => self.table(defineTable("edits", { version: 1, columns: { id: str(), at: int() }, key: ["id"] })),
			"recorded with another definition",
		],
	])("fails the activation broken: %s", async (_, declare, message) => {
		const store = await memoryStore();
		const first = await loaded(
			(h) =>
				h.serve(Store, (_, self) => {
					self.table(Edits);
					return { n: constant(1) };
				}),
			{
				store,
			},
		);
		await first.host.get(Store, {}, context);
		await first.host.close(context);
		const { host } = await loaded(
			(h) =>
				h.serve(Store, (_, self) => {
					declare(self);
					return { n: constant(1) };
				}),
			{ store },
		);
		expect(await rejection(host.get(Store, {}, context))).toMatchObject({
			message: expect.stringContaining(message),
		});
		await host.close(context);
		await store.close(context);
	});

	it("needs a local type with empty params (P3) and a host with a store", async () => {
		const { host } = await loaded((h) => {
			h.serve(Page, (_, self) => {
				// @ts-expect-error: only a local type with empty params has tables (P3)
				const declare = () => self.table(Edits);
				void declare;
				(self as unknown as StoreSelf).table(Edits);
				return { label: constant(""), slow: async () => null };
			});
			h.serve(Store, (_, self) => {
				self.table(Edits);
				return { n: constant(1) };
			});
		});
		expect(await rejection(host.get(Page, { id: 1 }, context))).toMatchObject({
			message: expect.stringContaining("persist needs a stable identity"),
		});
		expect(await rejection(host.get(Store, {}, context))).toMatchObject({
			message: expect.stringContaining("persist needs a store"),
		});
		await host.close(context);
	});
});

describe("eager migrations at activation (slice 6a §9)", () => {
	fakeTimers();
	// The clock is faked, but the zero-delay timers a migration yields with between chunks run every real turn.
	let pumping = true;
	beforeEach(() => {
		pumping = true;
		const pump = (): void => {
			if (!pumping) return;
			vi.advanceTimersByTime(0);
			setImmediate(pump);
		};
		setImmediate(pump);
	});
	afterEach(() => {
		pumping = false;
	});
	const TABLE = "app.store:edits";
	const OPEN = { admit: () => true, adopt: () => {} };
	const EditsV1 = defineTable("edits", { version: 1, columns: { id: str(), at: int() }, key: ["id"] });
	const Store = local("app.store", { version: 1, params: {}, members: { n: int() } });
	const Slow = local("app.slow", { version: 1, params: {}, members: { n: int() } });

	/** A store whose edits table is at version 1 with `count` rows. */
	async function seeded(count: number): Promise<ChordStore> {
		const store = await memoryStore();
		await prepareTables([{ definition: EditsV1, table: TABLE }], store, OPEN, "app.store", context);
		const staged: StagedWrite[] = [];
		const changes = new TableChanges(new TableHandle(EditsV1, TABLE, store, tableOwner()), staged);
		for (let i = 0; i < count; i++) changes.put({ id: `e${String(i).padStart(3, "0")}`, at: i });
		await store.commit(staged, OPEN, context);
		return store;
	}

	/** Waits (real turns of the event loop, the clock faked) until `done`. */
	async function until(done: () => boolean): Promise<void> {
		for (let turn = 0; turn < 1_000 && !done(); turn++) await flushed();
		expect(done()).toBe(true);
	}

	/** Version 2 adding `note`, whose `rows` runs `each` per row first. */
	function evolved(each: (id: string) => void) {
		return evolveTable(EditsV1, (t) =>
			t.add("note", opt(str())).rows((row) => {
				each(row.id);
				return { note: `#${row.at}` };
			}),
		);
	}

	/** A native whose open never succeeds: it rejects when its context is aborted (the deadline). */
	function hanging(ctx: Context): Promise<string> {
		return new Promise((_, reject) => ctx.abortSignal!.addEventListener("abort", () => reject(new Error("aborted"))));
	}

	it("pause the readyTimeout deadline and resume it with the budget left", async () => {
		const store = await seeded(250);
		// Each row takes 10 ms of the fake clock: 2.5 s of migration against a 1 s deadline.
		const Edits = evolved(() => vi.advanceTimersByTime(10));
		const loading = loaded(
			(h) =>
				h.serve(Store, (_, self) => {
					self.table(Edits);
					// The factory takes 600 ms of the budget; the native after the migration never opens.
					vi.advanceTimersByTime(600);
					self.open(hanging, () => {});
					return { n: constant(1) };
				}),
			{ store, readyTimeout: 1_000 },
		);
		await until(() => store.table(TABLE)?.version === 2 && store.table(TABLE)?.state === "ready");
		expect(Date.now()).toBe(3_100);
		await vi.advanceTimersByTimeAsync(399);
		await vi.advanceTimersByTimeAsync(1);
		const { host, errors } = await loading;
		expect(Date.now()).toBe(3_500);
		expect(errors).toMatchObject([
			{
				kind: "activation_failed",
				failure: { kind: "transient", error: { message: "app.store: did not become live within 1000 ms" } },
			},
		]);
		await host.close(context);
		await store.close(context);
	});

	it("a timer firing during a long migration: another activation's deadline keeps its bound", async () => {
		const store = await seeded(250);
		const Edits = evolved(() => vi.advanceTimersByTime(10));
		// Both types have empty params: the host activates both at load, the start barrier waiting for both.
		const { host, errors } = await loaded(
			(h) => {
				h.serve(Slow, (_, self) => {
					self.open(hanging, () => {});
					return { n: constant(1) };
				});
				h.serve(Store, (_, self) => {
					self.table(Edits);
					return { n: constant(1) };
				});
			},
			{ store, readyTimeout: 1_000 },
		);
		expect(Date.now()).toBe(2_500);
		expect(errors).toMatchObject([{ kind: "activation_failed", object: "app.slow", failure: { kind: "transient" } }]);
		expect((await host.get(Store, {}, context)).n.value).toBe(1);
		await host.close(context);
		await store.close(context);
	});

	it("a throwing rows fails the object broken, the table migrating; a retry resumes after the committed chunks", async () => {
		const store = await seeded(250);
		let crash = true;
		const patched: string[] = [];
		const Edits = evolved((id) => {
			if (crash && id === "e150") throw new Error("crash");
			patched.push(id);
		});
		const { host, errors } = await loaded(
			(h) =>
				h.serve(Store, (_, self) => {
					self.table(Edits);
					return { n: constant(1) };
				}),
			{ store },
		);
		const held = host.hold(Store, {}, context);
		await until(() => held.state.value.kind === "failed");
		expect(held.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "broken", error: { message: expect.stringContaining("crash") } },
		});
		expect(errors).toMatchObject([{ kind: "activation_failed", failure: { kind: "broken" } }]);
		expect(store.table(TABLE)).toMatchObject({ version: 2, state: "migrating" });
		crash = false;
		patched.length = 0;
		held.retry();
		await until(() => held.state.value.kind === "live");
		expect(patched).toHaveLength(150);
		expect(patched[0]).toBe("e100");
		expect(store.table(TABLE)).toMatchObject({ version: 2, state: "ready" });
		held.release();
		await host.close(context);
		await store.close(context);
	});
});

describe("parked attempts (dependency model §3)", () => {
	fakeTimers();
	const View = local("app.view", { version: 1, params: {}, members: { n: int() } });
	const Missing = local("app.missing", { version: 1, params: {}, members: { n: int() } });
	/** A view with params: no host lifetime, so `load` does not wait for it. */
	const Viewer = local("app.viewer", { version: 1, params: { id: int() }, members: { n: int() } });

	it("run no timer while parked but the reports': no dependency deadline, no backoff, the factory run once", async () => {
		const factories = vi.fn();
		const { host, errors } = await loaded((h) =>
			h.serve(View, (_, self) => {
				factories();
				return { n: self.get(Missing, {}).n };
			}),
		);
		const view = host.hold(View, {}, context);
		await flushed();
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(view.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "waiting", error: { message: "waiting for app.missing: app.missing is not served here" } },
			retryAt: undefined,
		});
		// The unbound reference's report fired after 5 s, `parked_long`'s after readyTimeout, each once; nothing else runs.
		expect(vi.getTimerCount()).toBe(0);
		const unserved = expect.objectContaining({ message: "app.missing is not served here" });
		expect([factories.mock.calls.length, errors]).toEqual([
			1,
			[
				{ kind: "unbound_long", waitingFor: "app.missing", error: unserved, since: 0 },
				{ kind: "parked_long", object: "app.view", waitingFor: "app.missing", state: "failed", since: 0 },
			],
		]);
		view.release();
	});

	it("pause the readyTimeout deadline while parked: the own steps get the budget left", async () => {
		const Slow = local("app.slow", { version: 1, params: { id: int() }, members: { n: int() } });
		const { host, errors } = await loaded(
			(h) => {
				h.serve(Slow, (_, self) => {
					self.open(
						() => new Promise((resolve) => setTimeout(resolve, 5_000)),
						() => {},
					);
					return { n: constant(1) };
				});
				h.serve(Viewer, (_, self) => {
					const slow = self.get(Slow, { id: 1 });
					self.open(
						() => new Promise(() => {}),
						() => {},
					);
					return { n: slow.n };
				});
			},
			{ readyTimeout: 10_000 },
		);
		const view = host.hold(Viewer, { id: 1 }, context);
		// Parked 5 s on its dependency; then its own open hangs: it fails 10 s after the boundary, not 10 s after start.
		await vi.advanceTimersByTimeAsync(5_000 + 9_999);
		expect(failures(errors)).toEqual([]);
		await vi.advanceTimersByTimeAsync(1);
		expect(failures(errors)).toEqual(["app.viewer(1): transient"]);
		view.release();
	});

	it("go on past the dependency check: a dependency leaving live during the own steps changes nothing (R18)", async () => {
		const Dependency = local("app.dependency", { version: 1, params: {}, members: { n: int() } });
		const gate = Promise.withResolvers<void>();
		let dependencySelf: Self | undefined;
		const { host, errors } = await loaded((h) => {
			h.serve(Dependency, (_, self) => {
				dependencySelf = self;
				return { n: constant(1) };
			});
			h.serve(Viewer, (_, self) => {
				const dependency = self.get(Dependency, {});
				self.open(
					() => gate.promise,
					() => {},
				);
				return { n: dependency.n };
			});
		});
		const view = host.hold(Viewer, { id: 1 }, context);
		await flushed();
		// The view opens its own native; its dependency fails live meanwhile.
		failLive(objects, dependencySelf!, new ChordError({ code: "unavailable", message: "offline" }));
		await flushed();
		gate.resolve();
		await flushed();
		expect(view.state.value).toEqual({ kind: "live" });
		expect(failures(errors)).toEqual([]);
		view.release();
	});
});

describe("activation spans (slice 9)", () => {
	const Dep = local("app.dep", { version: 1, params: { id: int() }, members: { n: int() } });

	describe("a transient failure and its retry", () => {
		fakeTimers();

		it("is a root of the host's adapter, linked to its first trigger; a retry's links to the attempt before", async () => {
			const telemetry = new InMemoryTelemetryContext();
			let fail = true;
			const { host } = await loaded(
				(h) =>
					h.serve(Page, ({ id }, self) => {
						self.open(
							async () => {
								if (fail) throw new Error("flaky");
							},
							() => {},
						);
						return { label: constant(`p${id}`), slow: async () => null };
					}),
				{ telemetry },
			);
			await telemetry.startSpan({ name: "getter" }, async (span) => {
				const getting = host.get(Page, { id: 1 }, withTelemetry(span, context));
				await vi.advanceTimersByTimeAsync(0);
				fail = false;
				await vi.advanceTimersByTimeAsync(1_000);
				await getting;
			});
			const spans = telemetry.getSpans();
			const getter = spans.find(({ name }) => name === "getter")!;
			const [first, second] = spans.filter(({ name }) => name === "chord.activate");
			expect(first!.parentId).toBeNull();
			expect(first!.links.map(({ context: carrier }) => carrier)).toEqual([getter.context]);
			expect(first!.attributes).toMatchObject({
				type: "app.page",
				object: "app.page(1)",
				attempt: 1,
				outcome: "failed",
			});
			expect(first!.status).toMatchObject({ status: "error", error: { name: "activation_failed" } });
			expect(first!.events).toEqual([{ name: "chord.retry", attributes: { backoff: 1_000 } }]);
			expect(second!.links.map(({ context: carrier }) => carrier)).toEqual([first!.context]);
			expect(second!.attributes).toMatchObject({ attempt: 2, outcome: "live" });
			// The getter waited for the shared activation: it links to it.
			expect(getter.links.map(({ context: carrier }) => carrier)).toEqual([first!.context]);
		});
	});

	it("ends `parked` with the cause, records the park's duration, and resumes in a new span linked to it", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const opened = Promise.withResolvers<void>();
		const { host } = await loaded(
			(h) => {
				h.serve(Dep, (_, self) => {
					self.open(
						() => opened.promise,
						() => {},
					);
					return { n: constant(1) };
				});
				h.serve(Page, ({ id }, self) => ({
					label: self.derive([self.get(Dep, { id }).n], ([n]) => `${n}`),
					slow: async () => null,
				}));
			},
			{ telemetry },
		);
		const getting = host.get(Page, { id: 1 }, context);
		await flushed();
		opened.resolve();
		await getting;
		const pages = telemetry
			.getSpans()
			.filter(({ name, attributes }) => name === "chord.activate" && attributes.type === "app.page");
		expect(pages.map(({ attributes }) => [attributes.attempt, attributes.outcome])).toEqual([
			[1, "parked"],
			[1, "live"],
		]);
		expect(pages[0]!.events).toEqual([{ name: "chord.park", attributes: { cause: "loading" } }]);
		expect(pages[1]!.links.map(({ context: carrier }) => carrier)).toEqual([pages[0]!.context]);
		expect(telemetry.getMetrics().filter(({ name }) => name === "chord.park.duration")).toHaveLength(1);
	});

	it("records how a parked attempt ended in a short span linked to the parked one (review L4)", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { host } = await loaded(
			(h) => {
				h.serve(Dep, (_, self) => {
					self.open(
						() => new Promise(() => {}),
						() => {},
					);
					return { n: constant(1) };
				});
				h.serve(Page, ({ id }, self) => ({
					label: self.derive([self.get(Dep, { id }).n], ([n]) => `${n}`),
					slow: async () => null,
				}));
			},
			{ telemetry },
		);
		const page = host.hold(Page, { id: 1 }, context);
		await flushed();
		page.release();
		await flushed();
		const pages = telemetry
			.getSpans()
			.filter(({ name, attributes }) => name === "chord.activate" && attributes.type === "app.page");
		expect(pages.map(({ attributes, settled }) => [attributes.outcome, settled])).toEqual([
			["parked", true],
			["ended", true],
		]);
		expect(pages[1]!.links.map(({ context: carrier }) => carrier)).toEqual([pages[0]!.context]);
		await host.close(context);
	});

	it("starts nothing without an adapter that records", async () => {
		const { host } = await loaded((h) =>
			h.serve(Page, ({ id }) => ({ label: constant(`p${id}`), slow: async () => null })),
		);
		const ref = await host.get(Page, { id: 1 }, context);
		expect(ref.label.value).toBe("p1");
		const object = objects.at(-1)!.deref()!;
		expect(object.activationSpan).toBeUndefined();
	});
});

// The hot-path pass made steps of an activation that wait for nothing synchronous (no async frame): each must keep the
// turns it took, or other code would run earlier or later (2026-11-26).
describe("the turns of an activation", () => {
	const Plain = local("turns.plain", { version: 1, params: { id: str() }, members: { name: str() } });
	const Roles = local("turns.roles", { version: 1, params: {}, members: { names: str() } });
	const Admitted = remote("turns.admitted", {
		version: 1,
		params: { id: str() },
		hostAddress: () => Server(),
		state: { name: str() },
		methods: { add: method(str(), str()) },
		ticks: { adder: { gives: ["add"] } },
	});

	/** The turns until what `start` returns resolves. */
	async function turnsOf(start: () => Promise<unknown>): Promise<number> {
		let turns = 0;
		let answered = -1;
		void start().then(() => {
			answered = turns;
		});
		for (let turn = 0; turn < 200 && answered < 0; turn++) {
			await null;
			turns++;
		}
		return answered;
	}

	it("are those before: a plain object live after 7, an admitted one after 14, the host closed after 51", async () => {
		const h = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const facet = defineFacet((host) => {
			host.serve(Plain, ({ id }) => ({ name: constant(id) }));
			host.serve(Roles, () => ({ names: constant("adder") }));
			host.serve(Admitted, ({ id }) => ({ name: constant(id), add: async (text: string) => text }), {
				admit: (_params, _principal, self) =>
					self.derive([self.get(Roles, {}).names], ([name]) => allow({ granted: [name as "adder"] })),
			});
		});
		await h.load([{ name: "@test/turns", facet }], context);
		const counts: number[] = [];
		for (let id = 0; id < 3; id++) {
			counts.push(await turnsOf(() => h.get(Plain, { id: `p${id}` }, context)));
			counts.push(await turnsOf(() => h.get(Admitted, { id: `a${id}` }, context)));
		}
		// The host's close with the six objects held: their attempts sealed, drained and closed.
		counts.push(await turnsOf(() => h.close(context)));
		// Measured on the base of the pass (every step an async function).
		expect(counts).toEqual([7, 14, 7, 14, 7, 14, 51]);
	});

	it("reject an activation whose own steps throw at the turn they did: before another rejection made later", () => {
		const run = spawnSync(
			process.execPath,
			[
				"--conditions=source",
				"--experimental-strip-types",
				fileURLToPath(new URL("./fixtures/rejection-order.ts", import.meta.url)),
			],
			{ encoding: "utf8" },
		);
		const error = "TypeError: Cannot convert object to primitive value";
		expect(JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "null")).toEqual([
			`other ; ${error}`,
			`other ; ${error}`,
		]);
	});
});

describe("what an attempt follows (ERNDL-1242)", () => {
	/** Lets the queued pause checks run. */
	const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
	const notesReads = (world: Awaited<ReturnType<typeof followedWorld>>) =>
		world.store.reads.on("followed.store:notes")?.size ?? 0;

	it("builds a grantable followed member only for a caller granted it, whose reads open only once it is followed", async () => {
		const world = await followedWorld();
		const reader = await world.client("reader");
		const writer = await world.client("writer");
		const read = await reader.host.get(FollowedBoard, { board: "b" }, context);
		expect([read.mine, world.probe.mine]).toEqual([undefined, 0]);
		const written = await writer.host.get(FollowedBoard, { board: "b" }, context);
		await transported();
		// Built for the writer (granted), its list declared and not read: a write-only caller opens no read.
		expect([world.probe.mine, notesReads(world)]).toEqual([1, 0]);
		await written.add(1, context);
		const mine = await written.mine!.watch(context);
		expect(mine.value.rows.map(({ id }) => id)).toEqual([1]);
		expect(notesReads(world)).toBeGreaterThan(0);
		await world.close();
	});

	it("has the same members and grants watched or not, and a call on an unwatched reference works", async () => {
		const world = await followedWorld();
		const writer = await world.client("writer");
		const board = await writer.host.get(FollowedBoard, { board: "b" }, context);
		const before = [...board.granted];
		expect(await board.add(1, context)).toBeNull();
		const watch = await board.list.watch(context);
		expect([...board.granted]).toEqual(before);
		expect(watch.value.rows.map(({ id }) => id)).toEqual([1]);
		await watch.stop();
		await transported();
		expect([...board.granted]).toEqual(before);
		expect(await board.add(2, context)).toBeNull();
		await world.close();
	});

	it("keeps a reader only a method reads (through a derive's value) running for the object's life", async () => {
		const Counter = local("app.counter", { version: 1, params: {}, members: { total: method(undefined, int()) } });
		const world = await followedWorld();
		await world.server.reload(
			[
				{ name: "@test/followed", facet: defineFacet((h) => serveFollowed(h, world.probe)) },
				{
					name: "@test/counter",
					facet: defineFacet((h) =>
						h.serve(Counter, (_params, self) => {
							const notes = self.liveQuery(self.get(FollowedStore, {}).notes.of, { board: "b" }, { first: 10 });
							const total = self.derive([notes], ([{ rows }]) => rows.length);
							return { total: async () => total.value };
						}),
					),
				},
			],
			context,
		);
		await (await world.server.get(FollowedStore, {}, context)).add({ board: "b", id: 1, author: "x" }, context);
		const counter = await world.server.get(Counter, {}, context);
		await settled();
		expect(await counter.total(context)).toBe(1);
		await world.close();
	});

	it("follows nothing for an object without followed members: its readers read for its life, never armed", async () => {
		const Plain = local("app.plain", { version: 1, params: {}, members: { count: int() } });
		const world = await followedWorld();
		const sources: { notes?: unknown; count?: unknown } = {};
		await world.server.reload(
			[
				{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
				{
					name: "@test/plain",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(Plain, (_params, self) => {
							sources.notes = self.liveQuery(
								self.get(FollowedStore, {}).notes.of,
								{ board: "b" },
								{ first: 10 },
							);
							const notes = self.liveQuery(self.get(FollowedStore, {}).notes.of, { board: "b" }, { first: 10 });
							sources.notes = notes;
							sources.count = self.derive([notes], ([{ rows }]) => rows.length);
							return { count: sources.count as never };
						}),
					),
				},
			],
			context,
		);
		const plain = await world.server.get(Plain, {}, context);
		await settled();
		// The object follows neither its plain member nor the reader behind it: no demand bookkeeping at all.
		expect([(sources.count as Source).followers, (sources.notes as Source).followers]).toEqual([0, 0]);
		await (await world.server.get(FollowedStore, {}, context)).add({ board: "b", id: 1, author: "x" }, context);
		expect(plain.count.value).toBe(1);
		await world.close();
	});

	it("pauses its own self.query that only followed members read: no load at activation, read when followed", async () => {
		const Items = defineTable("own_items", { version: 1, columns: { id: int() }, key: ["id"] });
		const Own = local("app.own", {
			version: 1,
			params: {},
			members: { rows: whileFollowed(arr(obj({ id: int() }))), add: method(int()) },
		});
		const store = await memoryStore();
		const { telemetry, counts } = await metered();
		const host = createHost({ store, telemetry, onError: () => {} });
		await host.load(
			[
				{
					name: "@test/own",
					facet: defineFacet((h) =>
						h.serve(Own, (_params, self) => {
							const items = self.table(Items);
							return {
								rows: self.query(items, query(Items), 10),
								add: async (id, ctx) => {
									await self.tx(async (tx) => tx.put(items, { id }), ctx);
									return null;
								},
							};
						}),
					),
				},
			],
			context,
		);
		const own = await host.get(Own, {}, context);
		const reads = () => store.reads.on("app.own:own_items")?.size ?? 0;
		await settled();
		// Not loaded at activation: no run at all, and no read in the store's index.
		expect([counts()["chord.query.runs"] ?? 0, reads()]).toEqual([0, 0]);
		await own.add(1, context);
		const watch = await own.rows.watch(context);
		expect([watch.value, reads()]).toEqual([[{ id: 1 }], 1]);
		await own.add(2, context);
		await flushed();
		expect(own.rows.value).toEqual([{ id: 1 }, { id: 2 }]);
		await watch.stop();
		await settled();
		expect(reads()).toBe(0);
		expect(() => own.rows.value).toThrow("a followed member has a value only while something follows it");
		await host.close(context);
		await store.close(context);
	});

	it.each([
		["its own self.query", "own"],
		["a count whose arguments read another count", "chain"],
	] as const)(
		"lets a restart's activation go once its last follower left, its read behind %s",
		async (_case, kind) => {
			const Counter = local("app.screen", {
				version: 1,
				params: {},
				members: { n: whileFollowed(int()), which: method(undefined, str()) },
			});
			const Items = defineTable("screen_items", { version: 1, columns: { id: int() }, key: ["id"] });
			const world = await followedWorld();
			const provider = {
				name: "@test/followed",
				facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)),
			};
			const screen = (board: string) => ({
				name: "@test/screen",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Counter, (_params, self) => {
						if (kind === "own") {
							const rows = self.query(self.table(Items), query(Items), 10);
							return { n: self.derive([rows], ([found]) => found.length), which: async () => board };
						}
						const notes = self.get(FollowedStore, {}).notes;
						const inner = self.count(notes.of, { board });
						const args = self.derive([inner], ([size]) => ({ board: `${board}${size}` }));
						return { n: self.count(notes.of, args), which: async () => board };
					}),
				),
			});
			await world.server.reload([provider, screen("a")], context);
			await world.server.get(FollowedStore, {}, context);
			const counter = await world.server.get(Counter, {}, context);
			const watch = await counter.n.watch(context);
			expect(watch.value).toBe(0);
			// The successor's first read is held in flight while its holder follows the count.
			const entered = Promise.withResolvers<void>();
			const held = Promise.withResolvers<void>();
			const fetch = Read.prototype.fetch;
			Read.prototype.fetch = async function (...args) {
				const result = await fetch.apply(this, args);
				entered.resolve();
				await held.promise;
				return result;
			};
			try {
				const reload = world.server.reload([provider, screen("b")], context);
				await entered.promise;
				await watch.stop();
				let which = "waiting";
				const call = counter.which(context).then((value) => {
					which = value;
				});
				await flushed();
				expect(which).toBe("b");
				held.resolve();
				await reload;
				await call;
			} finally {
				held.resolve();
				Read.prototype.fetch = fetch;
				await world.close();
			}
		},
	);

	/**
	 * A pair of followed counts `a` and `b`, both watched, that `restart` restarts (each reader reads board `<name><revision>`):
	 * the boards its readers' builders are asked for, in order.
	 */
	const watchedPair = async () => {
		const Pair = local("app.pair", {
			version: 1,
			params: {},
			members: { a: whileFollowed(int()), b: whileFollowed(int()), revision: method(undefined, str()) },
		});
		const world = await followedWorld();
		const provider = {
			name: "@test/followed",
			facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)),
		};
		const pair = (revision: string) => ({
			name: "@test/pair",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(Pair, (_params, self) => {
					const notes = self.get(FollowedStore, {}).notes.of;
					return {
						a: self.count(notes, { board: `a${revision}` }),
						b: self.count(notes, { board: `b${revision}` }),
						revision: async () => revision,
					};
				}),
			),
		});
		await world.server.reload([provider, pair("1")], context);
		await world.server.get(FollowedStore, {}, context);
		const ref = await world.server.get(Pair, {}, context);
		const a = await ref.a.watch(context);
		const b = await ref.b.watch(context);
		const asked: string[] = [];
		const target = OwnQuery.prototype.target;
		OwnQuery.prototype.target = function (args, ctx) {
			asked.push((args as { board: string }).board);
			return target.call(this, args, ctx);
		};
		return {
			ref,
			a,
			b,
			asked,
			restart: () => world.server.reload([provider, pair("2")], context),
			close: async () => {
				OwnQuery.prototype.target = target;
				await world.close();
			},
		};
	};

	/** Holds every store read's first run once it fetched, until `held` resolves; `entered` resolves at the first. */
	const holdFetches = () => {
		const entered = Promise.withResolvers<void>();
		const held = Promise.withResolvers<void>();
		const fetch = Read.prototype.fetch;
		Read.prototype.fetch = async function (...args) {
			const result = await fetch.apply(this, args);
			entered.resolve();
			await held.promise;
			return result;
		};
		return {
			entered: entered.promise,
			release: () => held.resolve(),
			restore: () => {
				held.resolve();
				Read.prototype.fetch = fetch;
			},
		};
	};

	it("lets a restart's reader step open no reader its holders let go of meanwhile: a superseded check stops", async () => {
		const pair = await watchedPair();
		const hold = holdFetches();
		try {
			const reload = pair.restart();
			await hold.entered;
			expect(pair.asked).toEqual(["a2"]);
			// Its holder lets go of b while a's read is held: the check that waits on a must not go on to b.
			await pair.b.stop();
			await flushed();
			hold.release();
			await reload;
			await flushed();
			expect(await pair.ref.revision(context)).toBe("2");
			expect(pair.asked).toEqual(["a2"]);
			await pair.a.stop();
		} finally {
			hold.restore();
			await pair.close();
		}
	});

	it.each(Array.from({ length: 12 }, (_, k) => k))(
		"lets a restart's reader step open no reader its holders let go of meanwhile, whatever the microtask of the drop: %i after the read's release",
		async (k) => {
			// Opus, review round 4: the check was given up on only when the drop reached its await, a few microtasks after
			// it; a read resolving in between opened b after its holder let go of it.
			const pair = await watchedPair();
			const hold = holdFetches();
			try {
				const reload = pair.restart();
				await hold.entered;
				expect(pair.asked).toEqual(["a2"]);
				hold.release();
				for (let at = 0; at < k; at++) await Promise.resolve();
				pair.asked.push("drop");
				await pair.b.stop();
				await reload;
				await flushed();
				expect(await pair.ref.revision(context)).toBe("2");
				// b may open before its holder let go of it, never after.
				const opened = pair.asked.indexOf("b2");
				expect(opened === -1 || opened < pair.asked.indexOf("drop"), JSON.stringify(pair.asked)).toBe(true);
				await pair.a.stop();
			} finally {
				hold.restore();
				await pair.close();
			}
		},
	);

	it("lets a restart's reader step open no reader its holders let go of in the turn the open before it returns", async () => {
		// Astra, review round 4: a's open returns in the turn b's holder lets go of b.
		const pair = await watchedPair();
		const entered = Promise.withResolvers<void>();
		const held = Promise.withResolvers<void>();
		const open = Reader.prototype.open;
		let first = true;
		Reader.prototype.open = async function (...args) {
			const holds = first;
			first = false;
			const opened = await open.apply(this, args);
			if (holds) {
				entered.resolve();
				await held.promise;
			}
			return opened;
		};
		try {
			const reload = pair.restart();
			await entered.promise;
			expect(pair.asked).toEqual(["a2"]);
			const stopped = pair.b.stop();
			held.resolve();
			await stopped;
			await reload;
			await flushed();
			expect(await pair.ref.revision(context)).toBe("2");
			expect(pair.asked).toEqual(["a2"]);
			await pair.a.stop();
		} finally {
			held.resolve();
			Reader.prototype.open = open;
			await pair.close();
		}
	});

	it.each([
		["a plain error", "error"],
		["Chord's own not_ready", "not_ready"],
	] as const)(
		"breaks a restart whose still-followed reader's live provider builder throws %s",
		async (_case, thrown) => {
			const Rows = defineTable("restart_rows", { version: 1, columns: { id: int() }, key: ["id"] });
			const Provider = local("app.provider", {
				version: 1,
				params: {},
				members: { rows: queries(obj({ id: int() }), { all: obj({}) }) },
			});
			const Counter = local("app.counted", {
				version: 1,
				params: {},
				members: { n: whileFollowed(int()), revision: method(undefined, str()) },
			});
			const world = await followedWorld();
			const probe = { failing: false };
			const provider = {
				name: "@test/provider",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Provider, (_params, self) => ({
						rows: self.queries(
							self.table(Rows),
							{ map: (row) => ({ id: row.id }), reads: ["id"] },
							{
								all: (_args: Record<string, never>) => {
									if (!probe.failing) return query(Rows);
									if (thrown === "error") throw new Error("the builder failed");
									throw new ChordError({ code: "not_ready", message: "the builder failed" });
								},
							},
						),
					})),
				),
			};
			const counter = (revision: string) => ({
				name: "@test/counter",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Counter, (_params, self) => ({
						n: self.count(self.get(Provider, {}).rows.all, {}),
						revision: async () => revision,
					})),
				),
			});
			await world.server.reload([provider, counter("a")], context);
			await world.server.get(Provider, {}, context);
			const ref = await world.server.get(Counter, {}, context);
			expect((await ref.n.watch(context)).value).toBe(0);
			probe.failing = true;
			// The provider is unchanged and live: its builder's throw is the reader's own code, by where it happened.
			await world.server.reload([provider, counter("b")], context);
			await flushed();
			expect(ref.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } });
			await world.close();
		},
	);

	it.each([
		["its first value", undefined],
		["a first failure, a plain error", "plain"],
		["a first failure, Chord's not_ready", "not_ready"],
		["a first failure, Chord's unavailable", "unavailable"],
	] as const)(
		"waits at a restart for %s of a followed member its reader's arguments read through a reference",
		async (_case, failure) => {
			// Astra, review rounds 4 and 5: the successor's reader opened while the arguments' followed member (of another
			// live object, never followed before) was loading, and broke as if they read a followed source or a native; a
			// first failure of that member broke it by the error's class instead of waiting for it (a dependency's failure).
			const Size = local("app.size", { version: 1, params: { board: str() }, members: { n: whileFollowed(int()) } });
			const Counter = local("app.sized", {
				version: 1,
				params: {},
				members: { n: whileFollowed(int()), revision: method(undefined, str()) },
			});
			const world = await followedWorld();
			const provider = {
				name: "@test/provider",
				facet: defineFacet<TestPrincipal>((h) => {
					serveFollowed(h, world.probe);
					h.serve(Size, ({ board }, self) => {
						const count = self.count(self.get(FollowedStore, {}).notes.of, { board });
						if (failure === undefined) return { n: count };
						return {
							n: self.derive([count], ([n]) => {
								if (board === "new" && n === 0) throw upstreamFailure(failure);
								return n;
							}),
						};
					});
				}),
			};
			const counter = (revision: string) => ({
				name: "@test/counter",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Counter, (_params, self) => {
						const size = self.get(Size, { board: revision });
						const args = self.derive([size.n], ([n]) => ({ board: `out${n}` }));
						return { n: self.count(self.get(FollowedStore, {}).notes.of, args), revision: async () => revision };
					}),
				),
			});
			await world.server.reload([provider, counter("old")], context);
			const store = await world.server.get(FollowedStore, {}, context);
			// The successor's Size is live, its count followed by nobody.
			const live = await world.server.get(Size, { board: "new" }, context);
			const ref = await world.server.get(Counter, {}, context);
			const watch = await ref.n.watch(context);
			expect(watch.value).toBe(0);
			const hold = holdFetches();
			try {
				const reload = world.server.reload([provider, counter("new")], context);
				await hold.entered;
				await flushed();
				// While the member loads, the successor shows loading: no failure.
				expect(ref.state.value).toEqual({ kind: "loading" });
				hold.release();
				await reload;
				await flushed();
				if (failure !== undefined) {
					expect(ref.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
					// The upstream heals: the arguments move, and the parked successor goes on.
					await store.add({ board: "new", id: 1, author: "1" }, context);
					await flushed();
				}
				expect(ref.state.value).toEqual({ kind: "live" });
				expect(await ref.revision(context)).toBe("new");
				expect(ref.n.value).toBe(0);
				await watch.stop();
				live.release();
			} finally {
				hold.restore();
				await world.close();
			}
		},
	);

	it("lets a restart's activation go once its last follower left: no call waits on a read nothing follows", async () => {
		const Counter = local("app.screen", {
			version: 1,
			params: {},
			members: { n: whileFollowed(int()), which: method(undefined, str()) },
		});
		const world = await followedWorld();
		const provider = {
			name: "@test/followed",
			facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)),
		};
		const screen = (board: string) => ({
			name: "@test/screen",
			facet: defineFacet<TestPrincipal>((h) =>
				h.serve(Counter, (_params, self) => ({
					n: self.count(self.get(FollowedStore, {}).notes.of, { board }),
					which: async () => board,
				})),
			),
		});
		await world.server.reload([provider, screen("a")], context);
		await world.server.get(FollowedStore, {}, context);
		const counter = await world.server.get(Counter, {}, context);
		const watch = await counter.n.watch(context);
		// The successor's read is held in flight: its activation waits on it while a holder follows the count.
		const entered = Promise.withResolvers<void>();
		const held = Promise.withResolvers<void>();
		const fetch = Read.prototype.fetch;
		Read.prototype.fetch = async function (...args) {
			const result = await fetch.apply(this, args);
			entered.resolve();
			await held.promise;
			return result;
		};
		try {
			const reload = world.server.reload([provider, screen("b")], context);
			await entered.promise;
			// While its holder follows the count, the successor follows it too: a call waits behind its gate.
			let early = "waiting";
			const parked = counter.which(context).then((value) => {
				early = value;
			});
			await flushed();
			expect(early).toBe("waiting");
			await watch.stop();
			await parked;
			expect(early).toBe("b");
			let which = "waiting";
			const call = counter.which(context).then((value) => {
				which = value;
			});
			await flushed();
			expect(which).toBe("b");
			held.resolve();
			await reload;
			await call;
		} finally {
			held.resolve();
			Read.prototype.fetch = fetch;
			await world.close();
		}
	});
});

describe("what a host keeps of a failure past its call (hot swap)", () => {
	const Store = local("gc.store", { version: 1, params: {}, members: { n: int() } });
	const Waiter = local("gc.waiter", { version: 1, params: {}, members: { n: int() } });
	const Other = local("gc.other", { version: 1, params: {}, members: { n: int() } });
	const waiter = defineFacet((h) => h.serve(Waiter, (_, self) => ({ n: self.get(Store, {}).n })));

	/** A plugin of the set: its facet, the same object while its digest is the same. */
	function entry(name: string, digest: string, facet: Facet<Principal>): SetEntry {
		return { name, digest, dir: undefined, prepare: () => ({ kind: "facet", facet, digest }) };
	}

	/** `@gc/other`'s facet of generation `generation`, and a weak reference to what only its code keeps. */
	function other(generation: number): { readonly facet: Facet<Principal>; readonly code: WeakRef<object> } {
		const code = { generation };
		const facet = defineFacet((h) => h.serve(Other, () => ({ n: constant(code.generation) })));
		return { facet, code: new WeakRef(code) };
	}

	/**
	 * Loads `@gc/store` (`store`), `@gc/waiter` (whose host-lifetime object gets the store at load) and `@gc/other`
	 * through `LoadedFacets`, every frame captured (as a host started deeper, under an app's own start, captures them):
	 * an error made during the load and kept would keep the load's frames, and with them every facet it loaded. Then
	 * reloads `@gc/other` to its next generation; its first must be collected while the app keeps what `onError` got
	 * (the reports it returns).
	 */
	async function otherCollected(
		store: Facet<Principal>,
		loadedThen: (host: Host) => Promise<void>,
	): Promise<readonly HostError[]> {
		const errors: HostError[] = [];
		const host = createHost({ onError: (error) => errors.push(error) });
		const limit = Error.stackTraceLimit;
		Error.stackTraceLimit = Number.POSITIVE_INFINITY;
		const first = async (): Promise<{ readonly loaded: LoadedFacets; readonly code: WeakRef<object> }> => {
			const { facet, code } = other(0);
			const sets = [
				entry("@gc/store", "s", store),
				entry("@gc/waiter", "w", waiter),
				entry("@gc/other", "0", facet),
			];
			const { loaded } = await LoadedFacets.load(host, [], sets, context);
			return { loaded, code };
		};
		try {
			const { loaded, code } = await first().finally(() => {
				Error.stackTraceLimit = limit;
			});
			await loadedThen(host);
			const next = other(1);
			const sets = [
				entry("@gc/store", "s", store),
				entry("@gc/waiter", "w", waiter),
				entry("@gc/other", "1", next.facet),
			];
			await loaded.reload(host, sets, context);
			await flushed();
			await expectCollected(code);
			return errors;
		} finally {
			await host.close(context);
		}
	}

	it("a check that parked at load and went on keeps no cause", async () => {
		const gate = Promise.withResolvers<void>();
		const slow = defineFacet((h) =>
			h.serve(Store, (_, self) => {
				self.open(
					() => gate.promise,
					() => {},
				);
				return { n: constant(1) };
			}),
		);
		setTimeout(() => gate.resolve(), 0);
		// The waiter parks on the slow store at load (its first check's cause: "gc.store is loading"), then goes live.
		const errors = await otherCollected(slow, async (host) => {
			const waiting = await host.get(Waiter, {}, context);
			expect(waiting.n.value).toBe(1);
			waiting.release();
		});
		expect(errors).toEqual([]);
	});

	it("a failed state and its report keep their errors' stacks as text, causes included", async () => {
		const broken = defineFacet((h) =>
			h.serve(Store, () => {
				throw new Error("no store configured");
			}),
		);
		// The store fails broken at load and the waiter stays parked on it: both keep the factory's error (the waiter
		// as its cause), and onError got the failure.
		const errors = await otherCollected(broken, async (host) => {
			const waiting = host.hold(Waiter, {}, context);
			await flushed();
			expect(waiting.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { message: "waiting for gc.store: gc.store: no store configured" } },
			});
			waiting.release();
		});
		expect(failures(errors)).toEqual(["gc.store: broken"]);
	});

	it("a parked attempt's first check keeps its cause only while it parks", async () => {
		const A = local("gc.a", { version: 1, params: {}, members: { n: int() } });
		const B = local("gc.b", { version: 1, params: {}, members: { n: int() } });
		let checked: (() => Promise<FailureCause | undefined>) | undefined;
		const a = {
			name: "@gc/a",
			facet: defineFacet((h) =>
				h.serve(A, (_, self) => {
					// The attempt itself: what a reload's report asks.
					const attempt = self as unknown as { readonly checked: Promise<FailureCause | undefined> };
					checked = () => attempt.checked;
					return { n: self.get(B, {}).n };
				}),
			),
		};
		const b = { name: "@gc/b", facet: defineFacet((h) => h.serve(B, () => ({ n: constant(1) }))) };
		const host = createHost({ onError: () => {} });
		await host.load([a], context);
		await flushed();
		expect((await checked!())?.kind).toBe("waiting");
		await host.reload([a, b], context);
		const ref = await host.get(A, {}, context);
		expect(ref.n.value).toBe(1);
		// Its park is over: the check keeps no cause (it would keep its error for the attempt's life).
		expect(await checked!()).toBeUndefined();
		ref.release();
		await host.close(context);
	});

	it("an error onError gets is the original, its stack (and its causes') made text: an app keeping it keeps no frames", async () => {
		const R = local("gc.routine", { version: 1, params: {}, members: { n: int() } });
		let thrown: Error | undefined;
		let code: WeakRef<object> | undefined;
		const { host, errors } = await loaded((h) =>
			h.serve(R, (_, self) => {
				self.onLive(async () => {
					const token = { t: 1 };
					code = new WeakRef(token);
					const fail = (): never => {
						thrown = new Error(`routine ${token.t}`, { cause: new Error("below") });
						throw thrown;
					};
					fail();
				});
				return { n: constant(1) };
			}),
		);
		const ref = await host.get(R, {}, context);
		await vi.waitFor(() => expect(errors.some(({ kind }) => kind === "routine_failed")).toBe(true));
		const report = errors.find(({ kind }) => kind === "routine_failed") as Extract<
			HostError,
			{ kind: "routine_failed" }
		>;
		expect(report.error).toBe(thrown);
		thrown = undefined;
		await expectCollected(code!);
		ref.release();
		await host.close(context);
	});

	for (const step of ["load", "reload"] as const) {
		it(`a ${step} report keeps an inert copy of a setup's error: the rejected facet's code is collected`, async () => {
			const host = createHost({ onError: () => {} });
			if (step === "reload") await host.load([], context);
			const { report, code } = await (async () => {
				const code = { generation: 0 };
				class SetupError extends Error {
					get generation(): number {
						return code.generation;
					}
				}
				const facet = defineFacet(() => {
					throw new SetupError("no setup", { cause: () => code.generation });
				});
				const report = await host[step]([{ name: "@gc/bad", facet }], context);
				return { report, code: new WeakRef(code) };
			})();
			await expectCollected(code);
			const { error } = report.failed[0]!;
			expect([report.failed.length, (error as Error).message, ((error as Error).cause as Error).message]).toEqual([
				1,
				'plugin "@gc/bad": no setup',
				"no setup",
			]);
			await host.close(context);
		});
	}

	/** An error whose enumerable `diagnostic` is a getter that throws: copying it must not run it. */
	function unreadable(): Error {
		return Object.defineProperty(new Error("setup failed"), "diagnostic", {
			enumerable: true,
			get() {
				throw new Error("resource closed");
			},
		});
	}

	it("a setup's error with a throwing accessor: the load reports it and loads the rest", async () => {
		const Good = local("gc.good", { version: 1, params: {}, members: { n: int() } });
		const host = createHost({ onError: () => {} });
		const report = await host.load(
			[
				{
					name: "@gc/bad",
					facet: defineFacet(() => {
						throw unreadable();
					}),
				},
				{ name: "@gc/good", facet: defineFacet((h) => h.serve(Good, () => ({ n: constant(1) }))) },
			],
			context,
		);
		expect((report.failed[0]!.error as Error).message).toMatch(/setup failed$/);
		expect((await host.get(Good, {}, context)).n.value).toBe(1);
		await host.close(context);
	});

	it("a factory's error with a throwing accessor: the activation fails broken and the load goes on", async () => {
		const Bad = local("gc.bad", { version: 1, params: {}, members: { n: int() } });
		const { host, errors } = await loaded((h) =>
			h.serve(Bad, () => {
				throw unreadable();
			}),
		);
		expect(failures(errors)).toEqual(["gc.bad: broken"]);
		await host.close(context);
	});

	it("a call failing with an aggregate whose entry is a getter that throws: the caller gets that aggregate", async () => {
		const Run = local("gc.aggregate", { version: 1, params: {}, members: { go: method() } });
		let runs = 0;
		const aggregate = new AggregateError([new Error("child")], "no result");
		Object.defineProperty(aggregate.errors, 0, {
			get() {
				runs++;
				throw new Error("resource closed");
			},
		});
		const { host } = await loaded((h) =>
			h.serve(Run, () => ({
				go: async () => {
					throw aggregate;
				},
			})),
		);
		const ref = await host.get(Run, {}, context);
		expect([await ref.go(context).catch((error: unknown) => error), runs]).toEqual([aggregate, 0]);
		ref.release();
		await host.close(context);
	});

	it("a derive throwing a value with no string form: its activation fails broken, nothing is left unhandled", async () => {
		const Odd = local("gc.odd", { version: 1, params: {}, members: { n: int() } });
		const { host, errors } = await loaded((h) =>
			h.serve(Odd, (_, self) => ({
				n: self.derive([], () => {
					throw Object.create(null);
				}),
			})),
		);
		expect(failures(errors)).toEqual(["gc.odd: broken"]);
		await host.close(context);
	});

	it("a plugin name given twice in a reload: the report keeps a copy, the retired generation is collected", async () => {
		const Same = local("gc.same", { version: 1, params: {}, members: { n: int() } });
		const host = createHost({ onError: () => {} });
		await host.load([], context);
		const { report, code } = await (async () => {
			const code = { generation: 0 };
			const plugin = {
				name: "@gc/same",
				facet: defineFacet((h) => h.serve(Same, () => ({ n: constant(code.generation) }))),
			};
			return { report: await host.reload([plugin, plugin], context), code: new WeakRef(code) };
		})();
		expect(report.failed.map(({ plugin }) => plugin)).toEqual(["@gc/same"]);
		await host.reload([], context);
		await expectCollected(code);
		await host.close(context);
	});

	it("a call's rejection is the error itself, its stack and its cause's made text: a caller keeping it keeps no frames", async () => {
		const Run = local("gc.run", { version: 1, params: {}, members: { run: method() } });
		const host = createHost({ onError: () => {} });
		const { error, code } = await (async () => {
			const code = { generation: 0 };
			const facet = defineFacet((h) =>
				h.serve(Run, () => ({
					run: async () => {
						throw new Error(`bad ${code.generation}`, { cause: new Error("why") });
					},
				})),
			);
			await host.load([{ name: "@gc/run", facet }], context);
			const ref = await host.get(Run, {}, context);
			const error = await ref.run(context).catch((thrown: unknown) => thrown);
			ref.release();
			return { error, code: new WeakRef(code) };
		})();
		await host.reload([], context);
		await expectCollected(code);
		expect((error as Error).message).toBe("bad 0");
		await host.close(context);
	});

	it("a factory's error 10,000 causes deep, looping through an aggregate: the load reports it and goes on", async () => {
		const Deep = local("gc.deep", { version: 1, params: {}, members: { n: int() } });
		const root = new Error("head");
		let deep = root;
		for (let i = 0; i < 10_000; i++) deep = new Error("wrapped", { cause: deep });
		root.cause = new AggregateError([root, deep], "both");
		const { host, errors } = await loaded((h) =>
			h.serve(Deep, () => {
				throw deep;
			}),
		);
		expect(failures(errors)).toEqual(["gc.deep: broken"]);
		await host.close(context);
	});
});
