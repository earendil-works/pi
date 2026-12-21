// The transcript bench (`bench/transcript.ts`) in the result format: run quick (300 entries), it records per viewport
// the opening, the streaming's script time per frame (p95), long tasks and frame interval, the scroll's dropped frames
// and the page's heap, and the worker's view mapping per commit, with the default thresholds. It needs a browser
// (`CHROMIUM_BIN`), as the page tests do.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { declared, quickRun } from "./quick-run.ts";

const RELATIVE = { kind: "relative", share: 0.1 } as const;
const COUNTED = { kind: "absolute", amount: 0 } as const;
const MEMORY = { kind: "absolute", amount: 0.5 } as const;
const ALLOCATED = { kind: "absolute", amount: 8 } as const;

describe("the transcript bench", { skip: BROWSER_SKIP }, () => {
	it("records its metrics, quick", { timeout: 600_000 }, async () => {
		const result = await quickRun("transcript");
		assert.equal(result.bench, "transcript");
		const page = (name: string) => [
			[`${name}: opening, to the newest rows painted`, "ms", RELATIVE, undefined, true, 3],
			[
				`${name}: streaming at 50 deltas a second, the page's script time per frame (p95)`,
				"ms",
				RELATIVE,
				undefined,
				false,
				1,
			],
			[`${name}: streaming, long tasks over 50 ms`, "count", COUNTED, undefined, false, 1],
			[`${name}: streaming, frame interval at the 95th percentile`, "ms", RELATIVE, undefined, false, 1],
			[
				`${name}: scrolling end to start at 3,000 px/s, frames dropped (per 100)`,
				"count",
				COUNTED,
				undefined,
				false,
				1,
			],
			[
				`${name}: the page's heap with every entry loaded, over an empty session's`,
				"MiB",
				MEMORY,
				undefined,
				false,
				1,
			],
		];
		assert.deepEqual(declared(result), [
			...page("phone"),
			...page("desktop"),
			["the worker's view mapping per commit (a window of 100 entries)", "bytes/op", ALLOCATED, undefined, false, 3],
		]);
	});
});
