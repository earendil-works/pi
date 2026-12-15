import { describe, expect, it, vi } from "vitest";
import { type Context, BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import {
	arr,
	bool,
	evolve,
	hostKind,
	int,
	keyed,
	listOf,
	local,
	method,
	num,
	obj,
	remote,
	str,
	whileFollowed,
} from "../../src/contracts/index.ts";
import { broken, ChordError } from "../../src/data/index.ts";
import type * as Delta from "../../src/delta/index.ts";
import { decoder } from "../../src/delta/index.ts";
import { defineDocument } from "../../src/documents/index.ts";
import {
	allow,
	type Ctx,
	createHost,
	defineFacet,
	type FacetHost,
	type Host,
	type Reference,
	type Self,
} from "../../src/host/index.ts";
import type { ChordHost } from "../../src/host/internal.ts";
import { ChordObject } from "../../src/host/object.ts";
import { defineJob } from "../../src/jobs/index.ts";
import { type Link, memoryLinkPair } from "../../src/link/index.ts";
import { binaryCodec, jsonPart, type Message } from "../../src/link/internal.ts";
import { defineRegistry } from "../../src/registries/index.ts";
import { Hold } from "../../src/remote/hold.ts";
import { constant, type Writable } from "../../src/state/index.ts";
import { Board, followedWorld, Store, serveFollowed } from "../host/fixtures/followed.ts";
import {
	changesOf,
	delivered,
	expectCollected,
	failLive,
	fakeTimers,
	flushed,
	forEachCodec,
	instancesOf,
	linked,
	PlacedNotes,
	partValue,
	RawPeer,
	rawLinked,
	rejection,
	relayed,
	SERVER_ADDRESS,
	Server,
	Session,
	serveNotes,
	statesOf,
	type TestPrincipal,
	testCodec,
	transported,
	until,
	valuesOf,
	wireNames,
} from "../support.ts";
import { waitFor } from "../wait-for.ts";

/** Every Delta encoder made while this file runs, weakly: the holds' member encoders among them. */
const encoders = vi.hoisted(() => [] as WeakRef<object>[]);

vi.mock("../../src/delta/index.ts", async (importOriginal) => {
	const original = await importOriginal<typeof Delta>();
	return {
		...original,
		encoder: () => {
			const made = original.encoder();
			encoders.push(new WeakRef(made));
			return made;
		},
	};
});

/** Every hold started while this file runs, weakly. */
const holds = instancesOf(Hold, "start");

const N = defineDocument("n", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });

/** `half` throws once `n` is 2: a member failing after the object is live (W1). */
const Halves = remote("app.halves", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { n: obj({ n: int() }), half: int() },
	methods: { set: method(int()), wait: method() },
});

/** The wire's indexes of `Halves`. */
const HALVES = wireNames(Halves);

/** A server serving `Halves` and a raw peer; `set` writes `n` through hold 0, the object of the link's principal. */
async function halves() {
	const linked = await rawLinked((h) =>
		h.serve(Halves, (_, _principal, self) => {
			const n = self.document(N);
			return {
				n,
				half: self.derive([n], ([{ n }]) => {
					if (n === 2) throw new Error("half threw");
					return n / 2;
				}),
				set: async (value, ctx) => {
					await n.change((draft) => {
						draft.n = value;
					}, ctx);
					return null;
				},
				wait: (ctx) => new Promise((resolve) => ctx.abortSignal?.addEventListener("abort", () => resolve(null))),
			};
		}),
	);
	let calls = 0;
	const set = async (value: number) => {
		const call = calls++;
		linked.peer.send({ kind: "call", call, hold: 0, method: HALVES.methods.set!, args: jsonPart(value) });
		expect((await linked.peer.next("result")).call).toBe(call);
	};
	return { ...linked, set };
}

function hold(peer: RawPeer, id: number, Type: { name: string; version: number; fingerprint: string }) {
	const { name: type, version, fingerprint } = Type;
	peer.send({ kind: "hold", hold: id, type, version, fingerprint, params: "{}", address: SERVER_ADDRESS });
}

/** The provider object behind a hold, reached through the host's own lookup (to end it by hand). */
function providerObject(server: unknown) {
	const host = server as ChordHost<TestPrincipal>;
	const { name: type, version, fingerprint } = Halves;
	const request = { type, version, fingerprint, params: "{}", address: SERVER_ADDRESS };
	const served = host.serving(request, {}, { kind: "owner" }, context);
	if (served.kind !== "object") throw new Error("Halves is served here");
	return served.object;
}

/** A remote type whose activation never completes: its open waits for its abort. */
const Pending = remote("app.pending", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { n: int() },
});

function servePending(h: Parameters<Parameters<typeof rawLinked>[0]>[0]) {
	h.serve(Pending, (_, _principal, self) => {
		self.open(
			(ctx) => new Promise((resolve) => ctx.abortSignal?.addEventListener("abort", resolve)),
			() => {},
		);
		return { n: constant(1) };
	});
}

forEachCodec(() => {
	describe("the parts of a hold", () => {
		it("are its members, each with its own encoder: the snapshot by member, then the changed members' ops", async () => {
			const { peer, set } = await halves();
			hold(peer, 0, Halves);
			expect(HALVES.named((await peer.next("bound")).holds[0]!.members)).toEqual({ n: { n: 0 }, half: 0 });
			await set(1);
			const first = HALVES.named((await peer.next("state")).holds[0]!.members);
			expect(first).toEqual({ n: [["s", ["n"], 1]], half: [["r", 0.5]] });
			await set(4);
			// The member's encoder interns a path on its second use.
			const n = decoder();
			n.decode(first.n as unknown[]);
			const second = HALVES.named((await peer.next("state")).holds[0]!.members);
			expect(n.decode(second.n as unknown[])).toEqual([["s", ["n"], 4]]);
		});
	});

	describe("failed members", () => {
		it("are listed in the header of the state that carries the failure, never in its part; they recover in the same hold", async () => {
			const { peer, set } = await halves();
			hold(peer, 0, Halves);
			hold(peer, 1, Halves);
			// Both bind when the object goes live, in one turn: one `bound` answers both.
			expect((await peer.next("bound")).holds.map(({ hold }) => hold)).toEqual([0, 1]);
			await set(2);
			const state = await peer.next("state");
			const failed = [
				{ member: HALVES.state.half!, error: { kind: "plugin", code: "internal", message: "half threw" } },
			];
			// Race 12: each hold's entry carries its healthy members' ops and the failure.
			expect(state.holds.map(({ hold, failed }) => ({ hold, failed }))).toEqual([
				{ hold: 0, failed },
				{ hold: 1, failed },
			]);
			for (const entry of state.holds) expect(HALVES.named(entry.members)).toEqual({ n: [["s", ["n"], 2]] });
			await set(3);
			const next = await peer.next("state");
			expect(next.holds.map(({ hold, failed }) => ({ hold, failed }))).toEqual([
				{ hold: 0, failed: [] },
				{ hold: 1, failed: [] },
			]);
			// The derive healed: its next value replaces the root.
			expect(HALVES.named(next.holds[0]!.members).half).toEqual([["r", 1.5]]);
		});

		it("reach a client's watch over the link as one failure call, then the healed value: the watch stays open", async () => {
			const { server, client } = await linked((h) =>
				h.serve(Halves, (_, _principal, self) => {
					const n = self.document(N);
					return {
						n,
						half: self.derive([n], ([{ n }]) => {
							if (n === 2) throw new Error("half threw");
							return n / 2;
						}),
						set: async (value, ctx) => {
							await n.change((draft) => {
								draft.n = value;
							}, ctx);
							return null;
						},
						wait: async () => null,
					};
				}),
			);
			const halves = await client.get(Halves, {}, context);
			const calls = changesOf(await halves.half.watch(context));
			await halves.set(2, context);
			await transported();
			expect(calls).toEqual([{ kind: "failed", error: expect.objectContaining({ message: "half threw" }) }]);
			await halves.set(6, context);
			await transported();
			expect(halves.half.value).toBe(3);
			expect(calls.at(-1)).toEqual({ kind: "value", value: 3, ops: [["r", 3]], retired: false });
			await client.close(context);
			await server.close(context);
		});

		it("are listed in bound for a hold made after the failure", async () => {
			const { peer, set } = await halves();
			hold(peer, 0, Halves);
			await peer.next("bound");
			await set(2);
			await peer.next("state");
			hold(peer, 1, Halves);
			const [bound] = (await peer.next("bound")).holds;
			expect(bound!.failed).toEqual([
				{ member: HALVES.state.half!, error: { kind: "plugin", code: "internal", message: "half threw" } },
			]);
			expect(HALVES.named(bound!.members)).toEqual({ n: { n: 2 } });
			// Followed though it failed at the snapshot: it recovers in this hold.
			await set(4);
			const next = await peer.next("state");
			expect(HALVES.named(next.holds.find(({ hold }) => hold === 1)!.members).half).toEqual([["r", 2]]);
		});
	});

	describe("transient failures", () => {
		// Timers stand still: the failed object's backoff window does not end while the test runs.
		fakeTimers();

		it("a new hold of an object failed transiently is sent the failure at once", async () => {
			const Flaky = remote("app.flaky", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { n: int() },
			});
			const { peer } = await rawLinked((h) =>
				h.serve(Flaky, (_, _principal, self) => {
					self.open(
						async () => {
							throw new Error("offline");
						},
						() => {},
					);
					return { n: constant(1) };
				}),
			);
			hold(peer, 0, Flaky);
			const cause = {
				kind: "transient",
				error: { kind: "chord", error: { code: "unavailable", message: "app.flaky: offline" } },
			};
			expect(await peer.next("failed")).toMatchObject({ hold: 0, cause });
			hold(peer, 1, Flaky);
			// The object stays failed for its backoff window (1 s); the new hold does not wait for the next attempt.
			expect(await peer.next("failed")).toMatchObject({ hold: 1, cause });
		});
	});

	// A hold whose object ends sends `gone` and nothing for its pending calls (race 4): through revocation, the path
	// that ends a held object (`host/revocation.test.ts`, "aborts running calls").

	describe("GC", () => {
		it("a closed link retained by the test keeps no hold, encoder or object", async () => {
			const { server, refs, link } = await (async () => {
				const { server } = await halves();
				const [a, b] = memoryLinkPair();
				server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
				const peer = new RawPeer(b);
				const [held, made] = [holds.length, encoders.length];
				hold(peer, 0, Halves);
				await peer.next("bound");
				// A member's encoder is made by its first change: none at the binding.
				expect(encoders.length - made).toBe(0);
				peer.send({ kind: "call", call: 0, hold: 0, method: HALVES.methods.set!, args: jsonPart(4) });
				await peer.next("state");
				const refs: WeakRef<object>[] = [new WeakRef(providerObject(server)), ...holds.slice(held)];
				refs.push(...encoders.slice(made));
				expect(refs).toHaveLength(4);
				peer.close();
				await transported();
				return { server, refs, link: a };
			})();
			await expectCollected(...refs);
			expect([server, link]).toBeDefined();
		});

		it("a released pending hold is kept neither by its object, still activating for another hold, nor by its waits", async () => {
			const { server, peer, refs } = await (async () => {
				const { server, peer } = await rawLinked((h) => servePending(h));
				hold(peer, 0, Pending);
				await transported();
				const held = holds.length;
				hold(peer, 1, Pending);
				await transported();
				const refs = holds.slice(held);
				expect(refs).toHaveLength(1);
				peer.send({ kind: "release", hold: 1 });
				await transported();
				return { server, peer, refs };
			})();
			await expectCollected(...refs);
			expect([server, peer]).toBeDefined();
		});

		it("a pending activation on a closed link keeps no hold", async () => {
			const { server, link, refs } = await (async () => {
				const { server } = await rawLinked((h) => servePending(h));
				const [a, b] = memoryLinkPair();
				server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
				const peer = new RawPeer(b);
				const held = holds.length;
				hold(peer, 0, Pending);
				await transported();
				const refs = holds.slice(held);
				peer.close();
				await transported();
				return { server, link: a, refs };
			})();
			await expectCollected(...refs);
			expect([server, link]).toBeDefined();
		});

		it("a hold released while waiting for load is not kept by the wait", async () => {
			const Slow = local("app.slow", { version: 1, params: {}, members: { n: int() } });
			const { server, refs } = await (async () => {
				const server = createHost<TestPrincipal>({
					address: Server(),
					principal: { kind: "server" },
					readyTimeout: 2_000,
					onError: () => {},
				});
				const facet = defineFacet<TestPrincipal>((h) => {
					servePending(h);
					// A host-lifetime object whose open never resolves: `load` waits for it (until its readyTimeout).
					h.serve(Slow, (_, self) => {
						self.open(
							() => new Promise(() => {}),
							() => {},
						);
						return { n: constant(1) };
					});
				});
				void server.load([{ name: "@test/app", facet }], context);
				const [a, b] = memoryLinkPair();
				server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
				const peer = new RawPeer(b);
				const held = holds.length;
				hold(peer, 0, Pending);
				await transported();
				peer.send({ kind: "release", hold: 0 });
				await transported();
				return { server, refs: holds.slice(held) };
			})();
			expect(refs).toHaveLength(1);
			await expectCollected(...refs);
			expect(server).toBeDefined();
		});
	});
});

/** A remote type whose open throws `offline` (broken when `failing.broken`) while `failing.left` is above 0. */
const Flaky = remote("app.flaky", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { n: int() },
});

function serveFlaky(h: Parameters<Parameters<typeof rawLinked>[0]>[0], failing: { left: number; broken: boolean }) {
	h.serve(Flaky, (_, _principal, self) => {
		self.open(
			async () => {
				if (failing.left-- <= 0) return;
				throw failing.broken ? broken(new Error("offline")) : new Error("offline");
			},
			() => {},
		);
		return { n: constant(1) };
	});
}

/** A second raw peer on `server`, stamped with the same principal as `rawLinked`'s: it holds the same objects. */
function secondPeer(server: Host<TestPrincipal>): RawPeer {
	const [a, b] = memoryLinkPair();
	server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
	return new RawPeer(b);
}

const offline = { code: "unavailable", message: "app.flaky: offline" };

