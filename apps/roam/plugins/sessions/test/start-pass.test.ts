// The start pass (target §9, "Keeping a session's work going"; ERNDL-1250 tests 13 and 14): whenever the runner the
// route uses changes (a runner appears, a wrap over it changes) it sweeps first (through that runner, wraps included),
// then starts every session at work, with a task Durable can run (a compaction outside a run) or with a wake set, each
// once, skipping archived ones, at most four at once; a start the route retries on a new runner during that runner's
// sweep keeps its session's data (no order is needed: the sweep deletes only sessions with no agent thing's row); a
// change of the runner abandons the pass under way, so a replaced runner's listing that never answers holds up
// nothing; a pass that fails runs again; a report starts nothing; while no runner is contributed nothing starts. The
// shared sessions server (`test/sessions-server.ts`) on this plugin as a Pi builds it records the starts too (the
// built plugin holds a copy of `SessionStart` of its own).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	contribute,
	createHost,
	defineFacet,
	type EpochMs,
	type PiRoamPrincipal,
	type PluginFacet,
	Server,
	Session,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import {
	callerKey,
	ServerRuntime,
	type WorkerRunner,
	WorkerRunners,
	type WorkerRunnerWrap,
	WorkerRunnerWraps,
} from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { admitRoute, startWorker, usedRunner } from "../../../test/base.ts";
import { sessionsServer as sharedServer } from "../../../test/sessions-server.ts";
import { eventually } from "../../../test/until.ts";
import { OwnAgent, type Report } from "../own.ts";
import { asWorker, type SessionsServer, sessionsServer, testRunner } from "./sessions.ts";

let s: SessionsServer;

afterEach(() => s.close());

/** A whole report of `seq`: `busy` conversations at work, the next wake, whether Durable has a task that can run. */
const whole = (seq: number, busy: number, wakeAt: EpochMs | null, active = false): Report => ({
	kind: "whole",
	seq,
	run: busy > 0 ? { kind: "busy" } : { kind: "idle" },
	busy,
	conversations: [],
	lastMessageAt: ids.epochMs(0),
	answeredAt: ids.epochMs(0),
	wakeAt,
	active,
});

/** The reports' `seq`: one worker reports for every session here, each report after the last. */
let seq = 0;

/**
 * Session `session`'s worker reports `busy` conversations at work, its next wake and whether Durable has a task that
 * can run, through its `OwnAgent`.
 */
async function reported(session: SessionId, busy: number, wakeAt: EpochMs | null, active = false): Promise<void> {
	s.current.set(session, s.n.host.incarnation);
	await asWorker(
		s,
		session,
		async (ctx) => {
			const own = await ctx.get(OwnAgent, { session });
			assert.deepEqual(await own.report(whole(++seq, busy, wakeAt, active), ctx), { kind: "applied" });
		},
		context,
	);
}

/** Lets what the last step queued run. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A wraps plugin contributing `wrap` (reload it with another to change the wraps). */
const wrapsPlugin = (wrap: WorkerRunnerWrap): PluginFacet<PiRoamPrincipal>["facet"] =>
	defineFacet((host) => contribute(host, "test.wrap", (self) => self.contribute(WorkerRunnerWraps, wrap)));

/**
 * A base facet in place of the test's: `runner` as the one runner and `root` as the host the start pass holds
 * `SessionStart` through; the rest of the test's `ServerRuntime` kept.
 */
async function baseWith(
	runner: WorkerRunner | undefined,
	root: (
		fn: (root: { get(type: unknown, params: { session: string }): Promise<unknown> }) => Promise<void>,
		context: Context,
	) => Promise<void>,
	runtimeRunner?: (context: Context) => Promise<WorkerRunner | undefined>,
) {
	const runtime = (await s.n.host.registry(ServerRuntime, context)).value;
	return defineFacet((host) => {
		host.serve(ServerRuntime, {
			compose: () => ({
				...runtime,
				host: { root } as unknown as typeof runtime.host,
				runner: runtimeRunner ?? (async () => runner),
			}),
		});
		host.serve(WorkerRunners, { compose: () => runner });
		host.serve(WorkerRunnerWraps, { compose: () => [] });
	});
}

