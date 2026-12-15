import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { int, keyed, local, obj, remote } from "../../src/contracts/index.ts";
import { broken, ChordError } from "../../src/data/index.ts";
import { defineDocument } from "../../src/documents/index.ts";
import { createHost, defineFacet, type Host, type HostError, type Reference } from "../../src/host/index.ts";
import { ChordObject } from "../../src/host/object.ts";
import { defineRegistry } from "../../src/registries/index.ts";
import { constant } from "../../src/state/index.ts";
import {
	bindHold,
	expectCollected,
	failures,
	fakeTimers,
	flushed,
	loaded,
	Notes,
	rawParent,
	rejection,
	relayed,
	Server,
	Session,
	statesOf,
	type TestPrincipal,
	transported,
} from "../support.ts";
import { waitFor } from "../wait-for.ts";

const View = local("app.view", { version: 1, params: { id: int() }, members: { n: int() } });

describe("the dependency check", () => {
	it("breaks a dependent off a cycle with the cycle's error: it would wait on a ring that never heals", async () => {
		const Ping = local("app.ping", { version: 1, params: {}, members: { n: int() } });
		const Pong = local("app.pong", { version: 1, params: {}, members: { n: int() } });
		const { host, errors } = await loaded((h) => {
			h.serve(Ping, (_, self) => ({ n: self.get(Pong, {}).n }));
			h.serve(Pong, (_, self) => ({ n: self.get(Ping, {}).n }));
			h.serve(View, (_, self) => ({ n: self.get(Ping, {}).n }));
		});
		const view = host.hold(View, { id: 1 }, context);
		await flushed();
		expect(view.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "broken", error: { code: "invalid", reason: "cycle" } },
		});
		expect(failures(errors)).toContain("app.view(1): broken");
		view.release();
	});

	it("breaks a dependent whose dependency ended (gone): the request cannot come back", async () => {
		const errors: HostError[] = [];
		const client = createHost<TestPrincipal>({ onError: (error) => errors.push(error) });
		const peer = await rawParent(client);
		await client.load(
			[
				{
					name: "@test/view",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(View, (_, self) => ({ n: self.get(Notes, { session: "S1" }).count })),
					),
				},
			],
			context,
		);
		const view = client.hold(View, { id: 1 }, context);
		const { hold } = await peer.next("hold");
		const revoked = { code: "forbidden", reason: "revoked", message: "revoked" } as const;
		peer.send({ kind: "gone", hold, error: { kind: "chord", error: revoked } });
		await transported();
		expect(view.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken", error: revoked } });
		expect(failures(errors)).toEqual(["app.view(1): broken"]);
		view.release();
	});

	it("goes live once every dependency is: one parked on two, the second binding last", async () => {
		const client = createHost<TestPrincipal>({ onError: () => {} });
		const peer = await rawParent(client);
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(View, (_, self) => {
				const a = self.get(Notes, { session: "S1" }).count;
				const b = self.get(Notes, { session: "S2" }).count;
				return { n: self.derive([a, b], ([x, y]) => x + y) };
			}),
		);
		await client.load([{ name: "@test/view", facet }], context);
		const view = client.hold(View, { id: 1 }, context);
		const first = await peer.next("hold");
		const second = await peer.next("hold");
		bindHold(peer, first.hold, [{ text: "a" }]);
		await transported();
		expect(view.state.value).toEqual({ kind: "loading" });
		bindHold(peer, second.hold, [{ text: "b" }, { text: "c" }]);
		await transported();
		expect([view.state.value, view.n.value]).toEqual([{ kind: "live" }, 3]);
		view.release();
	});

	it("breaks a dependent whose dependency a relay's authorize refused: forbidden heals only by retry() (fix round 1, Fable)", async () => {
		const errors: HostError[] = [];
		const client = createHost<TestPrincipal>({ onError: (error) => errors.push(error) });
		const peer = await rawParent(client);
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(View, (_, self) => ({ n: self.get(Notes, { session: "S1" }).count })),
		);
		await client.load([{ name: "@test/view", facet }], context);
		const view = client.hold(View, { id: 1 }, context);
		const { hold } = await peer.next("hold");
		const forbidden = { code: "forbidden", message: "session|S1: not authorized" } as const;
		peer.send({ kind: "failed", hold, cause: { kind: "broken", error: { kind: "chord", error: forbidden } } });
		await transported();
		expect(view.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken", error: forbidden } });
		expect(failures(errors)).toEqual(["app.view(1): broken"]);
		view.release();
	});

	it("settles a waiting ring across hosts after one round: the root cause kept (fix round 1, Opus F1)", async () => {
		const A = remote("app.a", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int() },
		});
		const B = remote("app.b", {
			version: 1,
			params: {},
			hostAddress: () => Session({ id: "S1" }),
			state: { n: int() },
		});
		const X = local("app.x", { version: 1, params: {}, members: { n: int() } });
		const Kick = local("app.kick", { version: 1, params: {}, members: { n: int() } });
		const Front = local("app.front", { version: 1, params: {}, members: { n: int() } });
		const Back = local("app.back", { version: 1, params: {}, members: { n: int() } });
		const { workers } = await relayed({
			trusted: true,
			server: (h) => {
				// The server's host object starts the worker; its A and the worker's B then start in the same turns, so
				// the activation chains miss the ring (M§7's gap).
				h.serve(Kick, (_p, self) => ({ n: self.get(B, {}).n }));
				h.serve(A, (_p, _principal, self) => ({ n: self.get(B, {}).n }));
			},
			worker: (h) => {
				h.serve(Front, (_p, self) => ({ n: self.get(A, {}).n }));
				h.serve(Back, (_p, self) => ({ n: self.get(B, {}).n }));
				h.serve(B, (_p, _principal, self) => {
					const a = self.get(A, {});
					self.get(X, {});
					return { n: a.n };
				});
			},
		});
		await transported();
		const worker = workers.get("session|S1")!;
		const b = worker.hold(B, {}, context);
		for (let round = 0; round < 50; round++) await transported();
		const states = statesOf(await b.state.watch(context));
		for (let round = 0; round < 50; round++) await transported();
		expect(states).toEqual([]);
		expect(b.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "waiting", error: { message: expect.stringMatching(/: app\.x is not served here$/) } },
		});
		b.release();
	});
});

