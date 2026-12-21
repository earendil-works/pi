// The base's recovery of the route to session workers (`src/route-recovery.ts`), on a real Chord
// route: a restart (`recover`, `retry`) asked while the address's start is unsettled is held against it and runs once,
// as a `recover`, after the route handled the start's failure (rejected, or its link closed, also right after a hello);
// a live, open link drops it (nothing asked of the route); the start it launched is not charged with it; with no
// unsettled start it is the route's at once; a settled address keeps nothing. The two orders it relies on are pinned.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	type Address,
	constant,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	type Link,
	memoryLinkPair,
	type PiRoamPrincipal,
	plugin,
	Server,
	Session,
	SessionId,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { RouteRecovery } from "../src/route-recovery.ts";
import { collected } from "./until.ts";

const testNames = plugin("test");

/** What the tests hold on a session's worker. */
const Ping = testNames.remote("ping", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: { pong: str() },
});

/** A start as the route gets it. */
type Start = { readonly link: Link; readonly principal: PiRoamPrincipal; readonly trusted: true };

const SERVER: PiRoamPrincipal = { kind: "server" };

/** What each test made, closed after it. */
const made: { close(): Promise<void> }[] = [];

afterEach(async () => {
	for (const host of made.splice(0).reverse()) await host.close();
});

/** A server host whose route to session workers resolves through a recovery, each start the next of `starts`. */
async function served(starts: ((address: Address<typeof Session>) => Promise<Start>)[]) {
	const server = createHost<PiRoamPrincipal>({ address: Server(), principal: SERVER, onError: () => {} });
	made.push({ close: () => server.close(context) });
	let count = 0;
	const route = server.route(
		Session,
		{
			authorize: () => true,
			resolve: (address) =>
				recovery.resolve(address, () => {
					count++;
					const start = starts.shift() ?? assert.fail("no start left");
					return start(address);
				}),
		},
		context,
	);
	// The route's own controls, each call counted (`recovers`: what the recovery asked of the route).
	let recovers = 0;
	const recovery = new RouteRecovery({
		...route,
		recover: (address) => {
			recovers++;
			route.recover(address);
		},
	});
	await server.load([], context);
	return { server, recovery, starts: () => count, recovers: () => recovers };
}

/** A start whose worker host serves `Ping`: its link completes its handshake. */
async function live(address: Address<typeof Session>): Promise<Start> {
	const worker = createHost<PiRoamPrincipal>({
		address,
		principal: { kind: "worker", session: address.params.session },
		onError: () => {},
	});
	made.push({ close: () => worker.close(context) });
	await worker.load(
		[{ name: "ping", facet: defineFacet((host) => host.serve(Ping, () => ({ pong: constant("pong") }))) }],
		context,
	);
	const [up, down] = memoryLinkPair();
	worker.connect(up, { principal: SERVER, trusted: true }, context);
	return { link: down, principal: { kind: "worker", session: address.params.session }, trusted: true };
}

/**
 * A start whose link never completes its handshake and closes `ms` later (a worker killed under a wrap's late close).
 */
function dead(ms: number): () => Promise<Start> {
	return async () => {
		const [far, near] = memoryLinkPair();
		setTimeout(() => near.close(), ms);
		return { link: far, principal: { kind: "worker", session: ids.session("x") }, trusted: true };
	};
}

/** A hold of `Ping` on session `id` by `server`, released after the test. */
function held(server: Host<PiRoamPrincipal>, id: string) {
	const hold = server.hold(Ping, { session: ids.session(id) }, context);
	made.push({ close: async () => hold.release() });
	return hold;
}

