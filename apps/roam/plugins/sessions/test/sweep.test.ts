// The sweep of sessions gone (target §9; ERNDL-1250 test 14): what a runner keeps for a session without an agent
// thing's row is deleted and reported, one failing holds up none of the others, and the next runner tries it again;
// a session with a row keeps its data.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { sweepGone } from "../sweep.ts";
import { type SessionsServer, sessionsServer, testRunner } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(() => s.close());

describe("the sweep", () => {
	it("deletes the data of sessions without a row, reporting each; a failing one holds up none", async () => {
		const live = await s.session("Live");
		const runner = testRunner([live, ...["gone1", "broken", "gone2"].map(ids.session)]);
		runner.failing.add(ids.session("broken"));
		const reported = mock.method(console, "error", () => {});
		try {
			await sweepGone(runner, s.store, context);
		} finally {
			reported.mock.restore();
		}
		assert.deepEqual(runner.removed, ["gone1", "gone2"]);
		assert.deepEqual([...runner.kept].sort(), [live, "broken"].sort());
		const lines = reported.mock.calls.map(({ arguments: [line] }) => String(line));
		assert.equal(lines.filter((line) => line.includes("deleted the workers' data of a session gone")).length, 2);
		assert.equal(lines.filter((line) => line.includes("session broken, gone, is still there")).length, 1);
		// The next runner tries it again.
		runner.failing.delete(ids.session("broken"));
		await sweepGone(runner, s.store, context);
		assert.deepEqual(runner.removed, ["gone1", "gone2", "broken"]);
	});

	it("reports a runner that can't list what it keeps, and deletes nothing", async () => {
		const runner = { ...testRunner([ids.session("gone")]), stored: () => Promise.reject(new Error("no listing")) };
		const reported = mock.method(console, "error", () => {});
		try {
			await sweepGone(runner, s.store, context);
		} finally {
			reported.mock.restore();
		}
		assert.equal(reported.mock.callCount(), 1);
	});
});
