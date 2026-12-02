// The start pass (target §9, "Keeping a session's work going"; ERNDL-1250 tests 13 and 14): whenever the runner the
// route uses changes (a runner appears, a wrap over it changes) it sweeps first (through that runner, wraps included),
// then starts every session at work or with a wake set, each once, skipping archived ones, at most four at once; a
// change of the runner cancels the pass under way, so a start the old runner refuses is not retried on the new one
// before its sweep; a pass that fails runs again; a report starts nothing; while no runner is contributed nothing
// starts.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	Session,
} from "@earendil-works/p4/v1";
import {
	ServerRuntime,
	type WorkerRunner,
	WorkerRunners,
	type WorkerRunnerWrap,
	WorkerRunnerWraps,
} from "@earendil-works/p4/v1/server";
import { startWorker, usedRunner } from "../../../src/server.ts";
import { eventually } from "../../../test/until.ts";
import { OwnAgent, type Report } from "../contract.ts";
import { asWorker, type SessionsServer, sessionsServer, testRunner } from "./sessions.ts";

let s: SessionsServer;

afterEach(() => s.close());

/** A whole report of `seq`: `busy` conversations at work, the next wake. */
const whole = (seq: number, busy: number, wakeAt: number | null): Report => ({
	kind: "whole",
	seq,
	run: busy > 0 ? { kind: "busy" } : { kind: "idle" },
	busy,
	agents: [],
	lastMessage: 0,
	answeredAt: 0,
	wakeAt,
});

/** The reports' `seq`: one worker reports for every session here, each report after the last. */
let seq = 0;

/** Session `session`'s worker reports `busy` conversations at work and its next wake, through its `OwnAgent`. */
async function reported(session: string, busy: number, wakeAt: number | null): Promise<void> {
	s.current.set(session, s.n.host.incarnation);
	await asWorker(
		s,
		session,
		async (ctx) => {
			const own = await ctx.get(OwnAgent, { session });
			assert.equal(await own.report(whole(++seq, busy, wakeAt), ctx), "applied");
		},
		context,
	);
}

/** Lets what the last step queued run. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A wraps plugin contributing `wrap` (reload it with another to change the wraps). */
const wrapsPlugin = (wrap: WorkerRunnerWrap): PluginFacet<P4Principal>["facet"] =>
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
	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	it("sweeps, then starts every session at work or with a wake, skipping archived and idle ones", async () => {
		const [working, due, later, idle, archived] = await Promise.all(
			["Working", "Due", "Later", "Idle", "Archived"].map((name) => s.session(name)),
		);
		await reported(working!, 1, null);
		await reported(due!, 0, Date.now() - 1);
		await reported(later!, 0, Date.now() + 60_000);
		await reported(idle!, 0, null);
		await reported(archived!, 1, null);
		await s.n.things.setArchived({ parent: s.n.pi, thing: archived!, archived: true }, context);
		s.runners.at(-1)!.kept.add("gone");
		s.starts.length = 0;
		await s.newRunner();
		await eventually(
			() => s.starts.length,
			(count) => count === 3,
		);
		assert.deepEqual([...s.starts].sort(), [working, due, later].sort());
		assert.deepEqual(s.removed(), ["gone"]);
	});

	it("starts a session at work and with a wake once", async () => {
		const [both, other] = [await s.session("Both"), await s.session("Other")];
		await reported(both, 1, Date.now() - 1);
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
		await s.n.world.reload("p4.server", context, await baseWith(runner, root, flaky));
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
		await reported(due, 0, Date.now() - 1);
		await reported(later, 1, Date.now() + 50);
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
		const elsewhere = new Set(["elsewhere-orphan"]);
		const wrap: WorkerRunnerWrap = (inner) => ({
			...inner,
			stored: async () => [...(await inner.stored()), ...elsewhere],
			remove: async (id) => {
				if (!elsewhere.delete(id)) await inner.remove(id);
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
		s.runners.at(-1)!.kept.add("local-orphan");
		await s.newRunner();
		await eventually(
			() => s.removed().includes("local-orphan"),
			(swept) => swept,
		);
		assert.deepEqual([...elsewhere], []);
	});

	it("a wrap's change is a pass of its own: the new composition swept, then the sessions started", async () => {
		const events: string[] = [];
		const kept = new Set(["wrap-orphan"]);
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
				stored: async () => {
					events.push("sweep");
					return [...(await inner.stored()), ...kept];
				},
				remove: async (id) => {
					if (!kept.delete(id)) await inner.remove(id);
				},
			})),
		);
		await eventually(
			() => s.starts,
			(starts) => starts.includes(session),
		);
		assert.deepEqual([events, [...kept]], [["sweep"], []]);
	});

	it("a start its old runner refuses is not retried on the new runner before that runner's sweep", async () => {
		s = await sessionsServer(context);
		const session = await s.session("Working");
		await reported(session, 1, null);
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const events: string[] = [];
		const used = usedRunner(s.n.host, context);
		// As the route does: the base's start, retried on the next runner when the old one refuses it.
		const root = async (
			fn: (root: { get(type: unknown, params: { session: string }): Promise<unknown> }) => Promise<void>,
			ctx: Context,
		) => fn({ get: (_type, { session: id }) => startWorker(used, Session({ id }), ctx) });
		const old: WorkerRunner = {
			...testRunner(),
			start: async () => {
				entered.resolve();
				await release.promise;
				throw new Error("test: a withdrawn runner refuses the start");
			},
		};
		const next: WorkerRunner = {
			...testRunner(),
			stored: async () => {
				events.push("sweep");
				return [];
			},
			start: async () => {
				events.push("start");
				throw new Error("test: recorded");
			},
		};
		try {
			await s.n.world.reload("p4.server", context, await baseWith(old, root, used.now));
			await entered.promise;
			await s.n.world.reload("p4.server", context, await baseWith(next, root, used.now));
			release.resolve();
			await eventually(
				() => events,
				(seen) => seen.includes("start"),
			);
			assert.deepEqual(events.slice(0, 2), ["sweep", "start"]);
		} finally {
			release.resolve();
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
		const root = async () => void calls.push("start");
		const next: WorkerRunner = {
			...testRunner(),
			stored: async () => {
				calls.push("sweep");
				return [];
			},
		};
		await s.n.world.reload("p4.server", context, await baseWith(undefined, root));
		await reported(session, 1, Date.now() - 1);
		await settled();
		assert.equal(calls.length, 0);
		await s.n.world.reload("p4.server", context, await baseWith(next, root));
		await eventually(
			() => calls,
			(seen) => seen.includes("start"),
		);
		assert.deepEqual(calls, ["sweep", "start"]);
	});
});
