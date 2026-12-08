// The Plugins chip's state (`chip-state.ts`): the first that applies of a plugin failing now on a running host, base
// files changed, plugins changed or needing install (each once), else none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { HostFailures, PluginMarks } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { chipState } from "../chip-state.ts";

const MARKS: PluginMarks = { dirty: [], install: [], set: false, base: [] };

const CLEAN: readonly HostFailures[] = [
	{ host: { kind: "server" }, failed: [] },
	{ host: { kind: "web" }, failed: [] },
];

const FAILING: readonly HostFailures[] = [
	{ host: { kind: "server" }, failed: [] },
	{
		host: { kind: "web" },
		failed: [{ plugin: ids.pluginPath("coding"), lines: ['plugin "coding": its web facet failed to build:'] }],
	},
];

describe("the Plugins chip's state", () => {
	it("is none when nothing changed, failed or needs a restart", () => {
		assert.deepEqual(chipState(MARKS, CLEAN), { kind: "none" });
	});

	it("counts changed plugins and those needing install, each once", () => {
		assert.deepEqual(
			chipState(
				{
					...MARKS,
					dirty: [ids.pluginPath("a"), ids.pluginPath("b")],
					install: [ids.pluginPath("b"), ids.pluginPath("c")],
				},
				CLEAN,
			),
			{
				kind: "changed",
				count: 3,
			},
		);
	});

	it("says a restart is needed over changed plugins", () => {
		assert.deepEqual(chipState({ ...MARKS, dirty: [ids.pluginPath("a")], base: ["src/server.ts"] }, CLEAN), {
			kind: "restart",
		});
	});

	it("says the apply failed while a running host has a failing plugin, over a restart needed and changes", () => {
		assert.deepEqual(chipState({ ...MARKS, dirty: [ids.pluginPath("coding")], base: ["src/server.ts"] }, FAILING), {
			kind: "failed",
		});
		assert.deepEqual(chipState({ ...MARKS, dirty: [ids.pluginPath("coding")] }, CLEAN), {
			kind: "changed",
			count: 1,
		});
	});
});