describe("parked_long (dependency model §7, audit A11)", () => {
	fakeTimers();
	const Missing = local("app.missing", { version: 1, params: {}, members: { n: int() } });

	it("is reported once after readyTimeout whatever the blocker: a missing local provider; nothing fails", async () => {
		const { host, errors } = await loaded((h) => h.serve(View, (_, self) => ({ n: self.get(Missing, {}).n })), {
			readyTimeout: 1_000,
		});
		const view = host.hold(View, { id: 1 }, context);
		await vi.advanceTimersByTimeAsync(999);
		expect(errors).toEqual([]);
		await vi.advanceTimersByTimeAsync(1);
		expect(errors).toEqual([
			{ kind: "parked_long", object: "app.view(1)", waitingFor: "app.missing", state: "failed", since: 0 },
		]);
		await vi.advanceTimersByTimeAsync(60_000);
		// Its unbound reference was reported too, after 5 s (`unbound_long`, unbound-clock.test.ts); no second parked_long.
		expect(errors.map(({ kind }) => kind)).toEqual(["parked_long", "unbound_long"]);
		expect(view.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
		view.release();
		await host.close(context);
	});

	it("names the first blocker in declaration order with its state; its clock runs from parking, with no link yet too", async () => {
		const errors: HostError[] = [];
		const client = createHost<TestPrincipal>({ readyTimeout: 1_000, onError: (error) => errors.push(error) });
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(View, (_, self) => ({
				n: self.derive([self.get(Notes, { session: "S1" }).count, self.get(Missing, {}).n], ([a, b]) => a + b),
			})),
		);
		await client.load([{ name: "@test/view", facet }], context);
		const view = client.hold(View, { id: 1 }, context);
		await vi.advanceTimersByTimeAsync(1_000);
		// The remote one comes first (no link holds it yet), though the attempt shows the failed one.
		expect(errors).toEqual([
			{ kind: "parked_long", object: "app.view(1)", waitingFor: "app.notes(S1)", state: "loading", since: 0 },
		]);
		expect(view.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
		view.release();
		await client.close(context);
	});

	it("keeps declaration order across registries and references: the parked cause and the report name the first (Astra)", async () => {
		const Registry = defineRegistry<number, number>("app.missing-registry", { version: 1 });
		const { host, errors } = await loaded(
			(h) =>
				h.serve(View, (_, self) => {
					self.registry(Registry);
					return { n: self.get(Missing, {}).n };
				}),
			{ readyTimeout: 1_000 },
		);
		const view = host.hold(View, { id: 1 }, context);
		await flushed();
		expect(view.state.value).toMatchObject({
			kind: "failed",
			cause: {
				kind: "waiting",
				error: { message: expect.stringMatching(/^waiting for registry app\.missing-registry: /) },
			},
		});
		await vi.advanceTimersByTimeAsync(1_000);
		expect(errors).toEqual([
			{
				kind: "parked_long",
				object: "app.view(1)",
				waitingFor: "registry app.missing-registry",
				state: "failed",
				since: 0,
			},
		]);
		view.release();
		await host.close(context);
	});

	it("names a reference whose pinned key still loads: the episode's clock includes the load (Sol)", async () => {
		const Rows = defineDocument("rows", {
			version: 1,
			keyed: true,
			schema: obj({ n: int() }),
			initial: () => ({ n: 0 }),
		});
		const Keys = local("app.keys", { version: 1, params: {}, members: { rows: keyed(obj({ n: int() })) } });
		const gate = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		const pinKey = ChordObject.prototype.pinKey;
		const held = vi.spyOn(ChordObject.prototype, "pinKey").mockImplementation(async function (
			this: ChordObject,
			member,
			key,
			version,
			pinContext,
		) {
			entered.resolve();
			await gate.promise;
			return pinKey.call(this, member, key, version, pinContext);
		});
		try {
			const { host, errors } = await loaded(
				(h) => {
					h.serve(Keys, (_, self) => ({ rows: self.document(Rows) }));
					h.serve(View, (_, self) => {
						const row = self.get(Keys, {}).rows.at("a");
						return { n: self.derive([row], ([value]) => value.n) };
					});
				},
				{ readyTimeout: 1_000 },
			);
			const view = host.hold(View, { id: 1 }, context);
			await entered.promise;
			await vi.advanceTimersByTimeAsync(1_000);
			expect(errors).toEqual([
				{ kind: "parked_long", object: "app.view(1)", waitingFor: "app.keys", state: "loading", since: 0 },
			]);
			gate.resolve();
			await waitFor(() => expect(view.state.value).toEqual({ kind: "live" }));
			view.release();
			await host.close(context);
		} finally {
			gate.resolve();
			held.mockRestore();
		}
	});

	it("reports a ring across hosts whose member there waits on a failed dependency (it shows failed here)", async () => {
		const errors: HostError[] = [];
		const client = createHost<TestPrincipal>({ readyTimeout: 1_000, onError: (error) => errors.push(error) });
		const peer = await rawParent(client);
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(View, (_, self) => ({ n: self.get(Notes, { session: "S1" }).count })),
		);
		await client.load([{ name: "@test/view", facet }], context);
		const view = client.hold(View, { id: 1 }, context);
		const { hold } = await peer.next("hold");
		// The provider's object is parked there on a failed dependency (the ring's member back to this host waits too).
		const error = {
			kind: "chord",
			error: { code: "unavailable", message: "waiting for app.c: not served" },
		} as const;
		peer.send({ kind: "failed", hold, cause: { kind: "waiting", error } });
		await vi.advanceTimersByTimeAsync(1_000);
		expect(errors).toEqual([
			{ kind: "parked_long", object: "app.view(1)", waitingFor: "app.notes(S1)", state: "failed", since: 0 },
		]);
		expect(view.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
		view.release();
		await client.close(context);
	});

	it("is reported once per parking episode: again for an attempt that parks after leaving parking", async () => {
		const { host, errors } = await loaded((h) => h.serve(View, (_, self) => ({ n: self.get(Missing, {}).n })), {
			readyTimeout: 1_000,
		});
		const view = host.hold(View, { id: 1 }, context);
		await vi.advanceTimersByTimeAsync(4_000);
		expect(errors.map(({ kind }) => kind)).toEqual(["parked_long"]);
		// A reload of its plugin replaces the parked attempt: a new episode, its clock from its own parking.
		const changed = defineFacet((h) => h.serve(View, (_, self) => ({ n: self.get(Missing, {}).n })));
		await host.reload([{ name: "@test/app", facet: changed }], context);
		await vi.advanceTimersByTimeAsync(999);
		expect(errors).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(errors[1]).toEqual({
			kind: "parked_long",
			object: "app.view(1)",
			waitingFor: "app.missing",
			state: "failed",
			since: 4_000,
		});
		view.release();
		await host.close(context);
	});

	it("is not reported for an attempt that leaves parking within readyTimeout: its timer stops", async () => {
		const errors: HostError[] = [];
		const client = createHost<TestPrincipal>({ readyTimeout: 1_000, onError: (error) => errors.push(error) });
		const peer = await rawParent(client);
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(View, (_, self) => ({ n: self.get(Notes, { session: "S1" }).count })),
		);
		await client.load([{ name: "@test/view", facet }], context);
		const view = client.hold(View, { id: 1 }, context);
		const { hold } = await peer.next("hold");
		await vi.advanceTimersByTimeAsync(500);
		bindHold(peer, hold, [{ text: "a" }]);
		await vi.advanceTimersByTimeAsync(5_000);
		expect(view.state.value).toEqual({ kind: "live" });
		expect(errors).toEqual([]);
		view.release();
		await client.close(context);
	});
});