describe("a recover while the route resolves", () => {
	// The order relied on: the route handles the resolve's outcome in its first reaction to the promise it awaits, so a
	// reaction the recovery registers once the route awaits finds the address failed. Had the route handled it behind
	// one more await, the held recover would land while it still resolved (and do nothing): red.
	it("held during a start that rejects, runs once the route failed the address: the holder goes live", async () => {
		const gate = Promise.withResolvers<void>();
		const { server, recovery, starts } = await served([
			async () => {
				await gate.promise;
				throw new Error("the start failed");
			},
			live,
		]);
		const hold = held(server, "a");
		await until(hold.state, (state) => state.kind === "loading", within("resolving", context));
		while (starts() === 0) await new Promise((resolve) => setImmediate(resolve));
		recovery.handle.recover(Session({ session: ids.session("a") }));
		gate.resolve();
		await until(hold.state, (state) => state.kind === "live", within("live after the held recover", context));
		assert.equal(starts(), 2);
	});

	// The order relied on: the route's close listener on the link runs before the recovery is told (`ClosingLink`), so
	// the held recover finds the address failed "closed before its handshake". Told first, it would find the address
	// linked (and do nothing), and the route would then fail the holder for good: red.
	it("held after the route took a link that closes before its handshake, runs after the route's close: live", async () => {
		const { server, recovery, starts } = await served([dead(30), live]);
		const hold = held(server, "b");
		while (starts() === 0) await new Promise((resolve) => setImmediate(resolve));
		// The route took the dead link: the start settled, its link did not.
		await new Promise((resolve) => setTimeout(resolve, 5));
		recovery.handle.recover(Session({ session: ids.session("b") }));
		await until(hold.state, (state) => state.kind === "live", within("live after the held recover", context));
		assert.equal(starts(), 2);
	});

	// Fable and Astra, ERNDL-1295 review round 3: counted at the route itself, so the healthy branch is pinned.
	it("is dropped by a link that completes its handshake and stays open: nothing is asked of the route", async () => {
		const gate = Promise.withResolvers<void>();
		const { server, recovery, starts, recovers } = await served([
			async (address) => {
				await gate.promise;
				return live(address);
			},
		]);
		const hold = held(server, "c");
		while (starts() === 0) await new Promise((resolve) => setImmediate(resolve));
		recovery.handle.recover(Session({ session: ids.session("c") }));
		gate.resolve();
		await until(hold.state, (state) => state.kind === "live", within("live", context));
		await new Promise((resolve) => setTimeout(resolve, 20));
		assert.equal(starts(), 1);
		assert.equal(recovers(), 0, "the live link satisfied the held restart");
	});

	// Astra, ERNDL-1295 review round 3 (must 1): a hello arrived and the link closed before the route took it.
	it("runs once for a link that greeted and closed before the route took it", async () => {
		const enter = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		const { server, recovery, starts } = await served([
			async (address) => {
				const start = await live(address);
				enter.resolve();
				await gate.promise;
				// The link closes right after it delivered its first message (the worker's hello) to the route.
				const link: Link = {
					send: (message) => start.link.send(message),
					close: () => start.link.close(),
					onClose: (listener) => start.link.onClose(listener),
					onMessage: (listener) =>
						start.link.onMessage((message) => {
							listener(message);
							start.link.close();
						}),
				};
				return { ...start, link };
			},
			live,
		]);
		const hold = held(server, "g");
		await enter.promise;
		recovery.handle.recover(Session({ session: ids.session("g") }));
		gate.resolve();
		await until(hold.state, (state) => state.kind === "live", within("live after the held recover", context));
		assert.equal(starts(), 2);
	});

	// Astra, ERNDL-1295 review round 3 (must 3): a retry lifted a stop but went past the start under way, which failed.
	it("holds a retry too: it lifts a stop at once and runs again once the start under way failed", async () => {
		const gate = Promise.withResolvers<void>();
		const { server, recovery, starts } = await served([
			async () => {
				await gate.promise;
				throw new Error("the start failed");
			},
			live,
		]);
		const hold = held(server, "h");
		while (starts() === 0) await new Promise((resolve) => setImmediate(resolve));
		recovery.handle.retry(Session({ session: ids.session("h") }));
		gate.resolve();
		await until(hold.state, (state) => state.kind === "live", within("live after the held retry", context));
		assert.equal(starts(), 2);
	});

	it("runs once: the start it launched is not charged with it", async () => {
		const gate = Promise.withResolvers<void>();
		const failing = async (): Promise<Start> => {
			await gate.promise;
			throw new Error("the start failed");
		};
		const { server, recovery, starts, recovers } = await served([failing, failing]);
		const hold = held(server, "i");
		while (starts() === 0) await new Promise((resolve) => setImmediate(resolve));
		recovery.handle.recover(Session({ session: ids.session("i") }));
		recovery.handle.recover(Session({ session: ids.session("i") }));
		gate.resolve();
		await until(hold.state, (state) => state.kind === "failed", within("failed", context));
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal(starts(), 2, "one more start, for the held restart");
		assert.equal(recovers(), 1);
		assert.equal(hold.state.value.kind, "failed", "the second start's failure is the holders'");
	});

	it("with no unsettled start is the route's at once: a failed address resolves again", async () => {
		const { server, recovery, starts } = await served([
			async () => {
				throw new Error("the start failed");
			},
			live,
		]);
		const hold = held(server, "d");
		await until(hold.state, (state) => state.kind === "failed", within("failed", context));
		recovery.handle.recover(Session({ session: ids.session("d") }));
		await until(hold.state, (state) => state.kind === "live", within("live", context));
		assert.equal(starts(), 2);
	});
});

describe("a settled address", () => {
	it("keeps nothing: neither a start settled by its handshake nor one whose link closed before it", async () => {
		const refs: WeakRef<object>[] = [];
		const { server } = await served([
			async (address) => {
				refs.push(new WeakRef(address));
				const started = await live(address);
				return started;
			},
			async (address) => {
				refs.push(new WeakRef(address));
				return dead(5)();
			},
		]);
		const first = server.hold(Ping, { session: ids.session("e") }, context);
		await until(first.state, (state) => state.kind === "live", within("live", context));
		const second = server.hold(Ping, { session: ids.session("f") }, context);
		await until(second.state, (state) => state.kind === "failed", within("failed", context));
		first.release();
		second.release();
		// The workers close: the route lets go of its links and its addresses.
		for (const host of made.splice(0).reverse()) await host.close();
		assert.ok(await collected(refs), "a settled address is kept");
	});
});
