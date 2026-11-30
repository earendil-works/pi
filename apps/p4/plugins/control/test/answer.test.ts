// The control plugin's answer to `apply` (`answer.ts`): each host's outcome for programs (the plugins that failed, a
// stop, an error), the step that stopped the apply, the base files that need a restart and a base not compared, and the
// lines `p4 apply` prints.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ApplyResult } from "@earendil-works/p4/v1/server";
import { applyAnswer } from "../answer.ts";

/** A reload report naming `failed` as the plugins that failed. */
function report(failed: readonly string[]) {
	return {
		plugins: { added: [], changed: [], removed: [] },
		failed: failed.map((plugin) => ({ plugin, error: new Error(`${plugin}: broken`) })),
		objects: [],
	};
}

describe("the apply's answer", () => {
	it("says each host's outcome and prints one line per host; no step stopped", () => {
		const result: ApplyResult = {
			stopped: undefined,
			restartNeeded: [],
			comparison: { kind: "compared" },
			steps: [
				{ name: "server", hosts: [{ kind: "reloaded", host: "server", report: report([]) }] },
				{
					name: "workers",
					hosts: [
						{ kind: "reloaded", host: "s1", report: report(["probe", "other"]) },
						{ kind: "stopped", host: "s2" },
						{ kind: "failed", host: "s3", error: new Error("worker: gone") },
					],
				},
			],
		};
		assert.deepEqual(applyAnswer(result), {
			steps: [
				{ name: "server", hosts: [{ kind: "reloaded", host: "server", failed: [] }] },
				{
					name: "workers",
					hosts: [
						{ kind: "reloaded", host: "s1", failed: ["probe", "other"] },
						{ kind: "stopped", host: "s2" },
						{ kind: "failed", host: "s3", error: "Error: worker: gone" },
					],
				},
			],
			stopped: null,
			restartNeeded: [],
			comparison: { kind: "compared" },
			lines: [
				"server  server  reloaded",
				"workers  s1  failed: probe, other",
				"workers  s2  stopped",
				"workers  s3  Error: worker: gone",
			],
		});
	});

	it("names the step that stopped the apply", () => {
		const result: ApplyResult = {
			steps: [],
			stopped: { step: "server", error: new Error("built nothing") },
			restartNeeded: [],
			comparison: { kind: "compared" },
		};
		assert.equal(applyAnswer(result).stopped, "server");
	});

	it("names the base files that need a restart, and a base not compared with why", () => {
		const result: ApplyResult = {
			steps: [],
			stopped: undefined,
			restartNeeded: ["/p4/src/api/v1/index.ts", "/p4/src/api/v1/worker.ts"],
			comparison: { kind: "not_compared", failed: [{ base: "server", error: "Error: a syntax error" }] },
		};
		const answer = applyAnswer(result);
		assert.deepEqual(answer.restartNeeded, ["/p4/src/api/v1/index.ts", "/p4/src/api/v1/worker.ts"]);
		assert.deepEqual(answer.comparison, {
			kind: "not_compared",
			failed: [{ base: "server", error: "Error: a syntax error" }],
		});
		assert.deepEqual(answer.lines, [
			"restart needed: /p4/src/api/v1/index.ts, /p4/src/api/v1/worker.ts (p4 restart applies it)",
			"base not compared: server: Error: a syntax error",
		]);
	});
});