describe("a getter of a parked object (fix round 1, Astra 6)", () => {
	it("rejects with the last parked cause after its dependency fell back to loading, the newest of several", async () => {
		const host = createHost<TestPrincipal>({ onError: () => {} });
		const peer = await rawParent(host);
		await host.load(
			[
				{
					name: "@test/view",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(View, (_, self) => ({ n: self.get(Notes, { session: "S1" }).count })),
					),
				},
			],
			context,
		);
		const pending = rejection(host.get(View, { id: 1 }, context, { readyTimeout: 80 }));
		const { hold } = await peer.next("hold");
		for (const message of ["first absence", "specific provider absence"]) {
			const error = { kind: "chord", error: { code: "unavailable", message } } as const;
			peer.send({ kind: "failed", hold, cause: { kind: "waiting", error } });
			await transported();
		}
		peer.send({ kind: "loading", hold });
		await transported();
		expect(await pending).toMatchObject({
			code: "unavailable",
			message: "waiting for app.notes(S1): specific provider absence",
		});
		await host.close(context);
	});
});

describe("a denied dependency (slice 14 §2.2)", () => {
	/** A client whose `View` declares a remote `Notes`, and the raw parent that answers its hold. */
	async function viewOverParent(readyTimeout?: number) {
		const errors: HostError[] = [];
		const host = createHost<TestPrincipal>({ readyTimeout, onError: (error) => errors.push(error) });
		const peer = await rawParent(host);
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(View, (_, self) => ({ n: self.get(Notes, { session: "S1" }).count })),
		);
		await host.load([{ name: "@test/view", facet }], context);
		return { host, peer, errors };
	}

	const denial = { kind: "chord", error: { code: "forbidden", message: "no access" } } as const;

	it("parks its dependent showing the denial, not broken as an authority refusal: it goes on with the next bound", async () => {
		const { host, peer, errors } = await viewOverParent();
		const view = host.hold(View, { id: 1 }, context);
		const { hold } = await peer.next("hold");
		peer.send({ kind: "failed", hold, cause: { kind: "denied", error: denial } });
		await transported();
		expect(view.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "denied", error: { code: "forbidden", message: "no access" } },
			retryAt: undefined,
		});
		// The same refusal as `broken` (a route's `authorize`) never heals: the difference is the cause's kind.
		expect(failures(errors)).toEqual([]);
		bindHold(peer, hold);
		await transported();
		expect([view.state.value.kind, view.n.value]).toEqual(["live", 0]);
		await host.close(context);
	});

	describe("with timers", () => {
		fakeTimers();

		it("is no parked_long report, however long it stays denied", async () => {
			const { host, peer, errors } = await viewOverParent(50);
			const view = host.hold(View, { id: 1 }, context);
			await vi.advanceTimersByTimeAsync(1);
			const { hold } = await peer.next("hold");
			peer.send({ kind: "failed", hold, cause: { kind: "denied", error: denial } });
			await vi.advanceTimersByTimeAsync(500);
			expect(view.state.value).toMatchObject({ kind: "failed", cause: { kind: "denied" } });
			expect(errors.map(({ kind }) => kind)).toEqual([]);
			await host.close(context);
		});
	});
});