forEachCodec(() => {
	describe("notices of a failed object", () => {
		fakeTimers();

		it("its holds get failed with the rest of its window, loading for each attempt, then bound (race 6)", async () => {
			const { peer } = await rawLinked((h) => serveFlaky(h, { left: 2, broken: false }));
			hold(peer, 0, Flaky);
			expect(await peer.next("failed")).toEqual({
				kind: "failed",
				hold: 0,
				cause: { kind: "transient", error: { kind: "chord", error: offline } },
				retryIn: 1_000,
			});
			await vi.advanceTimersByTimeAsync(600);
			hold(peer, 1, Flaky);
			expect(await peer.next("failed")).toMatchObject({ hold: 1, retryIn: 400 });
			await vi.advanceTimersByTimeAsync(400);
			await transported();
			expect(peer.kinds()).toEqual(["hello", "loading", "loading", "failed", "failed"]);
			expect((await peer.next("failed")).retryIn).toBe(2_000);
			await vi.advanceTimersByTimeAsync(2_000);
			// The attempt that goes live binds both holds in one turn: their first `bound`, one message.
			expect((await peer.next("bound")).holds.map(({ hold }) => hold)).toEqual([0, 1]);
			expect(peer.kinds()).toEqual(["hello", "loading", "loading", "failed", "loading", "loading"]);
		});

		it("a retry from one consumer renews a broken object for every holder: loading, then bound (races 12, 13)", async () => {
			const failing = { left: 1, broken: true };
			const { server, peer } = await rawLinked((h) => serveFlaky(h, failing));
			const other = secondPeer(server);
			hold(peer, 0, Flaky);
			hold(other, 0, Flaky);
			const broken = {
				kind: "failed",
				hold: 0,
				cause: { kind: "broken", error: { kind: "chord", error: offline } },
			};
			expect([await peer.next("failed"), await other.next("failed")]).toEqual([broken, broken]);
			peer.send({ kind: "retry", hold: 0, hops: 16 });
			for (const consumer of [peer, other]) {
				expect(await consumer.next("loading")).toEqual({ kind: "loading", hold: 0 });
				expect((await consumer.next("bound")).holds[0]).toMatchObject({ hold: 0 });
			}
		});

		it("a retry skips a transient failure's window for every holder (race 12)", async () => {
			const { server, peer } = await rawLinked((h) => serveFlaky(h, { left: 1, broken: false }));
			const other = secondPeer(server);
			hold(peer, 0, Flaky);
			await peer.next("failed");
			hold(other, 0, Flaky);
			await other.next("failed");
			other.send({ kind: "retry", hold: 0, hops: 16 });
			for (const consumer of [peer, other]) {
				await consumer.next("loading");
				await consumer.next("bound");
			}
		});

		it("a retry of a live or an unknown hold does nothing", async () => {
			const { peer } = await rawLinked((h) => serveFlaky(h, { left: 0, broken: false }));
			hold(peer, 0, Flaky);
			await peer.next("bound");
			peer.send({ kind: "retry", hold: 0, hops: 16 });
			peer.send({ kind: "retry", hold: 9, hops: 16 });
			await transported();
			expect([peer.kinds(), peer.closed]).toEqual([["hello"], false]);
		});
	});

	describe("holds that bind to nothing yet (dependency model §1, §3)", () => {
		const Absent = { name: "app.absent", version: 1, fingerprint: "0123456789abcdef" };

		it("a refused hold waits failed { waiting }, counted; a retry re-runs its start (loading, failed); its link's close drops it", async () => {
			const { server, peer } = await rawLinked(() => {});
			hold(peer, 0, Absent);
			const failed = await peer.next("failed");
			expect(failed).toMatchObject({ hold: 0, cause: { kind: "waiting" } });
			expect(failed.retryIn).toBeUndefined();
			expect(server.activity.value.references).toBe(1);
			expect(server.references(Halves).value).toEqual([]);
			peer.send({ kind: "retry", hold: 0, hops: 16 });
			expect(await peer.next("loading")).toEqual({ kind: "loading", hold: 0 });
			expect(await peer.next("failed")).toMatchObject({ hold: 0, cause: { kind: "waiting" } });
			peer.close();
			await transported();
			expect(server.activity.value.references).toBe(0);
		});

		it("a hold on an object parked on a failed dependency is told each new cause, then loading, then bound", async () => {
			const Core = local("app.core", { version: 1, params: {}, members: { n: int() } });
			let cores = 0;
			const { peer } = await rawLinked((h) => {
				h.serve(Core, () => {
					if (++cores < 3) throw new Error(`bug ${cores}`);
					return { n: constant(cores) };
				});
				h.serve(Halves, (_, _principal, self) => {
					const core = self.get(Core, {});
					const n = self.document(N);
					return {
						n,
						half: self.derive([core.n], ([c]) => c),
						set: async () => null,
						wait: async () => null,
					};
				});
			});
			hold(peer, 0, Halves);
			const waiting = (message: string) => ({
				kind: "failed",
				hold: 0,
				cause: { kind: "waiting", error: { kind: "chord", error: { code: "unavailable", message } } },
			});
			// The core failed at load (its first outcome): the parked object names it at once.
			expect(await peer.next("failed")).toEqual(waiting("waiting for app.core: app.core: bug 1"));
			// A retry passes on through the parked object to its broken dependency (one host's retry operation).
			// (Its new attempt failed within the batch of changes the parked object checks once: no loading between.)
			peer.send({ kind: "retry", hold: 0, hops: 16 });
			expect(await peer.next("failed")).toEqual(waiting("waiting for app.core: app.core: bug 2"));
			peer.send({ kind: "retry", hold: 0, hops: 16 });
			await peer.next("loading");
			expect((await peer.next("bound")).holds[0]).toMatchObject({ hold: 0 });
		});
	});

	describe("a reconnecting consumer", () => {
		const Tally = remote("app.tally", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: obj({ n: int() }) },
			methods: { bump: method() },
		});
		const Fresh = remote("app.fresh", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: obj({ n: int() }) },
			methods: { bump: method() },
		});

		/** A server serving `Tally` (lingering a minute) and `Fresh` (not lingering, its native's close waits for `closing`). */
		async function served(closing: Promise<void>) {
			const serve = (self: Self) => {
				const doc = self.document(N);
				return {
					n: doc,
					bump: async (ctx: Context) => {
						await doc.change((draft) => {
							draft.n++;
						}, ctx);
						return null;
					},
				};
			};
			return linked((h) => {
				h.serve(Tally, (_, _principal, self) => serve(self), { linger: 60_000 });
				h.serve(Fresh, (_, _principal, self) => {
					self.open(
						async () => null,
						() => closing,
					);
					return serve(self);
				});
			});
		}

		/** Drops the client's link and connects it again. */
		async function reconnect(server: Host<TestPrincipal>, client: Host<TestPrincipal>, link: Link) {
			link.close();
			await transported();
			const [a, b] = memoryLinkPair();
			server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
			client.connect(b, { principal: { kind: "server" }, codec: testCodec() }, context);
			await transported();
		}

		it("finds a lingering object as it left it: its in-memory documents kept; one without linger is new (race 7)", async () => {
			const closing = Promise.resolve();
			const { server, client, links } = await served(closing);
			const tally = await client.get(Tally, {}, context);
			const fresh = await client.get(Fresh, {}, context);
			await tally.bump(context);
			await fresh.bump(context);
			await reconnect(server, client, links[0]);
			expect([tally.state.value, fresh.state.value]).toEqual([{ kind: "live" }, { kind: "live" }]);
			expect([tally.n.value, fresh.n.value]).toEqual([{ n: 1 }, { n: 0 }]);
		});

		it("re-holds an object whose previous instance still tears down: bound once that ended (race 17)", async () => {
			const closing = Promise.withResolvers<void>();
			const { server, client, links } = await served(closing.promise);
			const fresh = await client.get(Fresh, {}, context);
			await fresh.bump(context);
			await reconnect(server, client, links[0]);
			expect([fresh.state.value, fresh.n.value]).toEqual([{ kind: "loading" }, { n: 1 }]);
			closing.resolve();
			await transported();
			expect([fresh.state.value, fresh.n.value]).toEqual([{ kind: "live" }, { n: 0 }]);
		});
	});
});

/**
 * A remote type whose document can be retired; `big` derives a flag that a retirement of a small value leaves as is,
 * `t` is `n` and throws while it is negative.
 */
const Retiring = remote("app.retiring", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { doc: obj({ n: int() }), big: bool(), t: int() },
	methods: { set: method(int()), retire: method() },
});

const RETIRING = wireNames(Retiring);

/** Every member of `Retiring` retired with its document, sorted. */
const retiredAll = [RETIRING.state.doc!, RETIRING.state.big!, RETIRING.state.t!].sort();

/**
 * A server serving `Retiring` to a raw peer that acks only when told; `call` calls a method of the object hold 0 holds,
 * from the server itself as the hold's principal (an answer over the link would send the waiting state before it).
 */
async function retiring() {
	const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
	await server.load(
		[
			{
				name: "@test/app",
				facet: defineFacet<TestPrincipal>((h) =>
					h.serve(Retiring, (_, _principal, self) => {
						const doc = self.document(N);
						return {
							doc,
							big: self.derive([doc], ([{ n }]) => n > 10),
							t: self.derive([doc], ([{ n }]) => {
								if (n < 0) throw new Error(`failed ${n}`);
								return n;
							}),
							set: async (n, ctx) => {
								await doc.change((draft) => {
									draft.n = n;
								}, ctx);
								return null;
							},
							retire: async (ctx) => {
								await doc.retire(ctx);
								return null;
							},
						};
					}),
				),
			},
		],
		context,
	);
	const [a, b] = memoryLinkPair();
	server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
	const peer = new RawPeer(b, { ack: false });
	await transported();
	const call = (method: "set" | "retire", args?: number) =>
		server.root(
			async (ctx) => {
				const object = await ctx.get(Retiring, {});
				await (method === "set" ? object.set(args!, ctx) : object.retire(ctx));
			},
			context,
			{ principal: { kind: "owner" } },
		);
	const { name: type, version, fingerprint } = Retiring;
	peer.send({ kind: "hold", hold: 0, type, version, fingerprint, params: "{}", address: SERVER_ADDRESS });
	await peer.next("bound");
	peer.ack();
	return { peer, call };
}

forEachCodec(() => {
	describe('retired members (decision "One retirement mechanism")', () => {
		it("are listed in the state that carries the retirement, a derive whose value stayed without ops", async () => {
			const { peer, call } = await retiring();
			await call("set", 1);
			const set = await peer.next("state");
			expect(set.holds[0]!.retired).toEqual([]);
			peer.ack();
			await call("retire");
			const retired = (await peer.next("state")).holds[0]!;
			expect(RETIRING.named(retired.members)).toEqual({ doc: [["r", { n: 0 }]], t: [["r", 0]] });
			expect(retired.retired.toSorted()).toEqual(retiredAll);
		});

		it("are kept while the window is full and sent once with the folded ops", async () => {
			const { peer, call } = await retiring();
			await call("set", 1);
			await call("set", 2);
			await peer.next("state");
			await peer.next("state");
			// The window is full: the retirement and the next change wait, folded into one entry.
			await call("retire");
			await call("set", 4);
			await transported();
			expect(peer.kinds().filter((kind) => kind === "state")).toEqual([]);
			peer.ack();
			const pending = (await peer.next("state")).holds[0]!;
			expect(RETIRING.named(pending.members)).toEqual({
				doc: [
					["r", { n: 0 }],
					["s", ["n"], 4],
				],
				t: [["r", 4]],
			});
			expect(pending.retired.toSorted()).toEqual(retiredAll);
			peer.ack();
			peer.ack();
			await call("set", 5);
			expect((await peer.next("state")).holds[0]!.retired).toEqual([]);
		});

		it("of a member failed again before its entry leaves wait for its next value, never with its failure", async () => {
			const { peer, call } = await retiring();
			await call("set", 1);
			await call("set", 2);
			await peer.next("state");
			await peer.next("state");
			// The window is full: `t` fails, heals with the retirement (n is 0 again), and fails again.
			await call("set", -1);
			await call("retire");
			await call("set", -3);
			peer.ack();
			const failed = (await peer.next("state")).holds[0]!;
			expect(failed.failed).toEqual([
				{ member: RETIRING.state.t!, error: { kind: "plugin", code: "internal", message: "failed -3" } },
			]);
			expect(Object.keys(RETIRING.named(failed.members))).toEqual(["doc"]);
			expect(failed.retired.toSorted()).toEqual([RETIRING.state.doc!, RETIRING.state.big!].sort());
			peer.ack();
			peer.ack();
			await call("set", 5);
			const healed = (await peer.next("state")).holds[0]!;
			expect(RETIRING.named(healed.members).t).toEqual([["r", 5]]);
			expect(healed.retired).toEqual([RETIRING.state.t!]);
		});
	});

	describe("failures while the window is full", () => {
		it("fold per member: 1000 failing commits leave one failure entry, the member's ops dropped; bounded", async () => {
			const { peer, call } = await retiring();
			await call("set", 1);
			await call("set", 2);
			await peer.next("state");
			await peer.next("state");
			// An earlier episode, healed: its failure leaves with the heal.
			await call("set", -1);
			await call("set", 3);
			for (let n = 1; n <= 1000; n++) await call("set", -1000 - n);
			peer.ack();
			const pending = (await peer.next("state")).holds[0]!;
			// One failure call per episode: the error of the commit that started it.
			expect(pending.failed).toEqual([
				{ member: RETIRING.state.t!, error: { kind: "plugin", code: "internal", message: "failed -1001" } },
			]);
			expect(Object.keys(RETIRING.named(pending.members))).not.toContain("t");
			expect(peer.codec.encode({ kind: "state", holds: [pending] }).byteLength).toBeLessThan(200);
		});

		it("are replaced by a value that follows them: the value as a root replacement, no failure", async () => {
			const { peer, call } = await retiring();
			await call("set", 1);
			await call("set", 2);
			await peer.next("state");
			await peer.next("state");
			await call("set", -1);
			await call("set", 3);
			peer.ack();
			const pending = (await peer.next("state")).holds[0]!;
			expect(pending.failed).toEqual([]);
			expect(RETIRING.named(pending.members).t).toEqual([["r", 3]]);
		});
	});
});

