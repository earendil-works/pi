import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { describe, expect, it, vi } from "vitest";
import {
	BACKGROUND_CONTEXT as context,
	createContextKey,
	withContextValue,
	withTelemetry,
} from "../../src/context/index.ts";
import { hostKind, int, local, method, remote, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, type Host, type Reference } from "../../src/host/index.ts";
import { type Link, memoryLinkPair } from "../../src/link/index.ts";
import { jsonPart } from "../../src/link/internal.ts";
import { constant } from "../../src/state/index.ts";
import {
	addNote,
	bindHold,
	EDITOR,
	expectCollected,
	fakeTimers,
	flushed,
	forEachCodec,
	grantOf,
	NOTES_GRANTED,
	PlacedNotes,
	type RawPeer,
	type Resolved,
	rawWorkers,
	rejection,
	relayed,
	Server,
	Session,
	serveNotes,
	type TestPrincipal,
	transported,
} from "../support.ts";
import { waitFor } from "../wait-for.ts";

/**
 * `resolved` whose `refused` and whose link's close by this host are told to `seen`, in order; `closed` runs right after
 * that close, as a close listener the resolver hears in the same step.
 */
function telling(resolved: Resolved, seen: string[], closed?: () => void): Resolved {
	const { link } = resolved;
	const told: Link = {
		send: (message) => link.send(message),
		onMessage: (listener) => link.onMessage(listener),
		onClose: (listener) => link.onClose(listener),
		close: () => {
			seen.push("closed");
			link.close();
			closed?.();
		},
	};
	return { ...resolved, link: told, refused: () => seen.push("refused") };
}

/** Advances fake time by `ms`, then lets links and promises settle. */
async function elapse(ms: number): Promise<void> {
	await vi.advanceTimersByTimeAsync(ms);
	await transported();
}

