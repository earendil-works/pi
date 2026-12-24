// The command's line for an apply that gave no answer within its wait (`applyNotDone`, `src/local-socket.ts`): what the
// apply in flight waits on and since when, as the server's status says; that it doesn't say when it doesn't.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { epochOf } from "@earendil-works/pi-roam/v1";
import { applyNotDone } from "../src/local-socket.ts";

const SINCE = Date.UTC(2026, 11, 8, 12, 52);

describe("an apply that gave no answer", () => {
	it("says what it waits on, from the server's status", () => {
		const status = {
			kind: "running",
			pid: 1,
			workers: [],
			port: 1,
			host: "127.0.0.1",
			publicHosts: [],
			version: "test",
			build: null,
			startedAt: epochOf(0),
			applying: { on: "rollout: workers", since: epochOf(SINCE) },
			failedStarts: [],
			failing: [],
		} as const;
		assert.equal(
			applyNotDone("/data", 5 * 60_000, status),
			"pi-roam: the apply on /data did not finish within 5 min; it waits on rollout: workers since 2026-12-08T12:52:00.000Z",
		);
	});

	it("says the server doesn't say, when its status doesn't", () => {
		assert.equal(
			applyNotDone("/data", 5 * 60_000, { kind: "silent" }),
			"pi-roam: the apply on /data did not finish within 5 min; the server does not say what it waits on",
		);
	});
});