/** Lets every pending reaction run (a memory link delivers by microtask). */
async function flush(): Promise<void> {
	for (let i = 0; i < 100; i++) await Promise.resolve();
}

/** A local type nobody serves. */
const Missing = local("app.missing", { version: 1, params: {}, members: { n: int() } });

describe("retries across links: the hop budget (audit A5)", () => {
	it.each([1, 9, 50])(
		"quiesce after %i concurrent Retries round a waiting ring across hosts: each stops at its budget, no attempt started",
		async (operations) => {
			type P = { kind: "server" } | { kind: "worker" };
			const Server = hostKind("app.retry-server");
			const Worker = hostKind("app.retry-worker");
			const LocalA = local("app.a", { version: 1, params: {}, members: { n: int() } });
			const LocalB = local("app.b", { version: 1, params: {}, members: { n: int() } });
			const RemoteA = remote("app.remote-a", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { n: int() },
			});
			const RemoteB = remote("app.remote-b", {
				version: 1,
				params: {},
				hostAddress: () => Worker(),
				state: { n: int() },
			});
			const hops: number[] = [];
			let factories = 0;
			const count = (link: Link): Link => ({
				send: (bytes) => {
					const message = binaryCodec.decode(bytes);
					if (message.kind === "retry") hops.push(message.hops);
					link.send(bytes);
				},
				onMessage: (listener) => link.onMessage(listener),
				onClose: (listener) => link.onClose(listener),
				close: () => link.close(),
			});
			const [down, up] = memoryLinkPair();
			const server = createHost<P>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
			const worker = createHost<P>({ address: Worker(), principal: { kind: "worker" }, onError: () => {} });
			server.route(
				Worker,
				{
					authorize: () => true,
					resolve: async () => ({ link: count(down), principal: { kind: "worker" }, trusted: true }),
				},
				context,
			);
			worker.connect(count(up), { principal: { kind: "server" }, trusted: true }, context);
			try {
				const left = server.load(
					[
						{
							name: "@test/a",
							facet: defineFacet<P>((h) => {
								h.serve(LocalA, (_, self) => {
									factories++;
									return { n: self.get(RemoteB, {}).n };
								});
								h.serve(RemoteA, (_, _principal, self) => {
									factories++;
									return { n: self.get(LocalA, {}).n };
								});
							}),
						},
					],
					context,
				);
				const right = worker.load(
					[
						{
							name: "@test/b",
							facet: defineFacet<P>((h) => {
								h.serve(LocalB, (_, self) => {
									factories++;
									self.get(Missing, {});
									return { n: self.get(RemoteA, {}).n };
								});
								h.serve(RemoteB, (_, _principal, self) => {
									factories++;
									return { n: self.get(LocalB, {}).n };
								});
							}),
						},
					],
					context,
				);
				await Promise.all([left, right]);
				await flush();
				const a = server.hold(LocalA, {}, context);
				expect(a.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
				const made = factories;
				for (let i = 0; i < operations; i++) a.retry();
				await flush();
				// Each passed round the ring with one hop less per host (16 from the first), never sent at 0.
				const lap = Array.from({ length: 16 }, (_, i) => 16 - i);
				expect(hops.toSorted((x, y) => y - x)).toEqual(lap.flatMap((hop) => Array(operations).fill(hop)));
				await flush();
				expect(hops).toHaveLength(16 * operations);
				// Parked objects only passed it on: no attempt started.
				expect(factories).toBe(made);
			} finally {
				await server.close(context);
				await worker.close(context);
			}
		},
	);
});

/** A remote object on the server: a label, a counter and `bump`. */
const Shown = remote("app.shown", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { label: str(), n: int() },
	methods: { bump: method(undefined, int()) },
});

/** `Shown` v2: its label became an object; v1 consumers map back through `accepts`. */
const ShownV2 = evolve(Shown, (e) => e.state("label", obj({ text: str() })));

/** Serves `Shown` labelled `label` (with a native when `native`); `bump` adds 1 to its in-memory counter. */
function serveShown(h: FacetHost<TestPrincipal>, label: string, native = false): void {
	h.serve(Shown, (_, _principal, self) => {
		const doc = self.document(N);
		if (native)
			self.open(
				async () => label,
				() => {},
			);
		return {
			label: constant(label),
			n: self.derive([doc], ([d]) => d.n),
			bump: async (ctx) => {
				await doc.change((draft) => {
					draft.n += 1;
				}, ctx);
				return doc.value.n;
			},
		};
	});
}

/** Serves `ShownV2` labelled `text`; with `accepts`, v1 consumers see `label` as its text. */
function serveShownV2(h: FacetHost<TestPrincipal>, text: string, accept: boolean): void {
	h.serve(
		ShownV2,
		(_, _principal, self) => {
			const doc = self.document(N);
			return {
				label: constant({ text }),
				n: self.derive([doc], ([d]) => d.n),
				bump: async (ctx) => {
					await doc.change((draft) => {
						draft.n += 1;
					}, ctx);
					return doc.value.n;
				},
			};
		},
		accept ? { accepts: { 1: { state: { label: (current) => current.text } } } } : {},
	);
}

/** Reloads the server's plugin `@test/app` (as `linked` names it) with `setup`. */
function reloadServer(server: Host<TestPrincipal>, setup: (host: FacetHost<TestPrincipal>) => void) {
	return server.reload([{ name: "@test/app", facet: defineFacet<TestPrincipal>(setup) }], context);
}

describe("holds across a reload (slice 7b §6)", () => {
	it("a restarted object's holds see loading, then a fresh bound", async () => {
		const { server, client } = await linked((h) => serveShown(h, "v1", true));
		const shown = await client.get(Shown, {}, context);
		const states = statesOf(await shown.state.watch(context));
		const label = changesOf(await shown.label.watch(context));
		await reloadServer(server, (h) => serveShown(h, "v2", true));
		await transported();
		expect(states).toEqual(["loading", "live"]);
		expect(valuesOf(label)).toEqual(["v2"]);
		await server.close(context);
	});

	it("a version the new code no longer accepts unbinds its holds (version); a later reload accepting it binds them", async () => {
		const { server, client } = await linked((h) => serveShown(h, "v1"));
		const shown = await client.get(Shown, {}, context);
		await reloadServer(server, (h) => serveShownV2(h, "v2", false));
		await transported();
		expect(shown.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "waiting", error: { code: "contract_mismatch" } },
		});
		expect(await rejection(shown.bump(context))).toMatchObject({ code: "contract_mismatch" });
		await reloadServer(server, (h) => serveShownV2(h, "v3", true));
		await transported();
		expect(shown.state.value).toEqual({ kind: "live" });
		expect(shown.label.value).toBe("v3");
		await server.close(context);
	});

	it("a removed type unbinds its holds (not_served); served again, they bind and a derive over them heals", async () => {
		const Panel = local("app.panel", { version: 1, params: {}, members: { text: str() } });
		const { server, client } = await linked((h) => serveShown(h, "v1"));
		await client.reload(
			[
				{
					name: "@test/panel",
					facet: defineFacet<TestPrincipal>((h) =>
						h.serve(Panel, (_, self) => {
							const shown = self.get(Shown, {});
							return { text: self.derive([shown.label], ([label]) => `panel ${label}`) };
						}),
					),
				},
			],
			context,
		);
		const panel = await client.get(Panel, {}, context);
		const shown = client.hold(Shown, {}, context);
		await server.reload([], context);
		await transported();
		expect(shown.state.value).toMatchObject({
			kind: "failed",
			cause: { kind: "waiting", error: { code: "unavailable" } },
		});
		// The dependent stays live (R18) with its last value.
		expect(panel.state.value).toEqual({ kind: "live" });
		expect(panel.text.value).toBe("panel v1");
		await server.reload(
			[{ name: "@test/app", facet: defineFacet<TestPrincipal>((h) => serveShown(h, "v2")) }],
			context,
		);
		await transported();
		expect(shown.state.value).toEqual({ kind: "live" });
		expect(panel.text.value).toBe("panel v2");
		await server.close(context);
	});

	it("a hold unbound while the window is full drops its pending ops; acks of messages sent stay counted", async () => {
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await server.load(
			[{ name: "@test/app", facet: defineFacet<TestPrincipal>((h) => serveShown(h, "v1")) }],
			context,
		);
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		const peer = new RawPeer(b, { ack: false });
		await peer.next("hello");
		hold(peer, 0, Shown);
		await peer.next("bound");
		// Commits from the server itself as the hold's principal: an answer over the link would send the waiting state.
		const bump = async (ctx: Ctx<TestPrincipal>) => (await ctx.get(Shown, {})).bump(ctx);
		for (let commit = 0; commit < 3; commit++) await server.root(bump, context, { principal: { kind: "owner" } });
		// One state in flight with the bound: the third commit's ops wait in their pending queue.
		await peer.next("state");
		await server.reload([], context);
		await transported();
		expect((await peer.next("failed")).cause).toMatchObject({ kind: "waiting" });
		peer.ack();
		peer.ack();
		await transported();
		expect(peer.kinds()).toEqual([]);
		await server.close(context);
	});

	it("a restart sends each bound hold loading, then one fresh bound with the new instance's values", async () => {
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await server.load(
			[{ name: "@test/app", facet: defineFacet<TestPrincipal>((h) => serveShown(h, "v1")) }],
			context,
		);
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		const peer = new RawPeer(b);
		const SHOWN = wireNames(Shown);
		await peer.next("hello");
		hold(peer, 0, Shown);
		hold(peer, 1, Shown);
		await peer.next("bound");
		await transported();
		peer.received.length = 0;
		await reloadServer(server, (h) => serveShown(h, "v2"));
		await transported();
		expect(new Set(peer.kinds())).toEqual(new Set(["loading", "bound"]));
		const entries = peer.received.flatMap((message) => (message.kind === "bound" ? message.holds : []));
		expect(entries.map(({ hold }) => hold).sort()).toEqual([0, 1]);
		for (const entry of entries) expect(SHOWN.named(entry.members)).toEqual({ label: "v2", n: 0 });
		await server.close(context);
	});

	it("reloads during a full window: calls are answered by the old names until the fresh bound goes (audit A9)", async () => {
		const Two = remote("app.two-grants", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { label: str() },
			methods: { bump: method(undefined, int()), ping: method(undefined, int()) },
			ticks: { bumper: { gives: ["bump"] } },
		});
		/** `Two` whose admission grants `bumper`, which gives `bump` (`a`), or nothing (`b`). */
		const serveTwo = (grant: "a" | "b", label: string) =>
			defineFacet<TestPrincipal>((h) =>
				h.serve(
					Two,
					(_, _principal, _admitted, self) => {
						const doc = self.document(N);
						const ping = async () => 7;
						const bump = async (ctx: Context) => {
							await doc.change((draft) => {
								draft.n += 1;
							}, ctx);
							return doc.value.n;
						};
						return { label: constant(label), bump, ping };
					},
					{ admit: () => constant(grant === "a" ? allow({ granted: ["bumper"] }) : allow({})) },
				),
			);
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await server.load([{ name: "@test/app", facet: serveTwo("a", "v1") }], context);
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		const peer = new RawPeer(b, { ack: false });
		const A = wireNames(Two, ["bumper"]);
		await peer.next("hello");
		hold(peer, 0, Two);
		await peer.next("bound");
		// A second message in flight: the window (two) is full.
		const changed = defineFacet<TestPrincipal>((h) =>
			h.serve(
				Two,
				(_, _principal, _admitted, self) => ({
					label: self.derive([self.document(N)], ([d]) => `n ${d.n}`),
					bump: async () => 0,
					ping: async () => 7,
				}),
				{ admit: () => constant(allow({ granted: ["bumper"] })) },
			),
		);
		await server.reload([{ name: "@test/app", facet: changed }], context);
		await peer.next("bound");
		// Restarts while the window is full: the fresh bound waits for a slot, the hold answers by its old names.
		await server.reload([{ name: "@test/app", facet: serveTwo("a", "v2") }], context);
		await transported();
		peer.send({ kind: "call", call: 0, hold: 0, method: A.methods.bump! });
		expect(partValue((await peer.next("result")).value!)).toBe(1);
		// The new code grants nothing: a method of the old names not granted is refused.
		await server.reload([{ name: "@test/app", facet: serveTwo("b", "v3") }], context);
		await transported();
		peer.send({ kind: "call", call: 1, hold: 0, method: A.methods.bump! });
		expect(await peer.next("error")).toMatchObject({ error: { error: { code: "forbidden" } } });
		peer.send({ kind: "call", call: 2, hold: 0, method: A.methods.ping! });
		expect(partValue((await peer.next("result")).value!)).toBe(7);
		expect(peer.kinds().filter((kind) => kind === "bound")).toEqual([]);
		peer.ack();
		const fresh = await peer.next("bound");
		expect(fresh.holds[0]).toMatchObject({ hold: 0, granted: [] });
		expect(wireNames(Two).named(fresh.holds[0]!.members)).toEqual({ label: "v3" });
		await server.close(context);
	});

	it("collects the old instance while the hold's fresh bound waits for a slot (Astra, audit A9 GC)", async () => {
		const Type = remote("astra.audit-gc", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int() },
		});
		let declared: Self<TestPrincipal> | undefined;
		const facet = (n: number) =>
			defineFacet<TestPrincipal>((h) =>
				h.serve(Type, (_, _principal, self) => {
					declared = self;
					return { n: constant(n) };
				}),
			);
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		await server.load([{ name: "@astra/audit-gc", facet: facet(1) }], context);
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		const peer = new RawPeer(b, { ack: false });
		await peer.next("hello");
		hold(peer, 0, Type);
		await peer.next("bound");
		// A second bound in flight: the window is full.
		await server.reload([{ name: "@astra/audit-gc", facet: facet(2) }], context);
		await peer.next("bound");
		const retired = new WeakRef(declared!);
		declared = undefined;
		await server.reload([{ name: "@astra/audit-gc", facet: facet(3) }], context);
		await transported();
		await flushed();
		// Its fresh bound waits for an ack; the hold keeps the old names for calls, not the old instance.
		expect(peer.kinds().filter((kind) => kind === "bound")).toEqual([]);
		await expectCollected(retired);
		peer.ack();
		await peer.next("bound");
		await server.close(context);
	});

	it("a hold waiting for a window slot whose slot frees between the old attempt's seal and its end binds safely", async () => {
		const Window = remote("app.window", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: int() },
			methods: { bump: method(undefined, int()), slow: method(undefined, str()), start: method() },
		});
		const Wait = defineJob("app.window-wait", { version: 1, args: obj({}), result: str() });
		const gate = Promise.withResolvers<void>();
		/** Called once the old attempt's seal cut the job's run: the test frees the window's slots then. */
		let atSeal = (): void => {};
		const serveWindow = (code: string) =>
			defineFacet<TestPrincipal>((h) =>
				h.serve(Window, (_, _principal, self) => {
					self.open(
						async () => code,
						() => {},
					);
					const doc = self.document(N);
					const job = self.job(Wait, {
						run: (_args, ctx) =>
							new Promise<string>((resolve) =>
								ctx.abortSignal?.addEventListener("abort", () => {
									atSeal();
									resolve("cut");
								}),
							),
					});
					return {
						n: self.derive([doc], ([d]) => d.n),
						bump: async (ctx: Context) => {
							await doc.change((draft) => {
								draft.n += 1;
							}, ctx);
							return doc.value.n;
						},
						start: async (ctx: Context) => {
							await job.start({}, ctx);
							return null;
						},
						slow: async () => {
							await gate.promise;
							return `${code} slow`;
						},
					};
				}),
			);
		const errors: string[] = [];
		const server = createHost<TestPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			onError: (error) => errors.push(error.kind),
		});
		await server.load([{ name: "@test/app", facet: serveWindow("v1") }], context);
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		const peer = new RawPeer(b, { ack: false });
		const names = wireNames(Window);
		await peer.next("hello");
		hold(peer, 0, Window);
		await peer.next("bound");
		peer.ack();
		peer.send({ kind: "call", call: 0, hold: 0, method: names.methods.start! });
		await peer.next("result");
		// Two messages unacknowledged: the window (two) is full.
		peer.send({ kind: "call", call: 1, hold: 0, method: names.methods.bump! });
		await peer.next("state");
		peer.send({ kind: "call", call: 2, hold: 0, method: names.methods.bump! });
		await peer.next("result");
		await peer.next("result");
		await transported();
		// A running call keeps the old attempt open; the acks come right at its seal (the job's run is cut there).
		peer.send({ kind: "call", call: 3, hold: 0, method: names.methods.slow! });
		await transported();
		atSeal = () => {
			peer.ack();
			peer.ack();
		};
		await server.reload([{ name: "@test/app", facet: serveWindow("v2") }], context);
		// A second hold during the drain: it binds the old attempt shown live, but waits for a slot.
		hold(peer, 1, Window);
		await transported();
		gate.resolve();
		expect(partValue((await peer.next("result")).value!)).toBe("v1 slow");
		await transported();
		await transported();
		expect(errors).not.toContain("protocol_error");
		expect(peer.closed).toBe(false);
		// Both holds end on the new code.
		for (let rounds = 0; rounds < 10 && !peer.received.some((m) => m.kind === "bound"); rounds++) await transported();
		peer.ack();
		peer.ack();
		await transported();
		const bound = peer.received.filter((message) => message.kind === "bound").flatMap(({ holds }) => holds);
		expect(new Set(bound.map(({ hold }) => hold))).toEqual(new Set([0, 1]));
		await server.close(context);
	});

	it("through a relay: a worker's reload reaches the tab as it reaches a direct consumer", async () => {
		const { tab, workers, server } = await relayed();
		const notes = await tab.get(PlacedNotes, { session: "S1" }, context);
		const worker = workers.get("session|S1")!;
		const states = statesOf(await notes.state.watch(context));
		await worker.reload([], context);
		await transported();
		expect(notes.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
		await worker.reload(
			[{ name: "@test/worker", facet: defineFacet<TestPrincipal>((h) => void serveNotes(h, PlacedNotes)) }],
			context,
		);
		await transported();
		expect(notes.state.value).toEqual({ kind: "live" });
		expect(states.at(-1)).toBe("live");
		await server.close(context);
	});

	it('a reference made during a version-dropping reload\'s drain joins the old live binding: no fresh admission (decision "References share one wire hold", accepted difference 2)', async () => {
		const gate = Promise.withResolvers<void>();
		const { server, client } = await linked((h) =>
			h.serve(Shown, () => ({
				label: constant("v1"),
				n: constant(0),
				bump: async () => {
					await gate.promise;
					return 1;
				},
			})),
		);
		const a = (await client.get(Shown, {}, context)) as Reference<typeof Shown>;
		// A running call keeps the old attempt open: it drains after the reload commits.
		const running = a.bump(context);
		await transported();
		await reloadServer(server, (h) => serveShownV2(h, "v2", false));
		await transported();
		expect(a.state.value).toEqual({ kind: "live" });
		const b = client.hold(Shown, {}, context);
		expect([b.state.value, b.label.value, server.activity.value.references]).toEqual([{ kind: "live" }, "v1", 1]);
		// A separate consumer's new hold is admitted against the new code: v1 is no longer accepted.
		const other = createHost<TestPrincipal>({ onError: () => {} });
		await other.load([], context);
		const [near, far] = memoryLinkPair();
		server.accept(near, { principal: { kind: "owner" }, codec: testCodec() }, context);
		other.connect(far, { principal: { kind: "server" }, codec: testCodec() }, context);
		const fresh = other.hold(Shown, {}, context);
		await transported();
		expect(fresh.state.value).toMatchObject({ kind: "failed", cause: { error: { code: "contract_mismatch" } } });
		gate.resolve();
		expect(await running).toBe(1);
		await transported();
		// After the drain both references leave the old binding together.
		expect([a.state.value, b.state.value]).toMatchObject([
			{ kind: "failed", cause: { error: { code: "contract_mismatch" } } },
			{ kind: "failed", cause: { error: { code: "contract_mismatch" } } },
		]);
		await other.close(context);
		await server.close(context);
	});

	it('two references sharing one hold (decision "References share one wire hold") follow a restart, a dropped version and a removal together', async () => {
		const { server, client } = await linked((h) => serveShown(h, "v1", true));
		const a = await client.get(Shown, {}, context);
		const b = await client.get(Shown, {}, context);
		await transported();
		expect(server.activity.value.references).toBe(1);
		const states = [statesOf(await a.state.watch(context)), statesOf(await b.state.watch(context))];
		await reloadServer(server, (h) => serveShown(h, "v2", true));
		await transported();
		expect([a.label.value, b.label.value]).toEqual(["v2", "v2"]);
		await reloadServer(server, (h) => serveShownV2(h, "v3", false));
		await transported();
		await server.reload([], context);
		await transported();
		await reloadServer(server, (h) => serveShown(h, "v4"));
		await transported();
		expect([a.label.value, b.label.value]).toEqual(["v4", "v4"]);
		// Each reference sees what one hold of its own would have: the restart, the dropped version, the removal while
		// failed (no change), the type served again.
		const followed = ["loading", "live", "loading", "failed", "loading", "live"];
		expect(states.map((each) => each.map((state) => state.replace(/:.*/, "")))).toEqual([followed, followed]);
		expect(server.activity.value.references).toBe(1);
		await server.close(context);
	});
});