describe("a runner appearing", () => {
	it("starts a session at work on the shared sessions server, the plugin built as a Pi builds it", async () => {
		const shared = await sharedServer(context);
		try {
			const session = await shared.session("Working");
			shared.current.set(session, shared.n.host.incarnation);
			await shared.n.host.root(
				async (ctx) => {
					const own = await ctx.get(OwnAgent, { session });
					assert.deepEqual(await own.report(whole(++seq, 1, null), ctx), { kind: "applied" });
				},
				context,
				{ principal: { kind: "worker", session } },
			);
			shared.starts.length = 0;
			await shared.newRunner();
			await eventually(
				() => shared.starts.length,
				(count) => count === 1,
			);
			assert.deepEqual(shared.starts, [session]);
		} finally {
			await shared.close();
		}
	});

	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	it("sweeps, then starts every session at work or with a wake, skipping archived and idle ones", async () => {
		const [working, due, later, idle, archived] = await Promise.all(
			["Working", "Due", "Later", "Idle", "Archived"].map((name) => s.session(name)),
		);
		await reported(working!, 1, null);
		await reported(due!, 0, ids.epochMs(Date.now() - 1));
		await reported(later!, 0, ids.epochMs(Date.now() + 60_000));
		await reported(idle!, 0, null);
		await reported(archived!, 1, null);
		await s.n.things.setArchived({ parent: s.n.pi, workspace: archived!, archived: true }, context);
		s.runners.at(-1)!.kept.add(ids.session("gone"));
		s.starts.length = 0;
		await s.newRunner();
		await eventually(
			() => s.starts.length,
			(count) => count === 3,
		);
		assert.deepEqual([...s.starts].sort(), [working, due, later].sort());
		assert.deepEqual(s.removed(), ["gone"]);
	});

	it("starts a session whose only work is a task outside a run (a compaction on an idle conversation)", async () => {
		const [compacting, idle] = [await s.session("Compacting"), await s.session("Idle")];
		await reported(compacting, 0, null, true);
		await reported(idle, 0, null);
		s.starts.length = 0;
		await s.newRunner();
		await eventually(
			() => s.starts.length,
			(count) => count === 1,
		);
		assert.deepEqual(s.starts, [compacting]);
	});

	it("starts a session at work and with a wake once", async () => {
		const [both, other] = [await s.session("Both"), await s.session("Other")];
		await reported(both, 1, ids.epochMs(Date.now() - 1));
		await reported(other, 1, null);
		s.starts.length = 0;
		await s.newRunner();
		await eventually(
			() => s.starts.length,
			(count) => count === 2,
		);
		assert.deepEqual([...s.starts].sort(), [both, other].sort());
	});

	it("starts at most four at once", async () => {
		const sessions = await Promise.all(Array.from({ length: 7 }, (_, i) => s.session(`S${i}`)));
		for (const session of sessions) await reported(session, 1, null);
		s.starts.length = 0;
		const release = s.holdStarts();
		await s.newRunner();
		await eventually(
			() => s.starts.length,
			(count) => count === 4,
		);
		release();
		await eventually(
			() => s.starts.length,
			(count) => count === 7,
		);
		assert.equal(s.mostAtOnce(), 4);
	});
});

describe("a pass that fails", () => {
	it("runs again after its backoff, with no change of the runner", async () => {
		s = await sessionsServer(context);
		const session = await s.session("Working");
		await reported(session, 1, null);
		const started: string[] = [];
		const root = async (
			fn: (root: { get(type: unknown, params: { session: string }): Promise<unknown> }) => Promise<void>,
		) => fn({ get: async (_type, { session: id }) => void started.push(id) });
		const runner = testRunner();
		let refused = 0;
		let allowed = false;
		const flaky = async () => {
			if (!allowed) {
				refused++;
				throw new Error("test: the runner is unavailable");
			}
			return runner;
		};
		await s.n.world.reload("pi.server", context, await baseWith(runner, root, flaky));
		await eventually(
			() => refused,
			(count) => count > 0,
		);
		await settled();
		allowed = true;
		await eventually(
			() => started,
			(ids) => ids.includes(session),
		);
	});
});

