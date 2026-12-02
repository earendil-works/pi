// The waker (target §9, "The waker, the sweep, the folder"; ERNDL-1250 test 13): whenever a runner appears it sweeps
// first, then starts every session with work in the foreground and every one whose wake is due, skipping archived
// ones, at most four at once; between runners it starts a session at its wake, a report setting an earlier wake
// re-arms it, and an archived due session is skipped and not read again by later passes.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import type { Report } from "../contract.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(() => s.close());

/** Session `session`'s worker `w1` reports `busy` conversations at work and its next wake. */
async function reported(session: string, busy: number, wakeAt: number | null): Promise<void> {
	s.current.set(session, "w1");
	const report: Report = {
		kind: "whole",
		seq: Date.now(),
		run: busy > 0 ? { kind: "busy" } : { kind: "idle" },
		busy,
		agents: [],
		lastMessage: 0,
		answeredAt: 0,
		wakeAt,
	};
	assert.equal((await s.store.report({ session, incarnation: "w1", report }, context)).answer, "applied");
}

describe("a runner appearing", () => {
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

describe("between runners", () => {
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

	it("skips an archived due session and doesn't read it again", async () => {
		const [archived, live] = [await s.session("Archived"), await s.session("Live")];
		s.starts.length = 0;
		await reported(archived, 0, Date.now() + 50);
		await s.n.things.setArchived({ parent: s.n.pi, thing: archived, archived: true }, context);
		await reported(live, 0, Date.now() + 150);
		await eventually(
			() => s.starts,
			(starts) => starts.includes(live),
		);
		await reported(live, 0, Date.now() + 50);
		await eventually(
			() => s.starts.filter((each) => each === live).length,
			(count) => count === 2,
		);
		assert.ok(!s.starts.includes(archived));
	});
});