describe("holds across more than one reload (fix round 1)", () => {
	it("keeps a real subscriber when a changed constant later becomes dynamic", async () => {
		type P = { kind: "server" } | { kind: "tab" };
		const Server = hostKind("sol-server");
		const Type = remote("sol.wire", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { x: int() },
			methods: { set: method(int()) },
		});
		const Doc = defineDocument("wire", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });
		const facet = (choice: { kind: "constant"; n: number } | { kind: "dynamic" }) =>
			defineFacet<P>((h) =>
				h.serve(Type, (_, _principal, self) => {
					const doc = self.document(Doc);
					return {
						x: choice.kind === "constant" ? constant(choice.n) : self.derive([doc], ([value]) => value.n),
						set: async (n: number, ctx: Context) => {
							await doc.change((draft) => {
								draft.n = n;
							}, ctx);
							return null;
						},
					};
				}),
			);
		const server = createHost<P>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const tab = createHost<P>({ onError: () => {} });
		try {
			await server.load([{ name: "@sol/wire", facet: facet({ kind: "constant", n: 1 }) }], context);
			await tab.load([], context);
			const [up, down] = memoryLinkPair();
			server.accept(up, { principal: { kind: "tab" } }, context);
			tab.connect(down, { principal: { kind: "server" } }, context);
			const held = await tab.get(Type, {}, context);
			await server.reload([{ name: "@sol/wire", facet: facet({ kind: "constant", n: 2 }) }], context);
			await delivered();
			expect(held.x.value).toBe(2);
			await server.reload([{ name: "@sol/wire", facet: facet({ kind: "dynamic" }) }], context);
			await delivered();
			expect(held.x.value).toBe(0);
			await held.set(7, context);
			await delivered();
			expect(held.x.value).toBe(7);
		} finally {
			await tab.close(context);
			await server.close(context);
		}
	});
});

describe("a hold after its object's live failure (final review)", () => {
	const attempted = instancesOf(ChordObject, "attempt");

	it("follows a member re-exposing another object's source until the admitted commits published (audit A10)", async () => {
		const Point = obj({ n: int() });
		const A = local("app.foreign", { version: 1, params: {}, members: { x: Point } });
		const B = remote("app.reexposing", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { x: Point },
		});
		let foreign: Writable<{ n: number }> | undefined;
		let self: Self<TestPrincipal> | undefined;
		const { server, client } = await linked((h) => {
			h.serve(A, (_, s) => {
				foreign = s.writable({ n: 0 });
				return { x: s.derive([foreign], ([value]) => value) };
			});
			h.serve(B, (_, _principal, s) => {
				self = s;
				return { x: s.get(A, {}).x };
			});
		});
		const ref = await client.get(B, {}, context);
		const calls = changesOf(await ref.x.watch(context));
		failLive(attempted, self!, new ChordError({ code: "unavailable", message: "boom" }));
		// A's change lands after B failed, in the window before B's admitted commits published: it shows (one more
		// change), then the member holds with the failure.
		foreign!.set({ n: 1 });
		await delivered();
		expect([ref.x.value, valuesOf(calls)]).toEqual([{ n: 1 }, [{ n: 1 }, { failed: "boom" }]]);
		await client.close(context);
		await server.close(context);
	});
});

forEachCodec(() => {
	describe("a hold placed while a reload publishes (review of 0e1c59248)", () => {
		it("keeps its own fingerprint: refused against the outgoing object's contract, then bound by the new one", async () => {
			const Old = remote("app.republished", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { n: int() },
			});
			const Next = remote("app.republished", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { n: num() },
			});
			expect(Next.fingerprint).not.toBe(Old.fingerprint);
			const notify = defineRegistry<string, string>("app.reload-complete", { version: 1 });
			const [second, far] = memoryLinkPair();
			const late = new RawPeer(far);
			const principal = { kind: "owner" } as const;
			let accepted = 0;
			const server = createHost<TestPrincipal>({
				address: Server(),
				principal: { kind: "server" },
				onError(error) {
					// A host callback after the new type table was installed, while the old object still has its contract.
					if (error.kind !== "registry_undeclared") return;
					accepted++;
					server.accept(second, { principal, codec: testCodec() }, context);
				},
			});
			const hold = (peer: RawPeer, Type: typeof Old | typeof Next) =>
				peer.send({
					kind: "hold",
					hold: 0,
					type: Type.name,
					version: 1,
					fingerprint: Type.fingerprint,
					params: "{}",
					address: SERVER_ADDRESS,
				});
			try {
				await server.load(
					[
						{
							name: "@test/app",
							facet: defineFacet<TestPrincipal>((h) => h.serve(Old, () => ({ n: constant(1) }))),
						},
					],
					context,
				);
				const [near, wire] = memoryLinkPair();
				const early = new RawPeer(wire);
				server.accept(near, { principal, codec: testCodec() }, context);
				hold(early, Old);
				await early.next("bound");
				// Its hello and hold wait on the second link until it is accepted.
				hold(late, Next);
				await transported();
				const facet = defineFacet<TestPrincipal>((h, self) => {
					h.serve(Next, () => ({ n: constant(2) }));
					self.contribute(notify, "new");
				});
				const report = await server.reload([{ name: "@test/app", facet }], context);
				await transported();
				expect([report.failed, accepted]).toEqual([[], 1]);
				const shown = late.received.flatMap((message) => {
					if (message.kind === "failed") return [message.cause.error.kind === "chord" ? message.kind : "?"];
					if (message.kind === "bound") return [`bound ${partValue(message.holds[0]!.members[0]!.value)}`];
					return [];
				});
				expect(shown).toEqual(["failed", "bound 2"]);
			} finally {
				await server.close(context);
			}
		});
	});
});

describe("a hold across a reload whose mapping fails (final review)", () => {
	it("gets the member's failure in its fresh bound and heals with the new source (Sol, audit A9)", async () => {
		const W1 = remote("app.swap-failed", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { x: int() },
		});
		const W2 = evolve(W1, (e) => e.state("x", obj({ n: int() })));
		let throws = true;
		let point: Writable<{ n: number }> | undefined;
		const serve = (h: FacetHost<TestPrincipal>, map: (value: { n: number }) => number) =>
			h.serve(
				W2,
				(_, _principal, s) => {
					point = s.writable({ n: 1 });
					return { x: s.derive([point], ([value]) => value) };
				},
				{ accepts: { 1: { state: { x: map } } } },
			);
		const { server, client } = await linked((h) => serve(h, (value) => value.n));
		const ref = await client.get(W1, {}, context);
		const calls = changesOf(await ref.x.watch(context));
		// The new instance's mapping throws for its first value.
		const failing = (value: { n: number }) => {
			if (throws) throw new Error("member boom");
			return value.n;
		};
		await server.reload(
			[{ name: "@test/app", facet: defineFacet<TestPrincipal>((h) => serve(h, failing)) }],
			context,
		);
		await delivered();
		// Live, the member failed: its watch got the failure, a read throws it (as a failed member does on the host).
		expect([ref.state.value.kind, valuesOf(calls)]).toEqual(["live", [{ failed: "member boom" }]]);
		expect(() => ref.x.value).toThrow("member boom");
		// It follows the new source: the next value heals it.
		throws = false;
		point!.set({ n: 3 });
		await delivered();
		expect([ref.x.value, valuesOf(calls)]).toEqual([3, [{ failed: "member boom" }, 3]]);
		await client.close(context);
		await server.close(context);
	});
});