describe("between runner changes", () => {
	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	it("a report starts nothing, a wake due or not", async () => {
		const [due, later] = [await s.session("Due"), await s.session("Later")];
		s.starts.length = 0;
		await reported(due, 0, ids.epochMs(Date.now() - 1));
		await reported(later, 1, ids.epochMs(Date.now() + 50));
		await settled();
		assert.equal(s.starts.length, 0);
		// The next runner's pass starts both, once each.
		await s.newRunner();
		await eventually(
			() => s.starts.length,
			(count) => count === 2,
		);
		await settled();
		assert.deepEqual([...s.starts].sort(), [due, later].sort());
	});
});

describe("the runner the route uses", () => {
	it("sweeps and removes the data a wrap keeps elsewhere, as the local runner's", async () => {
		// A wrap running some workers elsewhere, with storage of its own.
		const elsewhere = new Set([ids.session("elsewhere-orphan")]);
		const wrap: WorkerRunnerWrap = (inner) => ({
			...inner,
			stored: async (ctx) => [...(await inner.stored(ctx)), ...elsewhere],
			remove: async (id, ctx) => {
				if (!elsewhere.delete(id)) await inner.remove(id, ctx);
			},
		});
		s = await sessionsServer(context, [{ name: "test.wrap", facet: wrapsPlugin(wrap) }]);
		const session = await s.session("Elsewhere");
		elsewhere.add(session);
		await s.n.things.removeWorkspace({ workspace: session }, context);
		await eventually(
			() => elsewhere.has(session),
			(kept) => !kept,
		);
		s.runners.at(-1)!.kept.add(ids.session("local-orphan"));
		await s.newRunner();
		await eventually(
			() => s.removed().includes(ids.session("local-orphan")),
			(swept) => swept,
		);
		assert.deepEqual([...elsewhere], []);
	});

	it("a wrap's change is a pass of its own: the new composition swept, then the sessions started", async () => {
		const events: string[] = [];
		const kept = new Set([ids.session("wrap-orphan")]);
		s = await sessionsServer(context, [{ name: "test.wrap", facet: wrapsPlugin((inner) => inner) }]);
		const session = await s.session("Working");
		await reported(session, 1, null);
		// The passes of a runner change ran: none is left to see the new wraps.
		await s.newRunner();
		await eventually(
			() => s.starts,
			(starts) => starts.includes(session),
		);
		await settled();
		s.starts.length = 0;
		await s.n.world.reload(
			"test.wrap",
			context,
			wrapsPlugin((inner) => ({
				...inner,
				stored: async (ctx) => {
					events.push("sweep");
					return [...(await inner.stored(ctx)), ...kept];
				},
				remove: async (id, ctx) => {
					if (!kept.delete(id)) await inner.remove(id, ctx);
				},
			})),
		);
		await eventually(
			() => s.starts,
			(starts) => starts.includes(session),
		);
		assert.deepEqual([events, [...kept]], [["sweep"], []]);
	});

	it("a start the route retries on the new runner during its sweep keeps its session's data", async () => {
		s = await sessionsServer(context);
		const session = await s.session("Working");
		await reported(session, 1, null);
		const used = usedRunner(s.n.host, context);
		// The real route: it resolves under its own context and retries on the next runner when the old one refuses.
		const routes = createHost<PiRoamPrincipal>({
			address: Server(),
			principal: { kind: "server" },
			principalKey: callerKey,
			onError: () => {},
		});
		routes.route(
			Session,
			{
				authorize: () => true,
				admit: admitRoute,
				resolve: async (address, ctx) => {
					const started = await startWorker(used, address, ctx);
					return {
						link: started.link,
						principal: { kind: "worker", session: address.params.session },
						trusted: true,
						refused: () => started.refused(),
					};
				},
			},
			context,
		);
		await routes.load([], context);
		const oldStarted = Promise.withResolvers<void>();
		const refuse = Promise.withResolvers<void>();
		const sweeping = Promise.withResolvers<void>();
		const swept = Promise.withResolvers<void>();
		const startedOnNext = Promise.withResolvers<void>();
		const old: WorkerRunner = {
			...testRunner(),
			start: async () => {
				oldStarted.resolve();
				await refuse.promise;
				throw new Error("test: a withdrawn runner refuses the start");
			},
		};
		// The new runner keeps the session's data: its sweep lists it while the retried start reaches it.
		const next = testRunner([session]);
		const listing = next.stored;
		next.stored = async (ctx) => {
			sweeping.resolve();
			await swept.promise;
			return listing(ctx);
		};
		next.start = async () => {
			startedOnNext.resolve();
			throw new Error("test: recorded");
		};
		const root = routes.root.bind(routes) as unknown as Parameters<typeof baseWith>[1];
		try {
			await s.n.world.reload("pi.server", context, await baseWith(old, root, used.now));
			await oldStarted.promise;
			await s.n.world.reload("pi.server", context, await baseWith(next, root, used.now));
			await sweeping.promise;
			refuse.resolve();
			await startedOnNext.promise;
			swept.resolve();
			await eventually(() => next.attempts.length === 0 && next.kept.has(session), Boolean);
			await settled();
			assert.deepEqual([next.attempts, [...next.kept]], [[], [session]]);
		} finally {
			refuse.resolve();
			swept.resolve();
			await routes.close(context);
		}
	});

	it("a pass never waits on a replaced runner's listing: the new runner sweeps and starts before it answers", async () => {
		s = await sessionsServer(context);
		const session = await s.session("Working");
		await reported(session, 1, null);
		const started: string[] = [];
		const root = async (
			fn: (root: { get(type: unknown, params: { session: string }): Promise<unknown> }) => Promise<void>,
		) => fn({ get: async (_type, { session: id }) => void started.push(id) });
		const listing = Promise.withResolvers<void>();
		const answer = Promise.withResolvers<void>();
		const old: WorkerRunner = {
			...testRunner(),
			// A remote listing that doesn't answer, until its caller's context aborts.
			stored: (ctx) =>
				new Promise((resolve, reject) => {
					listing.resolve();
					void answer.promise.then(() => resolve([]));
					ctx.abortSignal?.addEventListener("abort", () => reject(ctx.abortSignal?.reason), { once: true });
				}),
		};
		const next = testRunner();
		try {
			await s.n.world.reload("pi.server", context, await baseWith(old, root));
			await listing.promise;
			await s.n.world.reload("pi.server", context, await baseWith(next, root));
			await eventually(
				() => started,
				(ids) => ids.includes(session),
			);
		} finally {
			answer.resolve();
		}
	});
});

describe("while no runner is contributed", () => {
	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	it("nothing starts; the next runner's pass sweeps first", async () => {
		const session = await s.session("Working");
		await reported(session, 1, null);
		const calls: string[] = [];
		// The server's other roots (the policy pusher's, for the things store) go through `root` too: only this
		// session's start counts.
		const root = async (
			fn: (root: { get(type: unknown, params: { session?: string }): Promise<unknown> }) => Promise<void>,
		) => fn({ get: async (_type, params) => void (params.session === session && calls.push("start")) });
		const next: WorkerRunner = {
			...testRunner(),
			stored: async () => {
				calls.push("sweep");
				return [];
			},
		};
		await s.n.world.reload("pi.server", context, await baseWith(undefined, root));
		await reported(session, 1, ids.epochMs(Date.now() - 1));
		await settled();
		assert.equal(calls.length, 0);
		await s.n.world.reload("pi.server", context, await baseWith(next, root));
		await eventually(
			() => calls,
			(seen) => seen.includes("start"),
		);
		assert.deepEqual(calls, ["sweep", "start"]);
	});
});
