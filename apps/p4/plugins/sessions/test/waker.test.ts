// The waker (target §9, "The waker, the sweep, the folder"; ERNDL-1250 tests 13 and 14): whenever a runner appears it
// sweeps first (through the runner the route uses, wraps included), then starts every session with work in the
// foreground and every one whose wake is due, skipping archived ones, at most four at once; between runners it starts a
// session at its wake (a report setting an earlier wake re-arms it), reading only the wakes due in the pass; a wake a
// report commits behind the cursor is started at once; an archived due session is skipped and not read again by later
// passes; a deadline while no runner is contributed starts nothing before the next runner's sweep.

import assert from "node:assert/strict";
import { StatementSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type P4Principal,
	type PluginFacet,
} from "@earendil-works/p4/v1";
import {
	ServerRuntime,
	type WorkerRunner,
	WorkerRunners,
	type WorkerRunnerWrap,
	WorkerRunnerWraps,
} from "@earendil-works/p4/v1/server";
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
	waiting: 0,
	agents: [],
	lastMessage: 0,
	answeredAt: 0,
	wakeAt,
});

/** Session `session`'s worker reports `busy` conversations at work and its next wake, through its `OwnAgent`. */
async function reported(session: string, busy: number, wakeAt: number | null): Promise<void> {
	s.current.set(session, s.n.host.incarnation);
	await asWorker(
		s,
		session,
		async (ctx) => {
			const own = await ctx.get(OwnAgent, { session });
			const seq = Date.now() + Math.random();
			assert.equal(await own.report(whole(Math.floor(seq), busy, wakeAt), ctx), "applied");
		},
		context,
	);
}

/** The rows of the agent things' table read from now that name `session` (counted until `stop`). */
function rowsNaming(t: { mock: { method: typeof import("node:test").mock.method } }, session: string) {
	let count = 0;
	const all = StatementSync.prototype.all;
	t.mock.method(StatementSync.prototype, "all", function (this: StatementSync, ...args: Parameters<typeof all>) {
		const rows = all.apply(this, args);
		if (this.sourceSQL.includes("sessions.agents")) {
			count += rows.filter((row) => Object.values(row).includes(session)).length;
		}
		return rows;
	});
	return () => count;
}