describe('calls over a link while a restart waits (decision "Reload restarts every affected object")', () => {
	/** A provider on the server: its name, its keys (`entries`) and `set`, which writes key `x`. */
	const Provider = local("app.gate-provider", {
		version: 1,
		params: {},
		members: { name: str(), entries: keyed(obj({ n: int() })), set: method(int()) },
	});
	const ENTRIES = { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }), keyed: true } as const;
	const Entries = defineDocument("entries", ENTRIES);
	const PersistedEntries = defineDocument("entries", { ...ENTRIES, persist: true, checkpointWhen: () => false });
	/** A local type whose native opens once `opened` resolves. */
	const Slow = local("app.gate-slow", { version: 1, params: {}, members: { name: str() } });
	/** A remote object over the provider: `bump` answers its code's number. */
	const Gated = remote("app.gated", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { label: str() },
		methods: { bump: method(undefined, int()) },
	});

	/** Serves `Slow`, whose native opens once `opened` resolves. */
	function serveSlow(h: FacetHost<TestPrincipal>, opened: Promise<void>): void {
		h.serve(Slow, (_, self) => {
			self.open(
				async () => {
					await opened;
					return null;
				},
				() => {},
			);
			return { name: constant("slow") };
		});
	}

	/** Serves the provider labelled `name`, needing `Slow` when `slow`, its keys persisted when `persisted`. */
	function serveProvider(h: FacetHost<TestPrincipal>, name: string, options: { slow?: boolean; persisted?: boolean }) {
		h.serve(Provider, (_, self) => {
			if (options.slow === true) self.get(Slow, {});
			const entries = self.document(options.persisted === true ? PersistedEntries : Entries);
			return {
				name: constant(name),
				entries,
				set: async (n: number, ctx: Context) => {
					await entries.change(
						"x",
						(draft) => {
							draft.n = n;
						},
						ctx,
					);
					return null;
				},
			};
		});
	}

	/**
	 * Serves `Gated` as code `code`: its label over the provider's name (or its key `k`), `bump` first awaiting `gate`;
	 * needing `Slow` too when `slow`.
	 */
	function serveGated(
		h: FacetHost<TestPrincipal>,
		code: number,
		options: { gate?: Promise<void>; pin?: boolean; slow?: boolean },
	) {
		h.serve(Gated, (_, _principal, self) => {
			const provider = self.get(Provider, {});
			if (options.slow === true) self.get(Slow, {});
			const label =
				options.pin === true
					? self.derive([provider.entries.at("k")], ([entry]) => `v${code} ${entry.n}`)
					: self.derive([provider.name], ([name]) => `v${code} ${name}`);
			return {
				label,
				bump: async () => {
					await options.gate;
					return code;
				},
			};
		});
	}

	it("a call arriving while the old attempt drains and the successor's request opens waits for the new code (never not_ready)", async () => {
		const gate = Promise.withResolvers<void>();
		const opened = Promise.withResolvers<void>();
		const { server, client } = await linked((h) => {
			serveProvider(h, "p1", {});
			serveGated(h, 1, { gate: gate.promise });
		});
		const gated = await client.get(Gated, {}, context);
		const old = gated.bump(context);
		await transported();
		const report = await server.reload(
			[
				{
					name: "@test/app",
					facet: defineFacet<TestPrincipal>((h) => {
						serveSlow(h, opened.promise);
						serveProvider(h, "p2", {});
						serveGated(h, 2, { slow: true });
					}),
				},
			],
			context,
		);
		// The new code of `Gated` needs `Slow`, a new type still opening: its old attempt stays open meanwhile.
		expect(report.objects).toEqual([
			{ object: "app.gate-provider", kind: "restarted" },
			{ object: "app.gated", kind: "restarted" },
		]);
		// The old attempt still runs its call, so the hold stays bound: the client sees live and sends new work.
		const outcome = gated.bump(context).then(
			(value) => ({ value }),
			(error: ChordError) => ({ code: error.code }),
		);
		await transported();
		expect(gated.state.value).toEqual({ kind: "live" });
		opened.resolve();
		gate.resolve();
		expect(await old).toBe(1);
		expect(await outcome).toEqual({ value: 2 });
		await transported();
		expect(gated.label.value).toBe("v2 p2");
		await client.close(context);
		await server.close(context);
	});
});