forEachCodec(() => {
	describe("route admission", () => {
		it("runs one resolve per address, shared by the holds that wait for it (race 1)", async () => {
			const { tab, resolves, workers } = await relayed();
			const [one, two] = await Promise.all([
				tab.get(PlacedNotes, { session: "S1" }, context),
				tab.get(PlacedNotes, { session: "S1" }, context),
			]);
			expect(resolves).toEqual(["session|S1"]);
			await addNote(workers.get("session|S1")!, "S1", "a");
			await transported();
			expect(one.notes.value).toEqual([{ text: "a" }]);
			expect(two.notes.value).toEqual([{ text: "a" }]);
			await tab.get(PlacedNotes, { session: "S2" }, context);
			expect(resolves).toEqual(["session|S1", "session|S2"]);
		});

		it("authorizes every hold with its principal: a refusal is broken forbidden, other principals still resolve (race 4)", async () => {
			const authorize = (principal: TestPrincipal, address: { readonly key: string }) =>
				principal.kind === "owner" ||
				(principal.kind === "guest" && address.key === `session|${principal.session}`);
			const guest = await relayed({ tab: { kind: "guest", session: "S1" }, authorize });
			expect(await rejection(guest.tab.get(PlacedNotes, { session: "S2" }, context))).toEqual({
				code: "forbidden",
				message: "session|S2: not authorized",
			});
			expect(guest.resolves).toEqual([]);
			expect(grantOf(await guest.tab.get(PlacedNotes, { session: "S1" }, context))).toEqual([]);
			const owner = await relayed({ authorize });
			expect(grantOf(await owner.tab.get(PlacedNotes, { session: "S2" }, context))).toEqual(NOTES_GRANTED);
		});

		it("ref.retry() holds a refused hold again: authorize admitting it later, over a link and on this host (audit)", async () => {
			let admit = false;
			const { tab, server } = await relayed({ authorize: () => admit });
			const overLink = tab.hold(PlacedNotes, { session: "S1" }, context);
			const here = server.hold(PlacedNotes, { session: "S2" }, context);
			await transported();
			for (const ref of [overLink, here]) {
				expect(ref.state.value).toMatchObject({
					kind: "failed",
					cause: { kind: "broken", error: { code: "forbidden" } },
				});
			}
			admit = true;
			overLink.retry();
			here.retry();
			await transported();
			expect(overLink.state.value).toEqual({ kind: "live" });
			expect(here.state.value).toEqual({ kind: "live" });
		});

		it("ref.retry() of a reference refused on this host after host.close ends it released, nothing resolved (audit)", async () => {
			let admit = false;
			const { server, resolves } = await relayed({ authorize: () => admit });
			const ref = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(ref.state.value).toMatchObject({ kind: "failed", cause: { error: { code: "forbidden" } } });
			await server.close(context);
			admit = true;
			ref.retry();
			await transported();
			expect(ref.state.value).toMatchObject({ kind: "ended", error: { code: "released", reason: "closed" } });
			expect(resolves).toEqual([]);
		});

		it("fails a hold broken with what authorize throws", async () => {
			const { tab } = await relayed({
				authorize: () => {
					throw new Error("authorize threw");
				},
			});
			expect(await rejection(tab.get(PlacedNotes, { session: "S1" }, context))).toMatchObject({
				message: "app.placed-notes: authorize threw",
			});
		});

		it("fails a hold broken invalid/host_address for an address whose params do not fit the kind", async () => {
			const Misplaced = remote("app.misplaced", {
				version: 1,
				params: { n: int() },
				// An address of the right kind with params of the wrong type, as a buggy `hostAddress` could compute.
				hostAddress: ({ n }) => ({ kind: "session", params: { id: n }, key: "" }) as never,
				state: { n: int() },
			});
			const { tab, resolves } = await relayed();
			expect(await rejection(tab.get(Misplaced, { n: 1 }, context))).toMatchObject({
				code: "invalid",
				reason: "host_address",
			});
			expect(resolves).toEqual([]);
		});
	});

	describe("resolve failures and re-resolves (no timer, slice 10 R2)", () => {
		fakeTimers();

		it("a rejected resolve fails its holders waiting with its error, is reported, and runs no timer (race 2)", async () => {
			let attempts = 0;
			const { tab, server, errors } = await relayed({
				resolve: async () => {
					attempts++;
					throw new Error("no worker");
				},
			});
			// One relayed from the tab, one the server's own.
			const notes = tab.hold(PlacedNotes, { session: "S1" }, context);
			const own = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			for (const ref of [notes, own]) {
				expect(ref.state.value).toMatchObject({
					kind: "failed",
					cause: { kind: "waiting", error: { code: "unavailable", message: "session|S1: no worker" } },
				});
			}
			expect(errors.server).toMatchObject([{ kind: "resolve_failed", address: "session|S1" }]);
			await elapse(120_000);
			expect(attempts).toBe(1);
		});

		it("a new hold resolves a failed address again; the earlier holders bind on its link without a re-hold (Q1)", async () => {
			let fail = true;
			const { tab, resolves } = await relayed({
				resolve: async (_address, worker) => {
					if (fail) throw new Error("no worker");
					return worker();
				},
			});
			const first = tab.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(first.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
			fail = false;
			const second = tab.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(resolves).toEqual(["session|S1"]);
			expect([first.state.value, second.state.value]).toEqual([{ kind: "live" }, { kind: "live" }]);
		});

		it("RouteHandle.retry resolves a failed address now; a retry of an address nobody holds keeps nothing", async () => {
			let fail = true;
			const { tab, route, resolves } = await relayed({
				resolve: async (_address, worker) => {
					if (fail) throw new Error("no worker");
					return worker();
				},
			});
			const notes = tab.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			fail = false;
			route.retry(Session({ id: "S1" }));
			route.retry(Session({ id: "S9" }));
			await transported();
			expect(notes.state.value).toEqual({ kind: "live" });
			expect(resolves).toEqual(["session|S1"]);
		});

		// ERNDL-1293 round 2 (Astra M2): the resolve settled its holders after the report, undoing a suspension the
		// host's `onError` had made.
		it("settles before it reports: an onError that suspends the address on resolve_failed leaves every holder suspended", async () => {
			let reports = 0;
			const server = createHost<TestPrincipal>({
				address: Server(),
				principal: { kind: "server" },
				onError: (error) => {
					if (error.kind !== "resolve_failed") return;
					reports++;
					route.suspend(Session({ id: "S1" }));
				},
			});
			const route = server.route(
				Session,
				{
					authorize: () => true,
					resolve: async () => {
						throw new Error("start failed");
					},
				},
				context,
			);
			await server.load([], context);
			const first = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			const second = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			for (const ref of [first, second]) {
				expect(ref.state.value).toMatchObject({
					kind: "failed",
					cause: { kind: "waiting", error: { message: "session|S1: suspended" } },
				});
			}
			expect(reports).toBe(1);
			await server.close(context);
		});

		it("a returned link closed already fails the holders", async () => {
			const { tab } = await relayed({
				resolve: async (address) => {
					const [a, b] = memoryLinkPair();
					b.close();
					await flushed();
					return { link: a, principal: { kind: "worker", session: address.params.id } };
				},
			});
			const notes = tab.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(notes.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { message: "session|S1: the link closed before its handshake" } },
			});
		});

		it("a link closing before its handshake fails its holders: no re-resolve loop over a worker dying at start", async () => {
			let attempts = 0;
			const { tab } = await relayed({
				resolve: async (address) => {
					attempts++;
					const [a, b] = memoryLinkPair();
					setTimeout(() => b.close(), 10);
					return { link: a, principal: { kind: "worker", session: address.params.id } };
				},
			});
			const notes = tab.hold(PlacedNotes, { session: "S1" }, context);
			await elapse(10);
			expect(notes.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
			await elapse(120_000);
			expect(attempts).toBe(1);
		});

		it("a dropped link that completed its handshake resolves again at once, once (race 6)", async () => {
			const { tab, resolves, routeLinks, workers } = await relayed();
			const notes = await tab.get(PlacedNotes, { session: "S1" }, context);
			const first = workers.get("session|S1")!;
			routeLinks[0]!.close();
			await transported();
			expect(resolves).toEqual(["session|S1", "session|S1"]);
			expect(workers.get("session|S1")).not.toBe(first);
			expect(notes.state.value).toEqual({ kind: "live" });
			await addNote(workers.get("session|S1")!, "S1", "fresh");
			await transported();
			expect(notes.notes.value).toEqual([{ text: "fresh" }]);
		});

		it("a link whose peer never greets closes after 30 s of silence and fails its holders", async () => {
			// The heartbeat's timer too, before the hosts start it.
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"], now: 0 });
			let attempts = 0;
			const { tab } = await relayed({
				resolve: async (address) => {
					attempts++;
					// Its other end is never read: no hello, no close.
					const [a] = memoryLinkPair();
					return { link: a, principal: { kind: "worker", session: address.params.id } };
				},
			});
			const notes = tab.hold(PlacedNotes, { session: "S1" }, context);
			await elapse(29_000);
			expect(notes.state.value).toEqual({ kind: "loading" });
			// The heartbeat checks every 1.5 s: the silent link closes within it.
			await elapse(2_500);
			expect(notes.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
			await elapse(120_000);
			expect(attempts).toBe(1);
		});

		it("an address without holds is not resolved again after its link drops", async () => {
			const { tab, resolves, routeLinks } = await relayed();
			const notes = await tab.get(PlacedNotes, { session: "S1" }, context);
			notes.release();
			await transported();
			routeLinks[0]!.close();
			await elapse(60_000);
			expect(resolves).toEqual(["session|S1"]);
		});

		it("a resolve whose holds were all released meanwhile finishes and its link is kept (race 3)", async () => {
			let finish: () => void = () => {};
			const { tab, resolves, routeLinks, server } = await relayed({
				resolve: async (_address, worker) => {
					await new Promise<void>((resolve) => {
						finish = resolve;
					});
					return worker();
				},
			});
			const notes = tab.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			notes.release();
			await transported();
			finish();
			await transported();
			expect(resolves).toEqual(["session|S1"]);
			let closed = false;
			routeLinks[0]!.onClose(() => {
				closed = true;
			});
			await elapse(60_000);
			expect(closed).toBe(false);
			// The kept link serves the next hold without a resolve.
			await tab.get(PlacedNotes, { session: "S1" }, context);
			expect(resolves).toEqual(["session|S1"]);
			await server.close(context);
			expect(closed).toBe(true);
		});
	});

	describe("RouteHandle.suspend (R1, Q3)", () => {
		it("resolves nothing while held: the holders fail waiting suspended once the link is gone; retry lifts it", async () => {
			const { tab, route, resolves, routeLinks } = await relayed();
			const notes = await tab.get(PlacedNotes, { session: "S1" }, context);
			route.suspend(Session({ id: "S1" }));
			expect(notes.state.value).toEqual({ kind: "live" });
			routeLinks[0]!.close();
			await transported();
			expect(notes.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { code: "unavailable", message: "session|S1: suspended" } },
			});
			const another = tab.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(another.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
			expect(resolves).toEqual(["session|S1"]);
			route.retry(Session({ id: "S1" }));
			await transported();
			expect(resolves).toEqual(["session|S1", "session|S1"]);
			expect([notes.state.value, another.state.value]).toEqual([{ kind: "live" }, { kind: "live" }]);
		});

		it("goes with the last holder: a later hold resolves on demand; an unheld address is never suspended", async () => {
			const { tab, route, resolves, routeLinks } = await relayed();
			const notes = await tab.get(PlacedNotes, { session: "S1" }, context);
			route.suspend(Session({ id: "S1" }));
			routeLinks[0]!.close();
			await transported();
			notes.release();
			await transported();
			route.suspend(Session({ id: "S1" }));
			await tab.get(PlacedNotes, { session: "S1" }, context);
			expect(resolves).toEqual(["session|S1", "session|S1"]);
		});

		// ERNDL-1293: a stop asked while the address's worker started (the suspension) was served by the link its start
		// returned until the stop closed it.
		it("refuses the link a resolve returns while its address is still suspended: `refused`, then the close; nothing is served, the holders wait suspended until retry", async () => {
			const gate = Promise.withResolvers<void>();
			const seen: string[] = [];
			const { server, route, resolves, workers } = await relayed({
				resolve: async (_address, made) => {
					if (seen.length > 0) return telling(made(), seen);
					await gate.promise;
					return telling(made(), seen);
				},
			});
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			route.suspend(Session({ id: "S1" }));
			gate.resolve();
			await transported();
			expect(seen).toEqual(["refused", "closed"]);
			expect(notes.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { code: "unavailable", message: "session|S1: suspended" } },
			});
			expect(workers.get("session|S1")!.activity.value.references).toBe(0);
			route.retry(Session({ id: "S1" }));
			await transported();
			expect(resolves).toEqual(["session|S1", "session|S1"]);
			expect(notes.state.value).toEqual({ kind: "live" });
			// Never told for a link the route takes.
			expect(seen).toEqual(["refused", "closed"]);
			await server.close(context);
		});

		it("a retry in the refused link's close listener resolves again: the holders wait loading, not suspended, and bind its link", async () => {
			const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
			const seen: string[] = [];
			const retry = () => route.retry(Session({ id: "S1" }));
			const { server, route, resolves } = await relayed({
				resolve: async (_address, made) => {
					const first = resolves.length === 0;
					await gates[first ? 0 : 1]!.promise;
					return first ? telling(made(), seen, retry) : made();
				},
			});
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			route.suspend(Session({ id: "S1" }));
			gates[0]!.resolve();
			await transported();
			expect(seen).toEqual(["refused", "closed"]);
			expect(notes.state.value).toEqual({ kind: "loading" });
			gates[1]!.resolve();
			await transported();
			expect(resolves).toEqual(["session|S1", "session|S1"]);
			expect(notes.state.value).toEqual({ kind: "live" });
			await server.close(context);
		});

		it("a release and a new hold in the refused link's close listener: the new hold resolves on its own record, untouched by the refusal", async () => {
			const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
			const seen: string[] = [];
			let later: Reference<typeof PlacedNotes> | undefined;
			const { server, route, resolves } = await relayed({
				resolve: async (_address, made) => {
					const first = resolves.length === 0;
					await gates[first ? 0 : 1]!.promise;
					if (!first) return made();
					return telling(made(), seen, () => {
						notes.release();
						later = server.hold(PlacedNotes, { session: "S1" }, context);
					});
				},
			});
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			route.suspend(Session({ id: "S1" }));
			gates[0]!.resolve();
			await transported();
			expect(seen).toEqual(["refused", "closed"]);
			expect(later?.state.value).toEqual({ kind: "loading" });
			gates[1]!.resolve();
			await transported();
			expect(resolves).toEqual(["session|S1", "session|S1"]);
			expect(later?.state.value).toEqual({ kind: "live" });
			await server.close(context);
		});

		// ERNDL-1293 round 1 (Opus M1, Fable M1): a start that failed while a stop waited was reported `resolve_failed` and
		// recorded as the address's failure.
		it("tells whether it suspended: true for a held address, false for one nobody holds (nothing kept)", async () => {
			const { server, route } = await relayed();
			const notes = await server.get(PlacedNotes, { session: "S1" }, context);
			expect(route.suspend(Session({ id: "S1" }))).toBe(true);
			expect(route.suspend(Session({ id: "S2" }))).toBe(false);
			notes.release();
			await server.close(context);
		});

		// ERNDL-1293 round 2 (Astra M1, D120): a rejection of a resolve stopped while it ran failed the route once the
		// suspension was lifted (a retry, or the last release and a new hold), though the starter had stopped it.
		it("a rejection of a resolve that ran under a suspension lifted since resolves again: by retry, by the last release and a new hold; nothing reported", async () => {
			for (const lift of ["retry", "release"] as const) {
				const gate = Promise.withResolvers<void>();
				let attempts = 0;
				const { server, route, resolves, errors } = await relayed({
					resolve: async (_address, made) => {
						if (attempts++ > 0) return made();
						await gate.promise;
						throw new Error("the worker died before its link");
					},
				});
				let notes = server.hold(PlacedNotes, { session: "S1" }, context);
				await transported();
				route.suspend(Session({ id: "S1" }));
				if (lift === "retry") {
					route.retry(Session({ id: "S1" }));
				} else {
					notes.release();
					notes = server.hold(PlacedNotes, { session: "S1" }, context);
				}
				gate.resolve();
				await transported();
				expect([lift, attempts, resolves, errors.server]).toEqual([lift, 2, ["session|S1"], []]);
				expect(notes.state.value).toEqual({ kind: "live" });
				await server.close(context);
			}
		});

		// ERNDL-1293 round 3 (Opus M1, D131 (a)): the link was taken with nobody holding the address, so the stop that
		// suspended it was undone by the last release alone.
		it("a link of a resolve that ran under a suspension the last release lifted, nobody holding the address now, is refused and the address goes", async () => {
			const gate = Promise.withResolvers<void>();
			const seen: string[] = [];
			const { server, route, resolves } = await relayed({
				resolve: async (_address, made) => {
					await gate.promise;
					return telling(made(), seen);
				},
			});
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			route.suspend(Session({ id: "S1" }));
			notes.release();
			gate.resolve();
			await transported();
			expect(seen).toEqual(["refused", "closed"]);
			// Nothing kept: a suspension made now has no address to keep; a new hold resolves anew.
			expect(route.suspend(Session({ id: "S1" }))).toBe(false);
			const again = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect([resolves.length, again.state.value]).toEqual([2, { kind: "live" }]);
			await server.close(context);
		});

		// ERNDL-1293 round 4 (Astra): the cleanup of the refused, now unheld record deleted the record a hold made in
		// `refused` or the link's close listener had made for the address, so `suspend` no longer found its holder and
		// another hold started a resolve beside the running one.
		for (const inCallback of ["refused", "close"] as const) {
			it(`a hold made in the refused link's ${inCallback} after the last release keeps its own record: suspended by suspend, joined by later holds`, async () => {
				const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
				let attempts = 0;
				let replacement: Reference<typeof PlacedNotes> | undefined;
				const swap = () => {
					notes.release();
					replacement = server.hold(PlacedNotes, { session: "S1" }, context);
				};
				const { server, route } = await relayed({
					resolve: async (_address, made) => {
						const attempt = attempts++;
						const gate = gates[attempt];
						if (gate !== undefined) await gate.promise;
						const resolved = made();
						if (attempt > 0) return resolved;
						if (inCallback === "refused") return { ...resolved, refused: swap };
						const { link } = resolved;
						const closing: Link = {
							send: (message) => link.send(message),
							onMessage: (listener) => link.onMessage(listener),
							onClose: (listener) => link.onClose(listener),
							close: () => {
								link.close();
								swap();
							},
						};
						return { ...resolved, link: closing };
					},
				});
				const notes = server.hold(PlacedNotes, { session: "S1" }, context);
				await transported();
				expect(route.suspend(Session({ id: "S1" }))).toBe(true);
				gates[0]!.resolve();
				await transported();
				// The replacement's resolve runs on its own record: a later hold joins it, `suspend` finds its holder.
				const joined = server.hold(PlacedNotes, { session: "S1" }, context);
				await transported();
				expect(attempts).toBe(2);
				expect(route.suspend(Session({ id: "S1" }))).toBe(true);
				gates[1]!.resolve();
				await transported();
				for (const ref of [replacement!, joined]) {
					expect(ref.state.value).toMatchObject({ cause: { error: { message: "session|S1: suspended" } } });
				}
				route.retry(Session({ id: "S1" }));
				await transported();
				expect([attempts, replacement!.state.value.kind, joined.state.value.kind]).toEqual([3, "live", "live"]);
				await server.close(context);
			});
		}

		it("a rejection after a lifted suspension with nobody holding the address keeps nothing; the next resolve's own rejection is a failure", async () => {
			const gate = Promise.withResolvers<void>();
			let attempts = 0;
			const { server, route, errors } = await relayed({
				resolve: async () => {
					attempts++;
					if (attempts === 1) await gate.promise;
					throw new Error(`start ${attempts} failed`);
				},
			});
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			route.suspend(Session({ id: "S1" }));
			notes.release();
			gate.resolve();
			await transported();
			// Nothing kept: a suspension made now has no address to keep.
			expect([attempts, errors.server, route.suspend(Session({ id: "S1" }))]).toEqual([1, [], false]);
			// A new hold starts a new resolve, which ran under no suspension: its rejection is a failure, once.
			const again = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(attempts).toBe(2);
			expect(errors.server).toMatchObject([{ kind: "resolve_failed", address: "session|S1" }]);
			expect(again.state.value).toMatchObject({
				kind: "failed",
				cause: { error: { message: "session|S1: start 2 failed" } },
			});
			await server.close(context);
		});

		it("the resolve made after a lift starts with no suspension of its own: its rejection is a failure, not another resolve", async () => {
			const gate = Promise.withResolvers<void>();
			let attempts = 0;
			const { server, route, errors } = await relayed({
				resolve: async () => {
					attempts++;
					if (attempts === 1) await gate.promise;
					throw new Error(`start ${attempts} failed`);
				},
			});
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			route.suspend(Session({ id: "S1" }));
			route.retry(Session({ id: "S1" }));
			gate.resolve();
			await transported();
			expect(attempts).toBe(2);
			expect(errors.server).toMatchObject([{ kind: "resolve_failed", address: "session|S1" }]);
			expect(notes.state.value).toMatchObject({
				kind: "failed",
				cause: { error: { message: "session|S1: start 2 failed" } },
			});
			await server.close(context);
		});

		it("a rejection that completes while its address is still suspended served nobody: not reported, the holders wait suspended until retry", async () => {
			const gate = Promise.withResolvers<void>();
			let attempts = 0;
			const { server, route, errors } = await relayed({
				resolve: async (_address, made) => {
					if (attempts++ > 0) return made();
					await gate.promise;
					throw new Error("the worker died before its link");
				},
			});
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			route.suspend(Session({ id: "S1" }));
			gate.resolve();
			await transported();
			expect(errors.server).toEqual([]);
			expect(notes.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { code: "unavailable", message: "session|S1: suspended" } },
			});
			route.retry(Session({ id: "S1" }));
			await transported();
			expect(notes.state.value).toEqual({ kind: "live" });
			await server.close(context);
		});

		it("a suspension lifted while the resolve runs takes its link: a retry, or the last holder's release and a new hold (one resolve, its link serves the new holder)", async () => {
			const gate = Promise.withResolvers<void>();
			const seen: string[] = [];
			const { server, route, resolves } = await relayed({
				resolve: async (_address, made) => {
					await gate.promise;
					return telling(made(), seen);
				},
			});
			const retried = server.hold(PlacedNotes, { session: "S1" }, context);
			const released = server.hold(PlacedNotes, { session: "S2" }, context);
			await transported();
			route.suspend(Session({ id: "S1" }));
			route.suspend(Session({ id: "S2" }));
			route.retry(Session({ id: "S1" }));
			released.release();
			const again = server.hold(PlacedNotes, { session: "S2" }, context);
			gate.resolve();
			await transported();
			expect(resolves.sort()).toEqual(["session|S1", "session|S2"]);
			expect([retried.state.value, again.state.value]).toEqual([{ kind: "live" }, { kind: "live" }]);
			expect(seen).toEqual([]);
			await server.close(context);
		});
	});

	describe("RouteHandle.recover", () => {
		it("clears a failure and resolves a held address now; an unheld address keeps nothing", async () => {
			let fail = true;
			const { server, route, resolves } = await relayed({
				resolve: async (_address, worker) => {
					if (fail) throw new Error("no worker");
					return worker();
				},
			});
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(notes.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
			fail = false;
			route.recover(Session({ id: "S1" }));
			route.recover(Session({ id: "S9" }));
			await transported();
			expect(notes.state.value).toEqual({ kind: "live" });
			expect(resolves).toEqual(["session|S1"]);
			await server.close(context);
		});

		it("never ends a suspension: a suspended failed address stays suspended, retry lifts it", async () => {
			let fail = false;
			const { server, route, resolves, routeLinks } = await relayed({
				resolve: async (_address, worker) => {
					if (fail) throw new Error("no worker");
					return worker();
				},
			});
			const notes = await server.get(PlacedNotes, { session: "S1" }, context);
			route.suspend(Session({ id: "S1" }));
			routeLinks[0]!.close();
			await transported();
			route.recover(Session({ id: "S1" }));
			await transported();
			expect(notes.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { message: "session|S1: suspended" } },
			});
			expect(resolves).toEqual(["session|S1"]);
			// A failed address suspended since: recover leaves it as it is, retry lifts both.
			fail = true;
			route.retry(Session({ id: "S1" }));
			await transported();
			route.suspend(Session({ id: "S1" }));
			fail = false;
			route.recover(Session({ id: "S1" }));
			await transported();
			expect(notes.state.value).toMatchObject({ cause: { error: { message: "session|S1: suspended" } } });
			route.retry(Session({ id: "S1" }));
			await transported();
			expect(notes.state.value).toEqual({ kind: "live" });
			await server.close(context);
		});
	});

	describe("host.close during a resolve (race 7)", () => {
		it("aborts the resolve's context and refuses a link returned afterwards: `refused`, then the close", async () => {
			let routing: AbortSignal | undefined;
			let finish: () => void = () => {};
			const seen: string[] = [];
			const { tab, server, routeLinks } = await relayed({
				resolve: async (_address, worker, context) => {
					routing = context.abortSignal;
					await new Promise<void>((resolve) => {
						finish = resolve;
					});
					return telling(worker(), seen);
				},
			});
			tab.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(routing?.aborted).toBe(false);
			await server.close(context);
			expect(routing?.aborted).toBe(true);
			finish();
			await transported();
			expect(seen).toEqual(["refused", "closed"]);
			let closed = false;
			routeLinks[0]!.onClose(() => {
				closed = true;
			});
			expect(closed).toBe(true);
		});
	});

	describe("declaring routes", () => {
		it("is done before load, once per kind", async () => {
			const host = createHost<TestPrincipal>({ onError: () => {} });
			const options = { authorize: () => true, resolve: () => new Promise<never>(() => {}) };
			host.route(Session, options, context);
			expect(() => host.route(Session, options, context)).toThrow("route: session is routed already");
			await host.load([], context);
			expect(() => host.route(hostKind("other"), options, context)).toThrow(
				"route: routes are declared before load",
			);
		});
	});

	describe("a route's context", () => {
		it("is the parent of its resolves and of the work arriving on its links", async () => {
			const App = createContextKey<string>("app");
			const Who = remote("app.who", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				methods: { app: method(undefined, str()) },
			});
			const resolved: (string | undefined)[] = [];
			let worker: Host<TestPrincipal> | undefined;
			const server = createHost<TestPrincipal>({
				address: Server(),
				principal: { kind: "server" },
				onError: () => {},
			});
			server.route(
				Session,
				{
					authorize: () => true,
					resolve: async (address, routing) => {
						resolved.push(routing.value(App));
						const [a, b] = memoryLinkPair();
						worker = createHost<TestPrincipal>({
							address,
							principal: { kind: "worker", session: "S1" },
							onError: () => {},
						});
						worker.connect(b, { principal: { kind: "server" } }, context);
						await worker.load(
							[
								{
									name: "@test/worker",
									facet: defineFacet<TestPrincipal>((h) => void serveNotes(h, PlacedNotes)),
								},
							],
							context,
						);
						return { link: a, principal: { kind: "worker", session: "S1" } };
					},
				},
				withContextValue(App, "the app's", context),
			);
			const facet = defineFacet<TestPrincipal>((h) =>
				h.serve(Who, () => ({ app: async (ctx) => ctx.value(App) ?? "none" })),
			);
			await server.load([{ name: "@test/server", facet }], context);
			server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			await transported();
			// The worker's call reaches the server over the route link: its handler runs under the route's context.
			const who = await worker!.get(Who, {}, context);
			expect(await who.app(context)).toBe("the app's");
			expect(resolved).toEqual(["the app's"]);
		});
	});

	describe("resolve's `opened`", () => {
		it("is told the peer's incarnation at the handshake, before the peer's first call is handled; never for a link closed before it", async () => {
			const Who = remote("app.who", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				methods: { incarnation: method(undefined, str()) },
			});
			const events: string[] = [];
			let worker: Host<TestPrincipal> | undefined;
			const server = createHost<TestPrincipal>({
				address: Server(),
				principal: { kind: "server" },
				onError: () => {},
			});
			server.route(
				Session,
				{
					authorize: () => true,
					resolve: async (address) => {
						const [a, b] = memoryLinkPair();
						const principal = { kind: "worker", session: address.params.id } as const;
						const opened = (incarnation: string) => void events.push(`opened ${incarnation}`);
						if (address.params.id === "dead") {
							b.close();
							return { link: a, principal, opened };
						}
						worker = createHost<TestPrincipal>({ address, principal, onError: () => {} });
						worker.connect(b, { principal: { kind: "server" } }, context);
						await worker.load([], context);
						// Its first call, made before the server has the link: it goes out with the handshake.
						void worker
							.get(Who, {}, context)
							.then(async (who) => events.push(`answered ${await who.incarnation(context)}`));
						return { link: a, principal, opened };
					},
				},
				context,
			);
			const facet = defineFacet<TestPrincipal>((h) =>
				h.serve(Who, () => ({
					incarnation: async (ctx) => {
						events.push(`handled ${ctx.incarnation}`);
						return ctx.incarnation;
					},
				})),
			);
			await server.load([{ name: "@test/server", facet }], context);
			server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			await transported();
			const incarnation = worker!.incarnation;
			expect(events).toEqual([`opened ${incarnation}`, `handled ${incarnation}`, `answered ${incarnation}`]);
			server.hold(PlacedNotes, { session: "dead" }, context);
			await transported();
			expect(events).toHaveLength(3);
		});
	});

	describe("GC", () => {
		it("a failed or suspended address keeps no route state once its holders are released", async () => {
			const { refs, server } = await (async () => {
				const refs: WeakRef<object>[] = [];
				const { tab, server, route, routeLinks, workers, errors } = await relayed({
					authorize: (_principal, address) => {
						refs.push(new WeakRef(address));
						return true;
					},
					resolve: async (address, worker) => {
						if (address.params.id === "failed") throw new Error("no worker");
						return worker();
					},
				});
				const failed = tab.hold(PlacedNotes, { session: "failed" }, context);
				const held = await tab.get(PlacedNotes, { session: "held" }, context);
				route.suspend(Session({ id: "held" }));
				routeLinks[0]!.close();
				await transported();
				for (const ref of [failed, held]) ref.release();
				await transported();
				// The reported error's stack keeps the test's `resolve` frame (and its address) alive, the worker host its
				// own address: not the route's.
				errors.server.length = 0;
				routeLinks.length = 0;
				workers.clear();
				return { refs, server };
			})();
			await expectCollected(...refs);
			expect(server).toBeDefined();
		});

		it("a closed route link and its released references keep no route state", async () => {
			const { refs, tab } = await (async () => {
				const { tab, routeLinks, workers } = await relayed();
				const notes = await tab.get(PlacedNotes, { session: "S1" }, context);
				const refs = [new WeakRef(notes), new WeakRef(workers.get("session|S1")!), new WeakRef(routeLinks[0]!)];
				notes.release();
				await transported();
				routeLinks[0]!.close();
				workers.clear();
				routeLinks.length = 0;
				await transported();
				return { refs, tab };
			})();
			await expectCollected(...refs);
			expect(tab).toBeDefined();
		});

		it("a refused address keeps no route state once its holders are released", async () => {
			const { refs, server } = await (async () => {
				const refs: WeakRef<object>[] = [];
				const gate = Promise.withResolvers<void>();
				const { server, route, routeLinks, workers } = await relayed({
					authorize: (_principal, address) => {
						refs.push(new WeakRef(address));
						return true;
					},
					resolve: async (_address, worker) => {
						await gate.promise;
						return worker();
					},
				});
				const notes = server.hold(PlacedNotes, { session: "S1" }, context);
				await transported();
				route.suspend(Session({ id: "S1" }));
				gate.resolve();
				await transported();
				expect(notes.state.value).toMatchObject({ kind: "failed" });
				notes.release();
				await transported();
				routeLinks.length = 0;
				workers.clear();
				return { refs, server };
			})();
			await expectCollected(...refs);
			expect(server).toBeDefined();
		});

		it("a rejection after a lifted suspension with nobody holding the address keeps no route state", async () => {
			const { refs, server } = await (async () => {
				const refs: WeakRef<object>[] = [];
				const gate = Promise.withResolvers<void>();
				const { server, route, errors } = await relayed({
					authorize: (_principal, address) => {
						refs.push(new WeakRef(address));
						return true;
					},
					resolve: async () => {
						await gate.promise;
						throw new Error("no worker");
					},
				});
				const notes = server.hold(PlacedNotes, { session: "S1" }, context);
				await transported();
				route.suspend(Session({ id: "S1" }));
				notes.release();
				gate.resolve();
				await transported();
				expect(errors.server).toEqual([]);
				return { refs, server };
			})();
			await expectCollected(...refs);
			expect(server).toBeDefined();
		});

		it("a link refused after a suspension the last release lifted keeps no route state", async () => {
			const { refs, server } = await (async () => {
				const refs: WeakRef<object>[] = [];
				const gate = Promise.withResolvers<void>();
				const { server, route, routeLinks, workers } = await relayed({
					authorize: (_principal, address) => {
						refs.push(new WeakRef(address));
						return true;
					},
					resolve: async (_address, made) => {
						await gate.promise;
						return made();
					},
				});
				const notes = server.hold(PlacedNotes, { session: "S1" }, context);
				await transported();
				route.suspend(Session({ id: "S1" }));
				notes.release();
				gate.resolve();
				await transported();
				routeLinks.length = 0;
				workers.clear();
				return { refs, server };
			})();
			await expectCollected(...refs);
			expect(server).toBeDefined();
		});

		it("holds released while their resolve never settles are not kept", async () => {
			const { refs, server } = await (async () => {
				const { tab, server } = await relayed({ resolve: () => new Promise<never>(() => {}) });
				const notes = tab.hold(PlacedNotes, { session: "S1" }, context);
				await transported();
				notes.release();
				await transported();
				return { refs: [new WeakRef(notes)], server };
			})();
			await expectCollected(...refs);
			expect(server).toBeDefined();
		});
	});
});

