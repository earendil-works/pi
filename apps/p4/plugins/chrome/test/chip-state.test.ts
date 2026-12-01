// The Plugins chip's state (`chip-state.ts`): the first that applies of a plugin failing now, base files changed,
// plugins changed or needing install (each once), else none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ApplyRecord, FailureView, PluginMarks } from "@earendil-works/p4/v1";
import { chipState } from "../chip-state.ts";

const MARKS: PluginMarks = { dirty: [], install: [], set: false, base: [] };

const CLEAN: FailureView = { failedAtStart: [{ host: "server", failed: [] }], lastApply: null };

const FAILING: FailureView = {
	failedAtStart: [{ host: "web", failed: [{ plugin: "coding", lines: ['plugin "coding": its web facet failed'] }] }],
	lastApply: null,
};

/** A last apply whose web step failed `plugin` on host `host`. */
function applied(host: string, plugin: string): ApplyRecord {
	return {
		seq: 1,
		at: 0,
		steps: [{ name: "web", hosts: [{ kind: "reloaded", host, failed: [{ plugin, lines: ["x"] }] }] }],
		stopped: null,
		restartNeeded: [],
		comparison: { kind: "compared" },
	};
}

describe("the Plugins chip's state", () => {
	it("is none when nothing changed, failed or needs a restart", () => {
		assert.deepEqual(chipState(MARKS, CLEAN), { kind: "none" });
	});

	it("counts changed plugins and those needing install, each once", () => {
		assert.deepEqual(chipState({ ...MARKS, dirty: ["a", "b"], install: ["b", "c"] }, CLEAN), {
			kind: "changed",
			count: 3,
		});
	});

	it("says a restart is needed over changed plugins", () => {
		assert.deepEqual(chipState({ ...MARKS, dirty: ["a"], base: ["src/server.ts"] }, CLEAN), { kind: "restart" });
	});

	it("says the apply failed over a restart needed and changed plugins", () => {
		assert.deepEqual(chipState({ ...MARKS, dirty: ["coding"], base: ["src/server.ts"] }, FAILING), {
			kind: "failed",
		});
	});

	it("counts a failure in the last apply only on a host that runs", () => {
		const running: FailureView = {
			failedAtStart: [{ host: "web", failed: [] }],
			lastApply: applied("web", "coding"),
		};
		assert.deepEqual(chipState(MARKS, running), { kind: "failed" });
		const exited: FailureView = { failedAtStart: [{ host: "web", failed: [] }], lastApply: applied("s1", "coding") };
		assert.deepEqual(chipState(MARKS, exited), { kind: "none" });
	});
});