// A call sent after the hold's `loading` by the names it was bound with (as a consumer sends it before it learns of the
// `loading`) is kept as a call in flight at the unbind is: several tests below send their calls that way.
describe('calls in flight across a `loading` unbind (decision "Calls in flight survive a `loading` unbind")', () => {
	/** A remote object on the server: `bump` (granted by code `a` only) and `ping` answer its code's number. */
	const Kept = remote("app.kept", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { label: str() },
		methods: { bump: method(undefined, int()), ping: method(undefined, int()) },
		ticks: { bumper: { gives: ["bump"] } },
	});
	const KEPT = wireNames(Kept, ["bumper"]);
	/** The admission of a `Kept` that grants `bump`. */
	const KEPT_ADMIT = { admit: () => constant(allow({ granted: ["bumper"] })) } as const;
	/** `Kept` v2: its label became an object, which v1 consumers are not mapped to (their version is dropped). */
	const KeptV2 = evolve(Kept, (e) => e.state("label", obj({ text: str() })));
	/** A local type whose factory throws (with params: no host-lifetime object): one needing it parks on its failure. */
	const Broken = local("app.kept-broken", { version: 1, params: { id: int() }, members: { n: int() } });

	/** One code of `Kept`. */
	type KeptCode = {
		/** What `bump` and `ping` answer. */
		readonly n: number;
		readonly grant?: "a" | "b";
		/** Whether it opens a native (a reload then restarts it), which opens once `opened` resolves. */
		readonly native?: boolean;
		readonly opened?: Promise<void>;
		/** What `bump` waits for first. */
		readonly gate?: Promise<void>;
		/** Whether it needs `Broken` (it parks on a failed dependency). */
		readonly broken?: boolean;
		/** Each call that ran on this code, by method. */
		readonly ran?: string[];
	};

	/** `Kept` as `code` (with `Broken` served beside it). */
	function keptFacet(code: KeptCode) {
		return defineFacet<TestPrincipal>((h) => {
			h.serve(Broken, () => {
				throw new Error("broken factory");
			});
			h.serve(
				Kept,
				(_, _principal, _admitted, self) => {
					if (code.native === true)
						self.open(
							async () => {
								await code.opened;
								return null;
							},
							() => {},
						);
					if (code.broken === true) self.get(Broken, { id: 1 });
					const ping = async () => {
						code.ran?.push("ping");
						return code.n;
					};
					const bump = async () => {
						await code.gate;
						code.ran?.push("bump");
						return code.n;
					};
					const label = constant(`v${code.n}`);
					return { label, bump, ping };
				},
				{ admit: () => constant(code.grant === "b" ? allow({}) : allow({ granted: ["bumper"] })) },
			);
		});
	}

	/** A server serving `code` and a raw peer holding its `Kept` as hold 0, bound. */
	async function keptServer(
		code: KeptCode,
		options: { readonly closeTimeout?: number; readonly readyTimeout?: number; readonly ack?: boolean } = {},
	) {
		const server = createHost<TestPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			closeTimeout: options.closeTimeout,
			readyTimeout: options.readyTimeout,
			revokedBy: (principal) => (principal.kind === "owner" ? ["owner"] : []),
			onError: () => {},
		});
		await server.load([{ name: "@test/app", facet: keptFacet(code) }], context);
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		const peer = new RawPeer(b, { ack: options.ack });
		await peer.next("hello");
		hold(peer, 0, Kept);
		await peer.next("bound");
		const reloadFacet = (next: ReturnType<typeof keptFacet>) =>
			server.reload([{ name: "@test/app", facet: next }], context);
		const reload = (next: KeptCode) => reloadFacet(keptFacet(next));
		return { server, peer, reload, reloadFacet };
	}

	/** Sends call `call` of `method` (an index of `Kept` granted as `a`) on hold 0. */
	function call(peer: RawPeer, call: number, method: "bump" | "ping"): void {
		peer.send({ kind: "call", call, hold: 0, method: KEPT.methods[method]! });
	}

	/** The answers (`result`, `error`) the peer received for `call`, taken. */
	function answersTo(peer: RawPeer, id: number): Message[] {
		const answers = peer.received.filter(
			(message) => (message.kind === "result" || message.kind === "error") && message.call === id,
		);
		peer.received.splice(0, peer.received.length, ...peer.received.filter((message) => !answers.includes(message)));
		return answers;
	}

	it("a restart: the running call drains on the old code, one arriving during the drain runs on the new code", async () => {
		const gate = Promise.withResolvers<void>();
		const opened = Promise.withResolvers<void>();
		const ran: string[] = [];
		const { server, peer, reload } = await keptServer({ n: 1, native: true, gate: gate.promise, ran });
		call(peer, 0, "bump");
		await transported();
		const report = await reload({ n: 2, native: true, opened: opened.promise, ran });
		expect(report.objects).toEqual([{ object: "app.kept", kind: "restarted" }]);
		// The hold stays bound while the old instance drains: a call sent now waits at the gate.
		call(peer, 1, "bump");
		await transported();
		gate.resolve();
		expect(partValue((await peer.next("result")).value!)).toBe(1);
		await peer.next("loading");
		await transported();
		// Kept across the `loading`: no answer until the new attempt is live.
		expect(answersTo(peer, 1)).toEqual([]);
		opened.resolve();
		await peer.next("bound");
		const result = await peer.next("result");
		expect([result.call, partValue(result.value!)]).toEqual([1, 2]);
		expect(ran).toEqual(["bump", "bump"]);
		expect(peer.kinds().filter((kind) => kind === "error")).toEqual([]);
		await server.close(context);
	});

	it("a call stuck on the old code past closeTimeout is answered released at the seal, once", async () => {
		const opened = Promise.withResolvers<void>();
		const { server, peer, reload } = await keptServer(
			{ n: 1, native: true, gate: new Promise(() => {}) },
			{ closeTimeout: 30 },
		);
		call(peer, 0, "bump");
		await transported();
		await reload({ n: 2, native: true, opened: opened.promise });
		await peer.next("loading");
		const error = await peer.next("error");
		expect(error).toMatchObject({ call: 0, error: { error: { code: "released" } } });
		opened.resolve();
		await peer.next("bound");
		await transported();
		expect(answersTo(peer, 0)).toEqual([]);
		await server.close(context);
	});

	it("a kept call takes the gate's rejection: the parked cause, or unavailable after readyTimeout", async () => {
		const parked = await keptServer({ n: 1, native: true });
		const opened = Promise.withResolvers<void>();
		await parked.reload({ n: 2, native: true, opened: opened.promise, broken: true });
		call(parked.peer, 0, "ping");
		opened.resolve();
		const failed = await parked.peer.next("failed");
		expect(failed.cause).toMatchObject({ kind: "waiting" });
		const rejected = await parked.peer.next("error");
		expect(rejected).toMatchObject({
			call: 0,
			error: { error: { message: expect.stringContaining("broken factory") } },
		});
		await parked.server.close(context);

		const timed = await keptServer({ n: 1, native: true }, { readyTimeout: 60 });
		await timed.reload({ n: 2, native: true, opened: new Promise(() => {}) });
		call(timed.peer, 0, "ping");
		await timed.peer.next("loading");
		const timeout = await timed.peer.next("error");
		// Bounded by readyTimeout (here the new attempt's own deadline fails it first).
		expect(timeout).toMatchObject({
			call: 0,
			error: { error: { code: "unavailable", message: expect.stringContaining("60 ms") } },
		});
		await timed.server.close(context);
	});

	it("a kept call aborted or released by its consumer gets no answer and never runs", async () => {
		const ran: string[] = [];
		const opened = Promise.withResolvers<void>();
		const { server, peer, reload } = await keptServer({ n: 1, native: true, ran });
		await reload({ n: 2, native: true, opened: opened.promise, ran });
		call(peer, 0, "ping");
		call(peer, 1, "ping");
		await peer.next("loading");
		peer.send({ kind: "abort", call: 0 });
		await transported();
		opened.resolve();
		await peer.next("bound");
		expect((await peer.next("result")).call).toBe(1);
		await transported();
		expect(answersTo(peer, 0)).toEqual([]);
		expect(ran).toEqual(["ping"]);
		// A release while kept: the call goes with the hold.
		const second = Promise.withResolvers<void>();
		await reload({ n: 3, native: true, opened: second.promise, ran });
		call(peer, 2, "ping");
		await peer.next("loading");
		peer.send({ kind: "release", hold: 0 });
		await transported();
		second.resolve();
		await transported();
		expect(answersTo(peer, 2)).toEqual([]);
		expect(ran).toEqual(["ping"]);
		await server.close(context);
	});

	it("across a grant change a kept call runs by name: one the new grant lacks fails forbidden", async () => {
		const opened = Promise.withResolvers<void>();
		const { server, peer, reload } = await keptServer({ n: 1, native: true });
		await reload({ n: 2, grant: "b", native: true, opened: opened.promise });
		call(peer, 0, "bump");
		call(peer, 1, "ping");
		await peer.next("loading");
		opened.resolve();
		const fresh = await peer.next("bound");
		expect(fresh.holds[0]!.granted).toEqual([]);
		const missing = await peer.next("error");
		expect(missing).toMatchObject({ call: 0, error: { error: { code: "forbidden" } } });
		const result = await peer.next("result");
		expect([result.call, partValue(result.value!)]).toEqual([1, 2]);
		await server.close(context);
	});

	it("a kept call of a version the new code drops is rejected contract_mismatch with the hold's failed", async () => {
		const opened = Promise.withResolvers<void>();
		const ran: string[] = [];
		const { server, peer, reloadFacet } = await keptServer({ n: 1, native: true });
		const v2 = defineFacet<TestPrincipal>((h) =>
			h.serve(
				KeptV2,
				(_, _principal, _admitted, self) => {
					self.open(
						async () => {
							await opened.promise;
							return null;
						},
						() => {},
					);
					const ping = async () => {
						ran.push("ping");
						return 2;
					};
					return { label: constant({ text: "v2" }), bump: ping, ping };
				},
				KEPT_ADMIT,
			),
		);
		await reloadFacet(v2);
		call(peer, 0, "ping");
		await peer.next("loading");
		opened.resolve();
		const failed = await peer.next("failed");
		expect(failed.cause).toMatchObject({ kind: "waiting", error: { error: { code: "contract_mismatch" } } });
		expect(await peer.next("error")).toMatchObject({ call: 0, error: { error: { code: "contract_mismatch" } } });
		expect(ran).toEqual([]);
		await server.close(context);
	});

	it("a call by the old names crossing the loading on the wire waits at the gate, never not_ready", async () => {
		const opened = Promise.withResolvers<void>();
		const { server, peer, reload } = await keptServer({ n: 1, native: true });
		await reload({ n: 2, native: true, opened: opened.promise });
		// Sent as a consumer sends it before it learns of the `loading`: by the names it was bound with.
		await peer.next("loading");
		call(peer, 0, "bump");
		await transported();
		expect(answersTo(peer, 0)).toEqual([]);
		opened.resolve();
		await peer.next("bound");
		const result = await peer.next("result");
		expect([result.call, partValue(result.value!)]).toEqual([0, 2]);
		await server.close(context);
	});

	it("a revocation racing the rebind ends the kept call with the link: no result", async () => {
		const ran: string[] = [];
		const { server, peer, reload } = await keptServer({ n: 1, native: true, ran });
		await reload({ n: 2, native: true, opened: new Promise(() => {}), ran });
		call(peer, 0, "ping");
		await peer.next("loading");
		server.revoke("owner", context);
		await transported();
		expect(peer.closed).toBe(true);
		expect(answersTo(peer, 0).filter(({ kind }) => kind === "result")).toEqual([]);
		expect(ran).toEqual([]);
		await server.close(context);
	});

	it("a failed unbind still rejects: a live failure answers its calls with the failure, and calls crossing it too", async () => {
		const gate = Promise.withResolvers<void>();
		let self: Self<TestPrincipal> | undefined;
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(
				Kept,
				(_, _principal, _admitted, declared) => {
					self = declared;
					const ping = async () => {
						await gate.promise;
						return 1;
					};
					return { label: constant("v1"), bump: ping, ping };
				},
				KEPT_ADMIT,
			),
		);
		await server.load([{ name: "@test/app", facet }], context);
		const objects = instancesOf(ChordObject, "attempt");
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		const peer = new RawPeer(b);
		await peer.next("hello");
		hold(peer, 0, Kept);
		await peer.next("bound");
		call(peer, 0, "ping");
		await transported();
		failLive(objects, self!, new ChordError({ code: "unavailable", message: "it broke" }));
		const rejected = await peer.next("error");
		expect(rejected).toMatchObject({ call: 0, error: { error: { message: "it broke" } } });
		await peer.next("failed");
		// Told a failure, the hold takes no calls by the old names: one that crossed the `failed` gets that cause.
		call(peer, 1, "ping");
		expect(await peer.next("error")).toMatchObject({ call: 1, error: { error: { message: "it broke" } } });
		gate.resolve();
		await server.close(context);
	});

	it("a call by the old binding's index crossing a fresh bound of another grant is decoded by the old names (audit F4)", async () => {
		const ran: string[] = [];
		const { server, peer, reload } = await keptServer({ n: 1, ran }, { ack: false });
		peer.ack();
		await reload({ n: 2, grant: "b", ran });
		const bound = await peer.next("bound");
		expect(bound.holds[0]!.granted).toEqual([]);
		// Sent before the consumer applied that `bound`: by the old binding's indexes (`bump` is 0, `ping` in the new).
		call(peer, 0, "bump");
		call(peer, 1, "ping");
		await transported();
		expect(answersTo(peer, 0)).toMatchObject([{ kind: "error", error: { error: { code: "forbidden" } } }]);
		expect(answersTo(peer, 1).map((answer) => answer.kind === "result" && partValue(answer.value!))).toEqual([2]);
		expect(ran).toEqual(["ping"]);
		// Applied and acknowledged: now by the new binding's indexes.
		peer.ack();
		peer.send({ kind: "call", call: 2, hold: 0, method: wireNames(Kept).methods.ping! });
		expect(partValue((await peer.next("result")).value!)).toBe(2);
		expect(ran).toEqual(["ping", "ping"]);
		expect(peer.closed).toBe(false);
		await server.close(context);
	});

	it("fences each unacknowledged bound: A, B, C before any ack, a call between is decoded by what its consumer had applied (slice 14 §2.4)", async () => {
		const ran: string[] = [];
		const { server, peer, reload } = await keptServer({ n: 1, ran }, { ack: false });
		peer.ack();
		// A (granted `bump`, acknowledged), then B (granted nothing) and C (`bump` again), neither acknowledged.
		await reload({ n: 2, grant: "b", ran });
		expect((await peer.next("bound")).holds[0]!.granted).toEqual([]);
		await reload({ n: 3, grant: "a", ran });
		// `bump` and its tick `bumper`.
		expect((await peer.next("bound")).holds[0]!.granted).toEqual([0, 1]);
		// Sent before B was applied: index 0 is A's `bump`.
		peer.send({ kind: "call", call: 0, hold: 0, method: 0 });
		expect(partValue((await peer.next("result")).value!)).toBe(3);
		expect(ran).toEqual(["bump"]);
		// B applied and acknowledged, C not yet: index 0 is B's `ping` (one fence would still decode it by A's names).
		peer.ack();
		peer.send({ kind: "call", call: 1, hold: 0, method: 0 });
		expect(partValue((await peer.next("result")).value!)).toBe(3);
		expect(ran).toEqual(["bump", "ping"]);
		// C acknowledged: index 0 is `bump` again.
		peer.ack();
		peer.send({ kind: "call", call: 2, hold: 0, method: 0 });
		expect(partValue((await peer.next("result")).value!)).toBe(3);
		expect(ran).toEqual(["bump", "ping", "bump"]);
		expect(peer.closed).toBe(false);
		await server.close(context);
	});

	it('keeps rebindings under the window (decision "Answers go past the window"): another grant\'s third bound waits for an ack', async () => {
		const { server, peer, reload } = await keptServer({ n: 1 }, { ack: false });
		// The first bound (an answer) and B's rebinding (a push) fill the window.
		await reload({ n: 2, grant: "b" });
		expect((await peer.next("bound")).holds[0]!.granted).toEqual([]);
		await reload({ n: 3, grant: "a" });
		await transported();
		expect(peer.kinds().filter((kind) => kind === "bound")).toEqual([]);
		peer.ack();
		expect((await peer.next("bound")).holds[0]!.granted).toEqual([0, 1]);
		await server.close(context);
	});

	it("drops a fence with the ack of its bound: a consumer that never calls keeps none (GC)", async () => {
		// The live attempt alone: a sealed one keeps the error it was sealed with.
		let self: Self<TestPrincipal> | undefined;
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(
				Kept,
				(_, _principal, _admitted, declared) => {
					self = declared;
					return { label: constant("v1"), bump: async () => 1, ping: async () => 1 };
				},
				KEPT_ADMIT,
			),
		);
		await server.load([{ name: "@test/app", facet }], context);
		const objects = instancesOf(ChordObject, "attempt");
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		// It acknowledges every `bound` and sends no call.
		const peer = new RawPeer(b);
		await peer.next("hello");
		hold(peer, 0, Kept);
		await peer.next("bound");
		// Each failure it is told is what the fence of the next `bound` keeps for calls sent before it.
		const failures: WeakRef<ChordError>[] = [];
		for (let round = 0; round < 4; round++) {
			const error = new ChordError({ code: "unavailable", message: `failure ${round}` });
			failures.push(new WeakRef(error));
			failLive(objects, self!, error);
			await peer.next("failed");
			peer.send({ kind: "retry", hold: 0, hops: 16 });
			await peer.next("bound");
			await transported();
		}
		// Every `bound` was acknowledged: no fence is left to keep what the consumer was told before it. (The last
		// failure is still reachable from this test's own frame, fences or not.)
		await expectCollected(...failures.slice(0, -1));
		await server.close(context);
	});

	it("a call crossing a removal's failed gets the removal's cause, never not_ready (audit F3)", async () => {
		const { server, peer } = await keptServer({ n: 1 });
		await server.reload([], context);
		const failed = await peer.next("failed");
		expect(failed.cause).toMatchObject({ kind: "waiting", error: { error: { code: "unavailable" } } });
		// Sent as a consumer sends it before the `failed` reaches it.
		call(peer, 0, "ping");
		const answer = await peer.next("error");
		expect(answer.error).toEqual(failed.cause.error);
		await server.close(context);
	});

	it("a call crossing a version refusal's failed gets contract_mismatch, never not_ready (audit F3)", async () => {
		const { server, peer, reloadFacet } = await keptServer({ n: 1 });
		// The new code serves version 2 only: the version 1 hold is refused.
		const answer = async () => 2;
		const v2 = defineFacet<TestPrincipal>((h) =>
			h.serve(KeptV2, () => ({ label: constant({ text: "v2" }), bump: answer, ping: answer }), KEPT_ADMIT),
		);
		await reloadFacet(v2);
		const failed = await peer.next("failed");
		expect(failed.cause).toMatchObject({ kind: "waiting", error: { error: { code: "contract_mismatch" } } });
		call(peer, 0, "ping");
		expect(await peer.next("error")).toMatchObject({ call: 0, error: { error: { code: "contract_mismatch" } } });
		await server.close(context);
	});

	describe("through a relay", () => {
		/** `Kept` placed on a session's worker. */
		const PlacedKept = remote("app.placed-kept", {
			version: 1,
			params: { session: str() },
			hostAddress: ({ session }) => Session({ id: session }),
			state: { label: str() },
			methods: { ping: method(undefined, int()) },
		});

		/** Serves `PlacedKept` answering `n` (recorded in `ran`), with a native that opens once `opened` resolves. */
		function servePlacedKept(h: FacetHost<TestPrincipal>, n: number, ran: number[], opened?: Promise<void>): void {
			h.serve(PlacedKept, (_, _principal, self) => {
				self.open(
					async () => {
						await opened;
						return null;
					},
					() => {},
				);
				const ping = async () => {
					ran.push(n);
					return n;
				};
				return { label: constant(`v${n}`), ping };
			});
		}

		it("a worker's restart: the tab's kept call crosses the forwarded loading and is answered by the new code", async () => {
			const ran: number[] = [];
			const { tab, workers, server } = await relayed({ worker: (h) => servePlacedKept(h, 1, ran) });
			const kept = await tab.get(PlacedKept, { session: "S1" }, context);
			const states = statesOf(await kept.state.watch(context));
			const opened = Promise.withResolvers<void>();
			const worker = workers.get("session|S1")!;
			await worker.reload(
				[
					{
						name: "@test/worker",
						facet: defineFacet<TestPrincipal>((h) => servePlacedKept(h, 2, ran, opened.promise)),
					},
				],
				context,
			);
			// Still live during the drain: the call goes out and waits at the worker's gate.
			const answer = kept.ping(context);
			await transported();
			expect(states).toEqual(["loading"]);
			opened.resolve();
			expect(await answer).toBe(2);
			await transported();
			expect(states).toEqual(["loading", "live"]);
			expect(ran).toEqual([2]);
			await server.close(context);
		});

		it("a downstream drop while the call is kept aborts it on the worker: it never runs", async () => {
			const ran: number[] = [];
			const { tab, workers, server, tabLink } = await relayed({ worker: (h) => servePlacedKept(h, 1, ran) });
			const kept = await tab.get(PlacedKept, { session: "S1" }, context);
			const opened = Promise.withResolvers<void>();
			const worker = workers.get("session|S1")!;
			await worker.reload(
				[
					{
						name: "@test/worker",
						facet: defineFacet<TestPrincipal>((h) => servePlacedKept(h, 2, ran, opened.promise)),
					},
				],
				context,
			);
			const answer = rejection(kept.ping(context));
			await transported();
			tabLink.close();
			expect(await answer).toMatchObject({ code: "unavailable" });
			await transported();
			opened.resolve();
			await transported();
			expect(ran).toEqual([]);
			await server.close(context);
		});
	});
});