// ERNDL-1296 round 4 (D176): the workers component's resolve of a failed address throws its failure synchronously, so
// that no rejection unwinds for a rollout's recovery to land in. The route must treat that throw exactly as a
// rejection: each case runs both ways with the same expectations.
describe("a resolve that throws synchronously is handled as its rejection (D176)", () => {
	type Body = (address: { readonly key: string }, made: () => Resolved) => Resolved;
	/** A resolve running `body`: its throw synchronous (`throws`), or as the returned promise's rejection (`rejects`). */
	const ending =
		(how: "throws" | "rejects", body: Body) =>
		(address: { readonly key: string }, made: () => Resolved): Promise<Resolved> =>
			how === "throws" ? Promise.resolve(body(address, made)) : Promise.resolve().then(() => body(address, made));

	for (const how of ["throws", "rejects"] as const) {
		it(`${how}: fails its holders waiting with its error, reports resolve_failed, ends its span failed`, async () => {
			const telemetry = new InMemoryTelemetryContext();
			const { tab, server, errors } = await relayed({
				telemetry: { server: telemetry },
				resolve: ending(how, () => {
					throw new Error("no worker");
				}),
			});
			// One relayed from the tab, then one the server's own: a new hold of a failed address resolves it again.
			const notes = tab.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			const own = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			for (const ref of [notes, own]) {
				expect(ref.state.value).toMatchObject({
					kind: "failed",
					cause: { kind: "waiting", error: { code: "unavailable", message: "session|S1: no worker" } },
				});
			}
			const failed = { kind: "resolve_failed", address: "session|S1" };
			expect(errors.server).toMatchObject([failed, failed]);
			const spans = telemetry.getSpans().filter(({ name }) => name === "chord.resolve");
			const span = ["failed", { status: "error", error: { name: "resolve_failed", message: "no worker" } }];
			expect(spans.map(({ attributes, status }) => [attributes.outcome, status])).toEqual([span, span]);
			await server.close(context);
		});

		it(`${how}: settles before it reports: an onError that suspends the address leaves its holders suspended`, async () => {
			let reports = 0;
			const server = createHost<TestPrincipal>({
				address: Server(),
				principal: { kind: "server" },
				onError: (error) => {
					if (error.kind !== "resolve_failed") return;
					reports++;
					route.suspend(Session({ id: "S1" }));
				},
			});
			const route = server.route(
				Session,
				{
					authorize: () => true,
					resolve: (address) =>
						ending(how, () => {
							throw new Error("start failed");
						})(address, () => {
							throw new Error("unused");
						}),
				},
				context,
			);
			await server.load([], context);
			const first = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			const second = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			for (const ref of [first, second]) {
				expect(ref.state.value).toMatchObject({
					kind: "failed",
					cause: { kind: "waiting", error: { message: "session|S1: suspended" } },
				});
			}
			expect(reports).toBe(1);
			await server.close(context);
		});

		it(`${how}: a suspension made while it runs serves nobody: not reported, the holders wait suspended until retry`, async () => {
			let attempts = 0;
			const relay: { route?: Awaited<ReturnType<typeof relayed>>["route"] } = {};
			const { server, route, errors } = await relayed({
				resolve: ending(how, (_address, made) => {
					if (attempts++ > 0) return made();
					relay.route!.suspend(Session({ id: "S1" }));
					throw new Error("the worker died before its link");
				}),
			});
			relay.route = route;
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect(errors.server).toEqual([]);
			expect(notes.state.value).toMatchObject({
				kind: "failed",
				cause: { kind: "waiting", error: { code: "unavailable", message: "session|S1: suspended" } },
			});
			route.retry(Session({ id: "S1" }));
			await transported();
			expect(notes.state.value).toEqual({ kind: "live" });
			await server.close(context);
		});

		it(`${how}: a suspension lifted while it runs resolves again: nothing reported, the holder binds the next link`, async () => {
			let attempts = 0;
			const relay: { route?: Awaited<ReturnType<typeof relayed>>["route"] } = {};
			const { server, route, resolves, errors } = await relayed({
				resolve: ending(how, (_address, made) => {
					if (attempts++ > 0) return made();
					relay.route!.suspend(Session({ id: "S1" }));
					relay.route!.retry(Session({ id: "S1" }));
					throw new Error("the worker died before its link");
				}),
			});
			relay.route = route;
			const notes = server.hold(PlacedNotes, { session: "S1" }, context);
			await transported();
			expect([attempts, resolves, errors.server]).toEqual([2, ["session|S1"], []]);
			expect(notes.state.value).toEqual({ kind: "live" });
			await server.close(context);
		});
	}
});