// The third review of the hot-path pass (Astra, 2026-11-26): pinKeys names a key's reference by the label it had
// when the load started, read once (plugin code may release the reference meanwhile).
describe("the keys a factory pinned", () => {
	it("a failing first load is named by its target as it started, though initial() released the reference", async () => {
		const Keys = local("app.keys", {
			version: 1,
			params: { id: int() },
			members: { rows: keyed(obj({ n: int() })) },
		});
		const View = local("app.view", { version: 1, params: { id: int() }, members: { n: int() } });
		let release: (() => void) | undefined;
		const Rows = defineDocument("rows", {
			version: 1,
			keyed: true,
			schema: obj({ n: int() }),
			initial: () => {
				if (release !== undefined) {
					const once = release;
					release = undefined;
					once();
					throw new Error("load failed");
				}
				return { n: 0 };
			},
		});
		const { host } = await loaded((h) => {
			h.serve(Keys, (_, self) => ({ rows: self.document(Rows) }));
			h.serve(View, (_, self) => {
				const reference = self.get(Keys, { id: 17 });
				release = () => reference.release();
				const at = reference.rows.at("a");
				return { n: self.derive([at], ([row]) => row.n) };
			});
		});
		try {
			const kept = await host.get(Keys, { id: 17 }, context);
			const view = host.hold(View, { id: 1 }, context);
			const trace = statesOf(await view.state.watch(context));
			await flushed();
			expect(trace).toContainEqual(expect.stringContaining("waiting for app.keys(17):"));
			kept.release();
			view.release();
		} finally {
			await host.close(context);
		}
	});
});