describe("followed members over a link (ERNDL-1242)", () => {
	it("an unwatched followed member runs nothing and sends nothing over writes; the runs are the watched holders' only", async () => {
		/** The server's runs over five writes with a reader watching the list, and the agent's client when it holds it. */
		const writes = async (agentHolds: boolean) => {
			const world = await followedWorld();
			const reader = await world.client("reader");
			const agent = await world.client("agent");
			const read = await reader.host.get(Board, { board: "b" }, context);
			await read.list.watch(context);
			// The agent holds the board for its calls and never looks at the list.
			const held = agentHolds ? await agent.host.get(Board, { board: "b" }, context) : undefined;
			await transported();
			const before = { runs: world.runs(), bytes: agent.bytes() };
			const store = await world.server.get(Store, {}, context);
			for (let id = 1; id <= 5; id++) await store.add({ board: "b", id, author: "x" }, context);
			await transported();
			const seen = {
				runs: world.runs() - before.runs,
				bytes: agent.bytes() - before.bytes,
				rows: read.list.value.rows,
			};
			if (held !== undefined) {
				expect(() => held.list.value).toThrow("a followed member has a value only while something follows it");
				expect(held.title.value).toBe("b");
				expect(await held.add(6, context)).toBeNull();
			}
			expect(agent.sent.filter((kind) => kind === "follow")).toEqual([]);
			await world.close();
			return seen;
		};
		const alone = await writes(false);
		const beside = await writes(true);
		expect(beside).toEqual(alone);
		// Opened on no rows, the reader's list shows every row that arrives (design §11, "Lists").
		expect([beside.bytes, beside.rows.length]).toEqual([0, 5]);
	});

	it("watching again gives the current value in one frame; unwatching and watching in one turn sends nothing", async () => {
		const world = await followedWorld();
		const client = await world.client("reader");
		const board = await client.host.get(Board, { board: "b" }, context);
		const store = await world.server.get(Store, {}, context);
		await store.add({ board: "b", id: 1, author: "ann" }, context);
		const first = await board.list.watch(context);
		expect(first.value.rows.map(({ id, name }) => [id, name])).toEqual([[1, "ANN"]]);
		await first.stop();
		await transported();
		// Followed, then not.
		expect(client.sent.filter((kind) => kind === "follow")).toEqual(["follow", "follow"]);
		await store.add({ board: "b", id: 2, author: "ben" }, context);
		const again = await board.list.watch(context);
		expect(again.value.rows.map(({ id }) => id)).toEqual([2, 1]);
		await transported();
		const runs = world.runs();
		// A true flip in one turn: the only watch stops and another opens, the member's count goes 1, 0, 1. No message,
		// no pause (the server's read runs nothing again), no frame.
		const stopping = again.stop();
		const flipped = board.list.watch(context);
		await stopping;
		const calls = changesOf(await flipped);
		await transported();
		expect(client.sent.filter((kind) => kind === "follow")).toEqual(["follow", "follow", "follow"]);
		expect(world.runs()).toBe(runs);
		expect(calls).toEqual([]);
		await world.close();
	});

	it.each([
		["full", true],
		["free", false],
	])(
		"a restart while the link's window is %s keeps the rows a following holder loaded: one frame, no failure call",
		async (_window, full) => {
			const world = await followedWorld();
			const store = await world.server.get(Store, {}, context);
			for (let id = 1; id <= 5; id++) await store.add({ board: "b", id, author: "ann" }, context);
			const host = createHost<TestPrincipal>({ onError: () => {} });
			await host.load([], context);
			const codec = testCodec();
			const [toClient, toServer] = memoryLinkPair();
			const send = toServer.send.bind(toServer);
			// The client's acks held back while `holding`: the provider's window fills (K=2).
			let holding = false;
			const held: Uint8Array[] = [];
			toServer.send = (message: Uint8Array) => {
				if (holding && codec.decode(message).kind === "ack") held.push(message);
				else send(message);
			};
			world.server.accept(toClient, { principal: { kind: "guest", session: "x" }, codec }, context);
			host.connect(toServer, { principal: { kind: "server" }, codec }, context);
			const board = await host.get(Board, { board: "b" }, context);
			const watch = await board.list.watch(context);
			const calls: string[] = [];
			watch.start(async (call) => {
				calls.push(call.kind);
			});
			await board.more(context);
			await until(() => board.list.value.rows.length === 4);
			holding = full;
			await store.add({ board: "b", id: 6, author: "ann" }, context);
			await store.add({ board: "b", id: 7, author: "ann" }, context);
			await transported();
			// The hold waits for a slot to send its new `bound`: its consumer still follows the list meanwhile.
			await world.server.reload(
				[{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) }],
				context,
			);
			holding = false;
			for (const message of held.splice(0)) send(message);
			await until(() => board.list.value.rows.length === 6);
			await transported();
			expect(board.list.value.rows.map(({ id }) => id)).toEqual([7, 6, 5, 4, 3, 2]);
			expect(calls).not.toContain("failed");
			await host.close(context);
			await world.close();
		},
	);

	it.each([
		["holds the object first", true],
		["creates the object", false],
	])(
		"a consumer of a version where the member is plain gets it in its bound and stays subscribed without a follow (§27): it %s",
		async (_case, joins) => {
			const Row = obj({ id: int(), at: int(), author: str() });
			const V1 = remote("app.older", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: { notes: obj({ rows: arr(Row), moreAfter: bool() }) },
			});
			const V2 = evolve(V1, (e) => e.state("notes", listOf(Row)));
			const world = await followedWorld();
			await world.server.reload(
				[
					{ name: "@test/followed", facet: defineFacet<TestPrincipal>((h) => serveFollowed(h, world.probe)) },
					{
						name: "@test/older",
						facet: defineFacet<TestPrincipal>((h) =>
							h.serve(
								V2,
								(_params, _principal, self) => ({
									notes: self.list("notes", [[self.get(Store, {}).notes.of, { board: "b" }]], { first: 2 })
										.value,
								}),
								{ accepts: { 1: { state: { notes: (notes) => notes } } } },
							),
						),
					},
				],
				context,
			);
			const store = await world.server.get(Store, {}, context);
			await store.add({ board: "b", id: 1, author: "ann" }, context);
			const [a, b] = memoryLinkPair();
			world.server.accept(a, { principal: { kind: "guest", session: "s" }, codec: testCodec() }, context);
			const peer = new RawPeer(b);
			await peer.next("hello");
			if (joins) {
				// A hold of the current version first, by the same caller (the same object): live, its list paused.
				peer.send({
					kind: "hold",
					hold: 0,
					type: V2.name,
					version: 2,
					fingerprint: V2.fingerprint,
					params: jsonPart({}),
					address: SERVER_ADDRESS,
				});
				const first = await peer.next("bound");
				expect(first.holds[0]!.members).toEqual([]);
				await flushed();
			}
			peer.send({
				kind: "hold",
				hold: 1,
				type: V1.name,
				version: 1,
				fingerprint: V1.fingerprint,
				params: jsonPart({}),
				address: SERVER_ADDRESS,
			});
			const bound = await peer.next("bound");
			expect(bound.holds[0]!.failed).toEqual([]);
			expect(partValue(bound.holds[0]!.members[0]!.value)).toMatchObject({ rows: [{ id: 1 }] });
			// Never followed by a `follow`: the version's promise keeps it subscribed.
			await store.add({ board: "b", id: 2, author: "ann" }, context);
			const state = await peer.next("state");
			expect(state.holds.map(({ hold, members }) => [hold, members.map(({ member }) => member)])).toEqual([
				[1, [0]],
			]);
			expect(peer.kinds()).not.toContain("follow");
			peer.close();
			await world.close();
		},
	);

	it("a hold names what its consumer follows, and a new link's hold names it again: watched members come back live", async () => {
		const world = await followedWorld();
		const client = await world.client("reader");
		const board = await client.host.get(Board, { board: "b" }, context);
		const store = await world.server.get(Store, {}, context);
		const watch = await board.list.watch(context);
		const frames = changesOf(watch);
		client.drop();
		await transported();
		await store.add({ board: "b", id: 1, author: "ann" }, context);
		client.reconnect();
		await until(() => board.state.value.kind === "live" && frames.length > 0);
		await delivered();
		expect(board.list.value.rows.map(({ id }) => id)).toEqual([1]);
		await store.add({ board: "b", id: 2, author: "ann" }, context);
		await until(() => board.list.value.rows.length === 2);
		await world.close();
	});
});

describe("a hold's follows (ERNDL-1242)", () => {
	const Feed = remote("app.feed", {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		state: { items: whileFollowed(int()), title: int() },
	});

	/** A hold of the feed (sorted state: items 0, title 1), with `follows` when given. */
	const hold = (follows?: { members: number[]; n: number }): Message => ({
		kind: "hold",
		hold: 0,
		type: Feed.name,
		version: Feed.version,
		fingerprint: Feed.fingerprint,
		params: jsonPart({}),
		address: SERVER_ADDRESS,
		...(follows === undefined ? {} : { follows }),
	});
	const serve = (h: FacetHost<TestPrincipal>) => h.serve(Feed, () => ({ items: constant(1), title: constant(2) }));

	it("a follow naming no followed member of its version is a protocol error: the link closes", async () => {
		const { peer, errors } = await rawLinked(serve);
		peer.send(hold());
		const bound = await peer.next("bound");
		// Followed nothing: the snapshot has the plain member only, made after no follow set (number 0).
		expect(bound.holds[0]!.members.map(({ member }) => member)).toEqual([1]);
		expect(bound.holds[0]!.follows ?? 0).toBe(0);
		peer.send({ kind: "follow", hold: 0, members: [0], n: 1 });
		const state = await peer.next("state");
		// The fresh start echoes the number of the set that started it.
		expect(state.holds[0]).toMatchObject({ members: [{ member: 0 }], fresh: [{ member: 0, n: 1 }] });
		expect(partValue(state.holds[0]!.members[0]!.ops)).toEqual([["r", 1]]);
		peer.send({ kind: "follow", hold: 0, members: [1], n: 2 });
		await transported();
		expect(peer.closed).toBe(true);
		expect(errors.map((error) => error.kind)).toContain("protocol_error");
	});

	it("checks a hold's own follows where it arrives: one naming a plain member is a protocol error, not a throw", async () => {
		const { peer, errors } = await rawLinked(serve);
		peer.send(hold({ members: [1], n: 1 }));
		await transported();
		expect(peer.closed).toBe(true);
		expect(errors).toEqual([
			expect.objectContaining({
				kind: "protocol_error",
				error: expect.objectContaining({ message: "hold 0: follows 1: no followed member" }),
			}),
		]);
	});

	it("checks a follow sent before the bind where it arrives: one naming a plain member is a protocol error", async () => {
		const { peer, errors } = await rawLinked(serve, { readyTimeout: 1_000 });
		peer.send(hold());
		peer.send({ kind: "follow", hold: 0, members: [1], n: 1 });
		await transported();
		expect(peer.closed).toBe(true);
		expect(errors.map((error) => error.kind)).toEqual(["protocol_error"]);
	});

	it("a bound echoes the follow set it applied before its snapshot, and carries the followed member", async () => {
		const { peer } = await rawLinked(serve);
		peer.send(hold({ members: [0], n: 4 }));
		const bound = await peer.next("bound");
		expect(bound.holds[0]).toMatchObject({ follows: 4, members: [{ member: 0 }, { member: 1 }] });
	});

	it("costs O(members) to start a wide follow of failed members: its list inspections grow with the members", async () => {
		/** The array elements inspected (searches' callbacks, `includes`/`indexOf` scans) while one follow starts `width` failed members. */
		const inspections = async (width: number): Promise<number> => {
			const names = Array.from({ length: width }, (_, at) => `f${String(at).padStart(3, "0")}`);
			const Wide = remote(`app.failing${width}`, {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: Object.fromEntries(names.map((name) => [name, whileFollowed(int())])),
			});
			let fail = (): void => {};
			const { server, peer } = await rawLinked((h) =>
				h.serve(Wide, (_params, _principal, self) => {
					const failing = self.writable(false);
					fail = () => failing.set(true);
					const shared = self.derive([failing], ([fails]) => {
						if (fails) throw new Error("upstream failed");
						return 0;
					});
					return Object.fromEntries(names.map((name) => [name, shared]));
				}),
			);
			peer.send({
				kind: "hold",
				hold: 0,
				type: Wide.name,
				version: Wide.version,
				fingerprint: Wide.fingerprint,
				params: jsonPart({}),
				address: SERVER_ADDRESS,
			});
			await peer.next("bound");
			fail();
			await flushed();
			const counted = countingInspections();
			try {
				peer.send({ kind: "follow", hold: 0, members: names.map((_name, at) => at), n: 1 });
				const state = await peer.next("state");
				expect([state.holds[0]!.failed.length, state.holds[0]!.fresh.length]).toEqual([width, width]);
				return counted.count();
			} finally {
				counted.restore();
				await server.close(context);
			}
		};
		const narrow = await inspections(48);
		const wide = await inspections(96);
		expect(wide, `${narrow} inspections at 48 members, ${wide} at 96`).toBeLessThanOrEqual(2 * narrow + 96);
	});

	it("an unfollow drops the member's ops waiting for a slot: the next state carries none of them", async () => {
		const Counter = remote("app.counter", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { n: whileFollowed(int()), title: int() },
			methods: { bump: method() },
		});
		const server = createHost<TestPrincipal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const facet = defineFacet<TestPrincipal>((h) =>
			h.serve(Counter, (_params, _principal, self) => {
				const count = self.writable(0);
				return {
					n: self.derive([count], ([value]) => value),
					title: constant(1),
					bump: async () => {
						count.set(count.value + 1);
						return null;
					},
				};
			}),
		);
		await server.load([{ name: "@test/app", facet }], context);
		const [a, b] = memoryLinkPair();
		server.accept(a, { principal: { kind: "owner" }, codec: testCodec() }, context);
		const peer = new RawPeer(b, { ack: false });
		await peer.next("hello");
		peer.send({
			kind: "hold",
			hold: 0,
			type: Counter.name,
			version: Counter.version,
			fingerprint: Counter.fingerprint,
			params: jsonPart({}),
			address: SERVER_ADDRESS,
			follows: { members: [0], n: 1 },
		});
		await peer.next("bound");
		// Commits from the server itself: an answer over the link would take a slot. The bound and one state fill the
		// window (K=2, nothing acknowledged): the next bumps' ops wait in the member's pending queue.
		const bump = async (ctx: Ctx<TestPrincipal>) => (await ctx.get(Counter, {})).bump(ctx);
		for (let commit = 0; commit < 3; commit++) await server.root(bump, context, { principal: { kind: "owner" } });
		await peer.next("state");
		peer.send({ kind: "follow", hold: 0, members: [], n: 2 });
		await transported();
		peer.ack();
		peer.ack();
		await transported();
		// Nothing more went out for the hold: its only waiting ops were the unfollowed member's.
		expect(peer.kinds()).toEqual([]);
		await server.close(context);
	});
});