describe("resolve spans (slice 9)", () => {
	it("marks a resolve that rejected failed (`resolve_failed`), a root linked to the hold that started it", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const { tab } = await relayed({
			telemetry: { tab: telemetry, server: telemetry },
			resolve: async () => {
				throw new Error("no worker");
			},
		});
		await telemetry.startSpan({ name: "request" }, async (span) => {
			await rejection(tab.get(PlacedNotes, { session: "S1" }, withTelemetry(span, context), { readyTimeout: 50 }));
		});
		const spans = telemetry.getSpans();
		const resolve = spans.find(({ name }) => name === "chord.resolve")!;
		const relay = spans.find(({ name }) => name === "chord.relay")!;
		expect(resolve.parentId).toBeNull();
		expect(resolve.attributes).toEqual({
			"chord.host": "server",
			kind: "session",
			address: "session|S1",
			outcome: "failed",
		});
		expect(resolve.status).toEqual({ status: "error", error: { name: "resolve_failed", message: "no worker" } });
		expect(resolve.links.map(({ context: carrier }) => carrier)).toEqual([relay.context]);
		expect(relay.links.map(({ context: carrier }) => carrier)).toEqual([resolve.context]);
		expect(relay.status).toEqual({
			status: "error",
			error: { name: "relay_failed", message: "session|S1: no worker" },
		});
	});

	// ERNDL-1293: a refused link is a stop, not a failure.
	it("marks a resolve the route refused `refused`, not an error: a link or a rejection while its address is still suspended (the rejection's message kept), a link once the host closes", async () => {
		const telemetry = new InMemoryTelemetryContext();
		const gates = {
			S1: Promise.withResolvers<void>(),
			S2: Promise.withResolvers<void>(),
			S3: Promise.withResolvers<void>(),
		};
		const { server, route } = await relayed({
			telemetry: { server: telemetry },
			resolve: async (address, made) => {
				const id = address.params.id as "S1" | "S2" | "S3";
				await gates[id].promise;
				if (id === "S3") throw new Error("no worker");
				return made();
			},
		});
		for (const session of ["S1", "S2", "S3"]) server.hold(PlacedNotes, { session }, context);
		await transported();
		route.suspend(Session({ id: "S1" }));
		route.suspend(Session({ id: "S3" }));
		gates.S1.resolve();
		gates.S3.resolve();
		await transported();
		await server.close(context);
		gates.S2.resolve();
		await transported();
		const resolves = telemetry.getSpans().filter(({ name }) => name === "chord.resolve");
		expect(
			resolves
				.map(({ attributes, status }) => [attributes.address, attributes.outcome, attributes.error, status])
				.sort(),
		).toEqual([
			["session|S1", "refused", undefined, { status: "ok" }],
			["session|S2", "refused", undefined, { status: "ok" }],
			["session|S3", "refused", "no worker", { status: "ok" }],
		]);
	});
});