describe("a runner appearing", () => {
	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	it("sweeps, then starts every session working or due, skipping archived ones", async () => {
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
			(count) => count === 2,
		);
		assert.deepEqual([...s.starts].sort(), [working, due].sort());
		assert.deepEqual(s.removed(), ["gone"]);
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
		const wraps: PluginFacet<P4Principal> = {
			name: "test.wrap",
			facet: defineFacet((host) =>
				contribute(host, "test.elsewhere", (self) => self.contribute(WorkerRunnerWraps, wrap)),
			),
		};
		s = await sessionsServer(context, [wraps]);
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
});

describe("between runners", () => {
	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	it("starts a session at its wake; an earlier wake re-arms the timer", async () => {
		const [first, second] = [await s.session("First"), await s.session("Second")];
		s.starts.length = 0;
		await reported(first, 0, Date.now() + 60_000);
		await reported(second, 0, Date.now() + 100);
		await eventually(
			() => s.starts,
			(starts) => starts.includes(second),
		);
		assert.ok(!s.starts.includes(first));
	});

	it("starts a wake a late report put behind the cursor at once", async () => {
		const [clock, late] = [await s.session("Clock"), await s.session("Late")];
		const at = Date.now() + 100;
		await reported(clock, 0, at);
		await eventually(
			() => s.starts.includes(clock),
			(started) => started,
		);
		// The pass went past `at`; Late's worker saw the same wake while it was ahead, its report comes now.
		await reported(late, 0, at);
		await eventually(
			() => s.starts.includes(late),
			(started) => started,
		);
	});

	it("reads only the wakes due in a pass, none of the later ones", async (t) => {
		for (let i = 0; i < 35; i++) {
			const id = `future-${i}`;
			await s.store.insert({ agent: id, session: id, model: null, location: { kind: "nowhere" } }, context);
			s.current.set(id, "w");
			await s.store.report({ session: id, incarnation: "w", report: whole(1, 0, Date.now() + 60_000) }, context);
		}
		const due = await s.session("Due");
		let futures = 0;
		const all = StatementSync.prototype.all;
		t.mock.method(StatementSync.prototype, "all", function (this: StatementSync, ...args: Parameters<typeof all>) {
			const rows = all.apply(this, args);
			if (this.sourceSQL.includes("sessions.agents")) {
				futures += rows.filter((row) => Object.values(row).some((v) => String(v).startsWith("future-"))).length;
			}
			return rows;
		});
		await reported(due, 0, Date.now() + 100);
		await eventually(
			() => s.starts.includes(due),
			(started) => started,
		);
		// Only the timer's earliest wake (a page of one and its look-ahead, read again as the cursor moves), never the 35.
		assert.ok(futures < 6, `${futures} later rows read for one due wake`);
	});

	it("skips an archived due session and doesn't read it again", async (t) => {
		const [archived, live] = [await s.session("Archived"), await s.session("Live")];
		s.starts.length = 0;
		await reported(archived, 0, Date.now() + 50);
		await s.n.things.setArchived({ parent: s.n.pi, thing: archived, archived: true }, context);
		await reported(live, 0, Date.now() + 150);
		await eventually(
			() => s.starts,
			(starts) => starts.includes(live),
		);
		const read = rowsNaming(t, archived);
		await reported(live, 0, Date.now() + 50);
		await eventually(
			() => s.starts.filter((each) => each === live).length,
			(count) => count === 2,
		);
		assert.ok(!s.starts.includes(archived));
		assert.equal(read(), 0, "the archived session's row read again");
	});
});

describe("while no runner is contributed", () => {
	beforeEach(async () => {
		s = await sessionsServer(context);
	});

	it("a deadline starts nothing before the next runner's sweep", async (t) => {
		const session = await s.session("Due");
		const calls: string[] = [];
		const runtime = (await s.n.host.registry(ServerRuntime, context)).value;
		const ready = Promise.withResolvers<void>();
		// As the base's start does: a hold made while no runner is there starts on the next runner.
		const root = async () => {
			await ready.promise;
			calls.push("start");
		};
		const next: WorkerRunner = {
			...testRunner(),
			stored: async () => {
				calls.push("sweep");
				return [];
			},
		};
		const base = (runner: WorkerRunner | undefined) =>
			defineFacet((host) => {
				host.serve(ServerRuntime, {
					compose: () => ({
						...runtime,
						host: { root } as unknown as typeof runtime.host,
						runner: async () => runner,
					}),
				});
				host.serve(WorkerRunners, { compose: () => runner });
				host.serve(WorkerRunnerWraps, { compose: () => [] });
			});
		try {
			await s.n.world.reload("p4.server", context, base(undefined));
			const now = Date.now();
			t.mock.timers.enable({ apis: ["Date", "setTimeout"], now });
			const at = now + 1000;
			s.current.set(session, "w");
			assert.equal(await s.store.report({ session, incarnation: "w", report: whole(1, 0, at) }, context), "applied");
			// The report's live query and any timer callback run before the clock passes the wake (no runner yet).
			await new Promise<void>((resolve) => setImmediate(resolve));
			t.mock.timers.tick(1001);
			await new Promise<void>((resolve) => setImmediate(resolve));
			t.mock.timers.reset();
			t.mock.method(Date, "now", () => at + 1);
			await s.n.world.reload("p4.server", context, base(next));
			ready.resolve();
			await eventually(
				() => calls,
				(seen) => seen.includes("start"),
			);
			await new Promise<void>((resolve) => setImmediate(resolve));
			assert.deepEqual(calls, ["sweep", "start"]);
		} finally {
			ready.resolve();
		}
	});
});