describe("what a parked attempt keeps of its blocker (hot swap)", () => {
	const Source = defineRegistry<boolean, boolean>("gc.source", { version: 1 });
	const Reader = local("gc.reader", { version: 1, params: {}, members: {} });
	const reader = {
		name: "@gc/reader",
		facet: defineFacet((h) =>
			h.serve(Reader, (_, self) => {
				self.registry(Source);
				return {};
			}),
		),
	};

	/** What a failing `compose` throws: an error of its generation's own class, or a ChordError with a function cause. */
	type Thrown = "class" | "cause";

	/**
	 * Generation `generation` of `@gc/provider`, whose `compose` throws `thrown` with the same message every time, keeping
	 * that generation's code (its class's method, or the function cause, closes over it); a weak reference to that code.
	 */
	function failing(generation: number, thrown: Thrown) {
		const code = { generation };
		class ProviderError extends Error {
			generation(): number {
				return code.generation;
			}
		}
		const raise = (): Error =>
			thrown === "class"
				? new ProviderError("no source", { cause: new ProviderError("below") })
				: new ChordError({ code: "unavailable", message: "no source" }, { cause: () => code.generation });
		const facet = defineFacet((h) =>
			h.serve(Source, {
				compose: () => {
					throw raise();
				},
			}),
		);
		return { plugin: { name: "@gc/provider", facet }, code: new WeakRef(code) };
	}

	const healed = {
		name: "@gc/provider",
		facet: defineFacet((h) => h.serve(Source, { compose: () => true })),
	};

	/**
	 * Reloads `@gc/provider` generation after generation (`from` to 4), each failing alike: the reader stays parked
	 * (`message`), and every generation before the current one is collected meanwhile, `kept` (earlier ones) included.
	 */
	async function parkedAcross(
		host: Host,
		ref: Reference<typeof Reader>,
		from: number,
		thrown: Thrown,
		message: string,
		kept: readonly WeakRef<object>[],
	): Promise<void> {
		const codes = [...kept];
		for (let generation = from; generation <= 4; generation++) {
			codes.push(
				await (async () => {
					const { plugin, code } = failing(generation, thrown);
					await host.reload([reader, plugin], context);
					return code;
				})(),
			);
			await flushed();
			expect(ref.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting", error: { message } } });
			await expectCollected(...codes.slice(0, -1));
		}
		await host.reload([reader, healed], context);
		await waitFor(() => expect(ref.state.value.kind).toBe("live"));
		await expectCollected(...codes);
	}

	it("a registry undeclared when it parked, then failing alike provider after provider", async () => {
		const host = createHost({ onError: () => {} });
		await host.load([reader], context);
		const ref = host.hold(Reader, {}, context);
		await flushed();
		expect(ref.state.value.kind).toBe("failed");
		const message = "waiting for registry gc.source: registry gc.source: no source";
		await parkedAcross(host, ref, 1, "class", message, []);
		ref.release();
		await host.close(context);
	});

	it("a registry failing at its first check (the check's cause), then failing alike after every reload", async () => {
		const host = createHost({ onError: () => {} });
		const first = await (async () => {
			const { plugin, code } = failing(0, "cause");
			await host.load([reader, plugin], context);
			return code;
		})();
		const ref = host.hold(Reader, {}, context);
		await flushed();
		await parkedAcross(host, ref, 1, "cause", "waiting for registry gc.source: no source", [first]);
		ref.release();
		await host.close(context);
	});

	it("an object failing alike in every generation of its plugin: its dependent keeps none of them", async () => {
		const Failing = local("gc.failing", { version: 1, params: {}, members: { n: int() } });
		const Dependent = local("gc.dependent", { version: 1, params: {}, members: { n: int() } });
		const dependent = {
			name: "@gc/dependent",
			facet: defineFacet((h) => h.serve(Dependent, (_, self) => ({ n: self.get(Failing, {}).n }))),
		};
		const generation = (n: number) => {
			const code = { n };
			class StoreError extends Error {
				generation(): number {
					return code.n;
				}
			}
			// Its open fails (a factory that throws would fail the reload's staging and keep the old code).
			const facet = defineFacet((h) =>
				h.serve(Failing, (_, self) => {
					self.open(
						async () => {
							throw broken(new StoreError("no store"));
						},
						() => {},
					);
					return { n: constant(1) };
				}),
			);
			return { plugin: { name: "@gc/failing", facet }, code: new WeakRef(code) };
		};
		const host = createHost({ onError: () => {} });
		const codes: WeakRef<object>[] = [];
		const ref = await (async () => {
			const first = generation(0);
			codes.push(first.code);
			await host.load([dependent, first.plugin], context);
			return host.hold(Dependent, {}, context);
		})();
		await flushed();
		for (let n = 1; n <= 3; n++) {
			codes.push(
				await (async () => {
					const next = generation(n);
					await host.reload([dependent, next.plugin], context);
					return next.code;
				})(),
			);
			await flushed();
			expect(ref.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { message: "waiting for gc.failing: gc.failing: no store" } },
			});
			await expectCollected(...codes.slice(0, -1));
		}
		ref.release();
		await host.close(context);
	});
});
