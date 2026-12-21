// The terminal tools' waits (`tool-wait.ts`): a call saying nothing waits as its tool's default (quiet, or none); `wait`
// picks quiet, exit or none; `match` wins over `wait`, its ignoreCase from the argument or a leading `(?i)`; the timeout
// is in seconds, the default's where none is given; a pattern that is no JavaScript regular expression is refused with
// why, and so is `(?i)` alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isChordError } from "@earendil-works/pi-roam/v1";
import { toolWait } from "../tool-wait.ts";

const QUIET = { until: "quiet", timeoutS: 10 } as const;
const NONE = { until: "none", timeoutS: 10 } as const;

describe("a tool's wait", () => {
	it("is its tool's default when the call says nothing", () => {
		assert.deepEqual(toolWait({}, QUIET), { until: "quiet", timeoutMs: 10_000 });
		assert.equal(toolWait({}, NONE), undefined);
		assert.deepEqual(toolWait({ timeout: 2.5 }, { until: "quiet", timeoutS: 5 }), {
			until: "quiet",
			timeoutMs: 2_500,
		});
	});

	it("is what `wait` picks", () => {
		assert.deepEqual(toolWait({ wait: "exit" }, QUIET), { until: "exit", timeoutMs: 10_000 });
		assert.deepEqual(toolWait({ wait: "quiet", timeout: 1 }, NONE), { until: "quiet", timeoutMs: 1_000 });
		assert.equal(toolWait({ wait: "none" }, QUIET), undefined);
	});

	it("is a match when `match` is given, over `wait`, its case from `ignoreCase` or a leading (?i)", () => {
		assert.deepEqual(toolWait({ wait: "exit", match: "tick 6", timeout: 30 }, NONE), {
			until: "match",
			pattern: "tick 6",
			ignoreCase: false,
			timeoutMs: 30_000,
		});
		assert.deepEqual(toolWait({ match: "ready", ignoreCase: true }, NONE), {
			until: "match",
			pattern: "ready",
			ignoreCase: true,
			timeoutMs: 10_000,
		});
		assert.deepEqual(toolWait({ match: "(?i)listening on" }, QUIET), {
			until: "match",
			pattern: "listening on",
			ignoreCase: true,
			timeoutMs: 10_000,
		});
	});

	it("refuses a pattern that is no JavaScript regular expression, and (?i) alone", () => {
		assert.throws(
			() => toolWait({ match: "tick (6" }, QUIET),
			(error) =>
				isChordError(error, "invalid") &&
				/^terminals: `match` is no JavaScript regular expression \(.+\); the call did nothing$/.test(error.message),
		);
		assert.throws(
			() => toolWait({ match: "(?s)a.b" }, QUIET),
			(error) => isChordError(error, "invalid"),
		);
		assert.throws(
			() => toolWait({ match: "(?i)" }, QUIET),
			(error) => isChordError(error, "invalid") && /no pattern after/.test(error.message),
		);
	});
});