describe('fresh starts and the window (decision "Answers go past the window")', () => {
	/** A hold of board `board` by a raw peer, with `follows` when given. */
	const boardHold = (
		hold: number,
		board: string,
		follows?: { members: number[]; n: number },
	): Extract<Message, { kind: "hold" }> => ({
		kind: "hold",
		hold,
		type: Board.name,
		version: Board.version,
		fingerprint: Board.fingerprint,
		params: jsonPart({ board }),
		address: SERVER_ADDRESS,
		...(follows === undefined ? {} : { follows }),
	});

	/** Its `list` followed: index 0 of the version's sorted state members. */
	const LIST = { members: [0], n: 1 };

	/** A raw guest peer on `world`'s server that acknowledges nothing by itself, after its `hello`. */
	async function slowGuest(world: Awaited<ReturnType<typeof followedWorld>>): Promise<RawPeer> {
		const [a, b] = memoryLinkPair();
		world.server.accept(a, { principal: { kind: "guest", session: "x" }, codec: testCodec() }, context);
		const peer = new RawPeer(b, { ack: false });
		await peer.next("hello");
		return peer;
	}

	// Astra, ERNDL-1476 round 7: a list followed after two plain answers filled the window runs at once, and its rows are
	// a push: no frame until an ack frees a slot, then one fresh start with the real rows.
	it("holds a cold list followed after its bound under the window: it runs at once, rows at the next slot", async () => {
		const world = await followedWorld();
		const store = await world.server.get(Store, {}, context);
		await store.add({ board: "a", id: 27, author: "ann" }, context);
		const peer = await slowGuest(world);
		for (const [hold, board] of ["a", "b"].entries()) {
			peer.send(boardHold(hold, board));
			const bound = await peer.next("bound");
			expect(bound.holds[0]!.members.map(({ member }) => member)).not.toContain(0);
		}
		const before = world.runs();
		peer.send({ kind: "follow", hold: 0, members: [0], n: 1 });
		await transported();
		expect(world.runs()).toBeGreaterThan(before);
		expect(peer.kinds()).toEqual([]);
		peer.ack();
		const state = await peer.next("state");
		expect(state.holds[0]!.fresh).toEqual([{ member: 0, n: 1 }]);
		expect(partValue(state.holds[0]!.members[0]!.ops)).toMatchObject([["r", { rows: [{ id: 27, author: "ann" }] }]]);
		await transported();
		expect(peer.kinds()).toEqual([]);
		await world.close();
	});

	it("carries a page's rows in its first bounds: three boards held with their follows, every list in its bound, no ack", async () => {
		const world = await followedWorld();
		const store = await world.server.get(Store, {}, context);
		for (const [id, board] of ["a", "b", "c"].entries()) await store.add({ board, id, author: "ann" }, context);
		const peer = await slowGuest(world);
		// Three boards in three turns, each naming its list in its hold (ERNDL-1476): three answers past the window.
		for (const [hold, board] of ["a", "b", "c"].entries()) {
			peer.send(boardHold(hold, board, LIST));
			const bound = await peer.next("bound");
			const list = bound.holds[0]!.members.find(({ member }) => member === 0);
			expect(partValue(list!.value)).toMatchObject({ rows: [{ id: hold }] });
		}
		await transported();
		expect(peer.kinds()).toEqual([]);
		await world.close();
	});

	// Re-pinned for ERNDL-1476: this case pinned that a re-hold naming the list bound without it, its rows a fresh start
	// later; a hold's named follows now make its bound (a rebinding's too) wait for and carry them. Its 1477 point, a
	// rebinding's fresh start is a push under the window, is kept by a follow after the bound (`size`).
	it("keeps a rebinding's fresh start under the window: the named list in its bound, a later follow waits", async () => {
		const world = await followedWorld();
		const store = await world.server.get(Store, {}, context);
		await store.add({ board: "b", id: 1, author: "ann" }, context);
		// A relay playing the parent: its origin 1 is a tab that follows the board's list and acknowledges nothing.
		const [a, b] = memoryLinkPair();
		world.server.connect(a, { principal: { kind: "server" }, codec: testCodec() }, context);
		const parent = new RawPeer(b, { ack: false });
		const tabHold = { ...boardHold(0, "b", LIST), origin: 1, principal: { kind: "guest", session: "x" } };
		parent.send(tabHold);
		// The first binding read the list for the hold's follows: its rows are in the bound.
		expect((await parent.next("bound")).holds[0]!.members.map(({ member }) => member)).toContain(0);
		// Another consumer keeps the board live without its list.
		const [c, d] = memoryLinkPair();
		world.server.accept(c, { principal: { kind: "guest", session: "x" }, codec: testCodec() }, context);
		const other = new RawPeer(d);
		other.send(boardHold(0, "b"));
		await other.next("bound");
		// The route denies the tab (the relay releases its hold: the list pauses), then admits it again: behind the
		// fence, the relay's re-hold, marked a rebinding, with the same follow set.
		parent.send({ kind: "release", origin: 1, hold: 0 });
		parent.send({ kind: "ping" });
		await parent.next("pong");
		parent.send({ ...tabHold, rebind: true });
		const again = await parent.next("bound");
		// The re-hold names the list (its `follows`): its bound waits for the list's first outcome and carries it
		// (ERNDL-1476), so nothing of it starts fresh; a follow after the bound is a push (the case below).
		expect(again.holds[0]!.members.map(({ member }) => member)).toContain(0);
		// The tab follows `size` too, after the rebinding: its first value starts fresh, a push.
		parent.send({ kind: "follow", origin: 1, hold: 0, members: [0, 2], n: 2 });
		await transported();
		// The first bound and the rebinding take both slots: the fresh start waits for an ack.
		expect(parent.kinds()).not.toContain("state");
		parent.ack(1);
		expect((await parent.next("state")).holds[0]!.fresh.map(({ n }) => n)).toEqual([2]);
		await world.close();
	});

	it.each([
		["before", true],
		["after", false],
	])(
		"lets a follow newly naming the list %s a rebinding's snapshot wait under the window: one rule, its rows at the ack",
		async (_when, before) => {
			const world = await followedWorld();
			const store = await world.server.get(Store, {}, context);
			await store.add({ board: "b", id: 1, author: "ann" }, context);
			// A relay playing the parent: its origin 1 is a tab that holds the board without its list, acking nothing.
			const [a, b] = memoryLinkPair();
			world.server.connect(a, { principal: { kind: "server" }, codec: testCodec() }, context);
			const parent = new RawPeer(b, { ack: false });
			const tabHold = { ...boardHold(0, "b"), origin: 1, principal: { kind: "guest", session: "x" } };
			parent.send(tabHold);
			await parent.next("bound");
			// Another consumer keeps the board live without its list.
			const [c, d] = memoryLinkPair();
			world.server.accept(c, { principal: { kind: "guest", session: "x" }, codec: testCodec() }, context);
			const other = new RawPeer(d);
			other.send(boardHold(0, "b"));
			await other.next("bound");
			// Denied and admitted again: the relay's re-hold, a rebinding; the tab then follows the list for the first time.
			parent.send({ kind: "release", origin: 1, hold: 0 });
			parent.send({ kind: "ping" });
			await parent.next("pong");
			parent.send({ ...tabHold, rebind: true });
			const follow = () => parent.send({ kind: "follow", origin: 1, hold: 0, members: [0], n: 1 });
			if (before) follow();
			const again = await parent.next("bound");
			if (!before) follow();
			expect(again.holds[0]!.members.map(({ member }) => member)).not.toContain(0);
			await transported();
			// Two in flight (the first bound, the rebinding): the rows are a push and wait, whichever side of the snapshot.
			const fresh = () =>
				parent.received.flatMap((message) =>
					message.kind === "state" ? message.holds.flatMap(({ fresh }) => fresh) : [],
				);
			expect(fresh()).toEqual([]);
			parent.ack(1);
			await transported();
			expect(fresh()).toEqual([{ member: 0, n: 1 }]);
			await world.close();
		},
	);

	// Re-pinned for ERNDL-1476: this case pinned that a hold naming a paused list bound at once without it, its rows a
	// fresh start under the window; a hold's named follows now make its bound wait for and carry them. Its 1477 point, a
	// bound goes past a full window while a fresh start waits for a slot, is kept by a follow after the bound.
	it("a hold joining a live board, its list paused, has the rows in its bound; a later follow waits", async () => {
		const world = await followedWorld();
		const store = await world.server.get(Store, {}, context);
		await store.add({ board: "b", id: 1, author: "ann" }, context);
		const peer = await slowGuest(world);
		// Two boards held without follows, in two turns: two bounds fill the window; board b is live, its list paused.
		for (const [hold, board] of ["b", "c"].entries()) {
			peer.send(boardHold(hold, board));
			await peer.next("bound");
		}
		peer.send(boardHold(2, "b", LIST));
		// Its follows name the list: the bound waits for the list's first outcome (ERNDL-1476) and goes past the window
		// with the rows, though two bounds fill it; nothing of the list starts fresh after it.
		const bound = await peer.next("bound");
		expect(bound.holds.map(({ hold, members }) => [hold, members.map(({ member }) => member)])).toEqual([
			[2, [0, 2]],
		]);
		// Then it follows `size` too: its first value starts fresh, a push waiting for a slot. Three in flight: the second
		// ack frees one.
		peer.send({ kind: "follow", hold: 2, members: [0, 2], n: 2 });
		await transported();
		expect(peer.kinds()).toEqual([]);
		peer.ack();
		await transported();
		expect(peer.kinds()).toEqual([]);
		peer.ack();
		const rows = await peer.next("state");
		expect(rows.holds.map(({ hold, fresh }) => [hold, fresh.map(({ n }) => n)])).toEqual([[2, [2]]]);
		await world.close();
	});
});

describe('the cost of follows (decision "Answers go past the window", linear cost)', () => {
	it("inspects O(N) for two follows of N members on a hold not yet bound: nothing compares a set with the last (Opus's round-5 case)", async () => {
		const { server, peer } = await rawLinked((h) => serveFollowed(h, { boards: 0, mine: 0 }));
		// A version the host does not serve: refused, waiting; its follow sets are kept, checked once it is placed.
		peer.send({
			kind: "hold",
			hold: 0,
			type: Board.name,
			version: 9,
			fingerprint: Board.fingerprint,
			params: jsonPart({ board: "b" }),
			address: SERVER_ADDRESS,
		});
		await peer.next("failed");
		const width = 10_000;
		const first = Array.from({ length: width }, (_, index) => index);
		const second = first.map((index) => index + width);
		const counted = countingInspections();
		try {
			peer.send({ kind: "follow", hold: 0, members: first, n: 1 });
			peer.send({ kind: "follow", hold: 0, members: second, n: 2 });
			await transported();
			expect(counted.count()).toBeLessThanOrEqual(2 * width);
		} finally {
			counted.restore();
		}
		expect(peer.closed).toBe(false);
		await server.close(context);
	});

	it("reads none of the previous set when a follow adds a member on a hold waiting to rebind (Astra's round-5 case)", async () => {
		const state = Object.fromEntries("abcdefgh".split("").map((name) => [name, whileFollowed(int())]));
		const Eight = remote("test.eight", { version: 1, params: {}, hostAddress: () => Server(), state });
		const { server, peer } = await rawLinked(
			(h) => h.serve(Eight, () => Object.fromEntries("abcdefgh".split("").map((name, at) => [name, constant(at)]))),
			{ ack: false },
		);
		const eight = {
			kind: "hold",
			type: Eight.name,
			version: Eight.version,
			fingerprint: Eight.fingerprint,
			params: jsonPart({}),
			address: SERVER_ADDRESS,
		} as const;
		// Two first bounds fill the window: hold 3, marked a rebinding, waits for a slot while its follows change.
		for (const hold of [1, 2]) {
			peer.send({ ...eight, hold });
			await peer.next("bound");
		}
		let reads = 0;
		let counting = false;
		const follow = Hold.prototype.follow;
		Hold.prototype.follow = function (this: Hold, members: readonly number[], n: number) {
			// The first set, watched: every index read of it while the second follow is handled counts.
			const watched =
				n === 1
					? new Proxy(members, {
							get(target, key, receiver) {
								if (counting && typeof key === "string" && /^\d+$/.test(key)) reads++;
								return Reflect.get(target, key, receiver);
							},
						})
					: members;
			counting = n === 2;
			try {
				return follow.call(this, watched, n);
			} finally {
				counting = false;
			}
		};
		try {
			peer.send({ ...eight, hold: 3, rebind: true });
			peer.send({ kind: "follow", hold: 3, members: [0, 1, 2, 3, 4, 5, 6], n: 1 });
			peer.send({ kind: "follow", hold: 3, members: [0, 1, 2, 3, 4, 5, 6, 7], n: 2 });
			await transported();
			expect(peer.closed).toBe(false);
			expect(reads).toBe(0);
		} finally {
			Hold.prototype.follow = follow;
		}
		await server.close(context);
	});
});

/**
 * Counts the array elements inspected from now until `restore`: each call of a search's callback (`find`, `findIndex`,
 * `some`, `every`, `filter`) and each element an `includes` or `indexOf` passes, anywhere in the process. A cost guard
 * for nested scans: counted work must grow with its input, not its square.
 */
function countingInspections(): { count(): number; restore(): void } {
	let inspected = 0;
	const prototype = Array.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
	const originals = new Map<string, (...args: unknown[]) => unknown>();
	for (const name of ["find", "findIndex", "some", "every", "filter"]) {
		const original = prototype[name]!;
		originals.set(name, original);
		prototype[name] = function (this: unknown[], callback: unknown, thisArg: unknown) {
			const counted = (...args: unknown[]) => {
				inspected++;
				return (callback as (...args: unknown[]) => unknown).apply(thisArg, args);
			};
			return original.call(this, counted);
		};
	}
	for (const name of ["includes", "indexOf"]) {
		const original = prototype[name]!;
		originals.set(name, original);
		prototype[name] = function (this: unknown[], ...args: unknown[]) {
			const found = original.apply(this, args) as number | boolean;
			inspected += typeof found === "number" && found >= 0 ? found + 1 : this.length;
			return found;
		};
	}
	return {
		count: () => inspected,
		restore: () => {
			for (const [name, original] of originals) prototype[name] = original;
		},
	};
}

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

	it("over a link: refused at the provider (its hold keeps the refusal) broken by the provider's placement, it keeps none of that code once replaced", async () => {
		const server = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		const code = await (async () => {
			const { plugins, code } = provider(0);
			await server.load(plugins, context);
			return code;
		})();
		const client = createHost({ onError: () => {} });
		await client.load([], context);
		const [toClient, toServer] = memoryLinkPair();
		server.accept(toClient, { principal: { kind: "owner" } }, context);
		client.connect(toServer, { principal: { kind: "server" } }, context);
		try {
			const ref = client.hold(Placed, {}, context);
			await waitFor(() => expect(ref.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } }));
			await server.reload(provider(1).plugins, context);
			await expectCollected(code);
			expect(ref.state.value).toMatchObject({ kind: "failed", cause: { kind: "broken" } });
			ref.release();
		} finally {
			await client.close(context);
			await server.close(context);
		}
	});
});
