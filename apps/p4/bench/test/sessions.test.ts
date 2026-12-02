// The sessions bench (`bench/sessions.ts`) in the result format: run quick (300 sessions, 5 rounds), it records the agent
// thing's holds (cold first values, the heap per hold), a choice reaching 100 holders, `SessionAgent`'s answer and heap,
// reports per second through the fence, the facts' start pass (clean, 1 % stale, its heap) and the waker's start pass
// with its archived check, with the default thresholds.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { declared, quickRun } from "./quick-run.ts";

const RELATIVE = { kind: "relative", share: 0.1 } as const;
const MEMORY = { kind: "absolute", amount: 0.5 } as const;

describe("the sessions bench", () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("sessions");
		assert.equal(result.bench, "sessions");
		assert.equal(result.quick, true);
		assert.deepEqual(declared(result), [
			[
				"the agent thing held by every reader of each session: the first values, cold",
				"ms",
				RELATIVE,
				undefined,
				false,
				5,
			],
			["the agent thing: the heap per held agent thing, settled", "bytes", RELATIVE, undefined, false, 5],
			["a choice reaching the last of 100 holders of the agent thing", "ms", RELATIVE, undefined, false, 5],
			["SessionAgent: an answer, cold", "ms", RELATIVE, undefined, false, 5],
			["SessionAgent: the heap per session and caller", "bytes", RELATIVE, undefined, false, 5],
			["reports through the fence with their facts", "ops/s", RELATIVE, undefined, false, 5],
			["the facts' start pass over every session, nothing stale", "ms", RELATIVE, undefined, false, 5],
			["the facts' start pass: the heap it takes", "MiB", MEMORY, undefined, false, 5],
			["the facts' start pass over every session, 1 % stale", "ms", RELATIVE, undefined, false, 5],
			["the waker's start pass over the working sessions, to its last start", "ms", RELATIVE, undefined, false, 5],
			["the waker's archived check over the working sessions, cold", "ms", RELATIVE, undefined, false, 5],
			["the waker's archived check over the working sessions, warm", "ms", RELATIVE, undefined, false, 5],
		]);
	});
});