describe('routes and references sharing one wire hold (decision "References share one wire hold")', () => {
	const S1 = { session: "S1" };

	it("a reference joining a hold whose resolve failed resolves the address again: both live on one hold", async () => {
		const fail = { now: true };
		let resolves = 0;
		const { server, workers } = await relayed({
			resolve: async (_address, made) => {
				resolves++;
				if (fail.now) throw new Error("no worker");
				return made();
			},
		});
		const a = server.hold(PlacedNotes, S1, context);
		await transported();
		expect(a.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
		fail.now = false;
		const b = await server.get(PlacedNotes, S1, context);
		await transported();
		expect([a.state.value.kind, b.state.value.kind, resolves]).toEqual(["live", "live", 2]);
		expect(workers.get("session|S1")!.activity.value.references).toBe(1);
		await server.close(context);
	});

	it("a suspended address: a held reference stays loading, a new one holds on its own and fails unavailable", async () => {
		const gate = Promise.withResolvers<void>();
		const { server, route, workers, resolves } = await relayed({
			resolve: async (_address, made) => {
				await gate.promise;
				return made();
			},
		});
		const a = server.hold(PlacedNotes, S1, context);
		await transported();
		route.suspend(Session({ id: "S1" }));
		const b = server.hold(PlacedNotes, S1, context);
		expect([a.state.value, b.state.value]).toMatchObject([
			{ kind: "loading" },
			{
				kind: "failed",
				cause: { kind: "waiting", error: { code: "unavailable", message: "session|S1: suspended" } },
			},
		]);
		gate.resolve();
		await transported();
		// The running resolve's link is refused (ERNDL-1293): both wait suspended until a retry links them, each on its
		// own hold.
		expect([a.state.value, b.state.value]).toMatchObject([
			{ kind: "failed", cause: { error: { message: "session|S1: suspended" } } },
			{ kind: "failed", cause: { error: { message: "session|S1: suspended" } } },
		]);
		route.retry(Session({ id: "S1" }));
		await transported();
		expect(resolves).toEqual(["session|S1", "session|S1"]);
		expect([a.state.value.kind, b.state.value.kind]).toEqual(["live", "live"]);
		expect(workers.get("session|S1")!.activity.value.references).toBe(2);
		await server.close(context);
	});

	it("a resolver re-entering for the same key finds the stored object: one hold; its own reference released there is not the last", async () => {
		const inner: Reference<typeof PlacedNotes>[] = [];
		const { server, workers } = await relayed({
			resolve: async (_address, made) => {
				const joined = server.hold(PlacedNotes, S1, context);
				inner.push(joined);
				if (inner.length === 1) joined.release();
				return made();
			},
		});
		const a = await server.get(PlacedNotes, S1, context);
		await transported();
		expect([a.state.value.kind, inner[0]!.state.value.kind]).toEqual(["live", "ended"]);
		expect(workers.get("session|S1")!.activity.value.references).toBe(1);
		await server.close(context);
	});

	it("a resolver that fails after re-entering fails both references waiting; the next request resolves again", async () => {
		const inner: Reference<typeof PlacedNotes>[] = [];
		const fail = { now: true };
		const { server, workers } = await relayed({
			resolve: async (_address, made) => {
				if (inner.length === 0) inner.push(server.hold(PlacedNotes, S1, context));
				if (fail.now) throw new Error("no worker");
				return made();
			},
		});
		const a = server.hold(PlacedNotes, S1, context);
		await transported();
		const failed = { kind: "failed", cause: { kind: "waiting", error: { message: "session|S1: no worker" } } };
		expect([a.state.value, inner[0]!.state.value]).toMatchObject([failed, failed]);
		fail.now = false;
		await server.get(PlacedNotes, S1, context);
		expect([a.state.value.kind, inner[0]!.state.value.kind]).toEqual(["live", "live"]);
		expect(workers.get("session|S1")!.activity.value.references).toBe(1);
		await server.close(context);
	});

	it("too_large/part: A1 retrying alone re-enters the resolver, which finds C's new entry; A2 and C release in any order", async () => {
		const peers: RawPeer[] = [];
		const workers = rawWorkers(peers, { limits: { part: 64 } });
		const reentered: Reference<typeof PlacedNotes>[] = [];
		const step = { reenter: false, fail: false };
		const { server } = await relayed({
			resolve: async (address) => {
				if (step.reenter) reentered.push(server.hold(PlacedNotes, S1, context));
				if (step.fail) throw new Error("no worker");
				return workers(address);
			},
		});
		const a1 = server.hold(PlacedNotes, S1, context);
		const a2 = server.hold(PlacedNotes, S1, context);
		await transported();
		const peer = peers[0]!;
		const { hold } = await peer.next("hold");
		bindHold(peer, hold);
		await transported();
		const ops = jsonPart([["r", "x".repeat(100)]]);
		peer.send({
			kind: "state",
			holds: [{ hold, members: [{ member: EDITOR.state.notes!, ops }], failed: [], retired: [], fresh: [] }],
		});
		await transported();
		expect([a1.state.value, a2.state.value]).toMatchObject([
			{ kind: "failed", cause: { kind: "broken", error: { code: "too_large" } } },
			{ kind: "failed", cause: { kind: "broken", error: { code: "too_large" } } },
		]);
		const c = server.hold(PlacedNotes, S1, context);
		const { hold: owned } = await peer.next("hold");
		bindHold(peer, owned);
		await transported();
		// The link drops and the address fails to resolve: C waits unlinked, so A1's placement resolves it again.
		step.fail = true;
		peer.close();
		await transported();
		expect(c.state.value).toMatchObject({ kind: "failed", cause: { kind: "waiting" } });
		step.fail = false;
		step.reenter = true;
		a1.retry();
		await transported();
		const next = peers.at(-1)!;
		const holds = [await next.next("hold"), await next.next("hold")];
		for (const { hold: each } of holds) bindHold(next, each);
		await transported();
		expect([a1.state.value.kind, a2.state.value.kind, c.state.value.kind, reentered[0]!.state.value.kind]).toEqual([
			"live",
			"failed",
			"live",
			"live",
		]);
		// Two holds on the new link: C's re-hold (the re-entered reference joined it) and A1's private one.
		a2.release();
		c.release();
		await transported();
		expect(next.kinds().filter((kind) => kind === "release")).toEqual([]);
		reentered[0]!.release();
		a1.release();
		await transported();
		expect(next.kinds().filter((kind) => kind === "release")).toEqual(["release", "release"]);
		await server.close(context);
	});
});

describe("what a route keeps of a failure (hot swap)", () => {
	const Worker = hostKind("gc.worker");
	const Resolver = local("gc.resolver", { version: 1, params: {}, members: { prepare: method(undefined, int()) } });
	const Routed = remote("gc.routed", { version: 1, hostAddress: () => Worker(), params: {}, state: { n: int() } });
	const policy = (hostAddress: () => ReturnType<typeof Server>) =>
		remote("gc.policy", { version: 1, hostAddress, params: {}, state: { n: int() } });

	/**
	 * `@gc/route`'s generation `generation`: a resolver method and a policy whose placement both throw an error of the
	 * plugin's own class at generation 0; a weak reference to that generation's code.
	 */
	function plugin(generation: number) {
		const code = { generation };
		class NotReady extends Error {
			get generation(): number {
				return code.generation;
			}
		}
		const check = (): void => {
			if (code.generation === 0) throw new NotReady("not ready");
		};
		const facet = defineFacet((h) => {
			h.serve(Resolver, () => ({
				prepare: async () => {
					check();
					return code.generation;
				},
			}));
			h.serve(
				policy(() => {
					check();
					return Server();
				}),
				() => ({ n: constant(1) }),
			);
		});
		return { plugins: [{ name: "@gc/route", facet }], code: new WeakRef(code) };
	}

	it("a resolve that failed by a plugin's throw: its holders wait on a copy, the plugin's code is collected", async () => {
		const host = createHost({ address: Server(), principal: { kind: "server" }, onError: () => {} });
		host.route(
			Worker,
			{
				authorize: () => true,
				resolve: async () => {
					const resolver = await host.get(Resolver, {}, context);
					try {
						await resolver.prepare(context);
					} finally {
						resolver.release();
					}
					throw new Error("the resolver failed before this");
				},
			},
			context,
		);
		const code = await (async () => {
			const { plugins, code } = plugin(0);
			await host.load(plugins, context);
			return code;
		})();
		const ref = host.hold(Routed, {}, context);
		await waitFor(() => expect(ref.state.value).toMatchObject({ kind: "failed" }));
		await host.reload(plugin(1).plugins, context);
		const resolver = await host.get(Resolver, {}, context);
		expect(await resolver.prepare(context)).toBe(1);
		resolver.release();
		await expectCollected(code);
		ref.release();
		await host.close(context);
	});
});
