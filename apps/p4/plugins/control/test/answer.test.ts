// The control plugin's answer to `apply` (`answer.ts`): each host's outcome for programs (the plugins that failed, a
// stop, an error), the step that stopped the apply, and one line per host as `p4 apply` prints it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RolloutResult } from "@earendil-works/p4/v1/server";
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
		const result: RolloutResult = {
			stopped: undefined,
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
			lines: [
				"server  server  reloaded",
				"workers  s1  failed: probe, other",
				"workers  s2  stopped",
				"workers  s3  Error: worker: gone",
			],
		});
	});

	it("names the step that stopped the apply", () => {
		const result: RolloutResult = { steps: [], stopped: { step: "server", error: new Error("built nothing") } };
		assert.equal(applyAnswer(result).stopped, "server");
	});
});
