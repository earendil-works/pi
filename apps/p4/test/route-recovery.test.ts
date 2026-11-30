// The base's recovery of the route to session workers (`src/route-recovery.ts`, D196, D198), on a real Chord route: a
// recover asked while the address's start is unsettled is held and runs once the start failed (rejected, or its link
// closed before its handshake), after the route handled that; a handshake satisfies it; with no unsettled start it is
// the route's at once; a settled address keeps nothing. The two orders the recovery relies on are pinned here.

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
	type P4Principal,
	remote,
	Server,
	Session,
	str,
	until,
} from "@earendil-works/p4/v1";
import { RouteRecovery } from "../src/route-recovery.ts";
import { collected, within } from "./until.ts";

/** What the tests hold on a session's worker. */
const Ping = remote("test.ping", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	state: { pong: str() },
});

/** A start as the route gets it. */
type Start = { readonly link: Link; readonly principal: P4Principal; readonly trusted: true };

const SERVER: P4Principal = { kind: "server" };

/** What each test made, closed after it. */
const made: { close(): Promise<void> }[] = [];

afterEach(async () => {
	for (const host of made.splice(0).reverse()) await host.close();
});

/** A server host whose route to session workers resolves through a recovery, each start the next of `starts`. */
async function served(starts: ((address: Address<typeof Session>) => Promise<Start>)[]) {
	const server = createHost<P4Principal>({ address: Server(), principal: SERVER, onError: () => {} });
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
	const recovery = new RouteRecovery(route);
	await server.load([], context);
	return { server, recovery, starts: () => count };
}

/** A start whose worker host serves `Ping`: its link completes its handshake. */
async function live(address: Address<typeof Session>): Promise<Start> {
	const worker = createHost<P4Principal>({
		address,
		principal: { kind: "worker", session: address.params.id },
		onError: () => {},
	});
	made.push({ close: () => worker.close(context) });
	await worker.load(
		[{ name: "ping", facet: defineFacet((host) => host.serve(Ping, () => ({ pong: constant("pong") }))) }],
		context,
	);
	const [up, down] = memoryLinkPair();
	worker.connect(up, { principal: SERVER, trusted: true }, context);
	return { link: down, principal: { kind: "worker", session: address.params.id }, trusted: true };
}

/**
 * A start whose link never completes its handshake and closes `ms` later (a worker killed under a wrap's late close).
 */
function dead(ms: number): () => Promise<Start> {
	return async () => {
		const [far, near] = memoryLinkPair();
		setTimeout(() => near.close(), ms);
		return { link: far, principal: { kind: "worker", session: "x" }, trusted: true };
	};
}

/** A hold of `Ping` on session `id` by `server`, released after the test. */
function held(server: Host<P4Principal>, id: string) {
	const hold = server.hold(Ping, { session: id }, context);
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
		recovery.handle.recover(Session({ id: "a" }));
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
		recovery.handle.recover(Session({ id: "b" }));
		await until(hold.state, (state) => state.kind === "live", within("live after the held recover", context));
		assert.equal(starts(), 2);
	});

	it("is satisfied by a link that completes its handshake: nothing starts again", async () => {
		const gate = Promise.withResolvers<void>();
		const { server, recovery, starts } = await served([
			async (address) => {
				await gate.promise;
				return live(address);
			},
		]);
		const hold = held(server, "c");
		while (starts() === 0) await new Promise((resolve) => setImmediate(resolve));
		recovery.handle.recover(Session({ id: "c" }));
		gate.resolve();
		await until(hold.state, (state) => state.kind === "live", within("live", context));
		await new Promise((resolve) => setTimeout(resolve, 20));
		assert.equal(starts(), 1);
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
		recovery.handle.recover(Session({ id: "d" }));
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
		const first = server.hold(Ping, { session: "e" }, context);
		await until(first.state, (state) => state.kind === "live", within("live", context));
		const second = server.hold(Ping, { session: "f" }, context);
		await until(second.state, (state) => state.kind === "failed", within("failed", context));
		first.release();
		second.release();
		// The workers close: the route lets go of its links and its addresses.
		for (const host of made.splice(0).reverse()) await host.close();
		assert.ok(await collected(refs), "a settled address is kept");
	});
});
