// The one rule of how plugins stand (`plugin-states.ts`, target §21): failing now is a running host's current failure
// (the last apply's record is history, never read); a plugin's state, the first that applies: needs install, failed
// (changed since when also dirty), changed, loaded; the chip's status, the first that applies: a plugin failing now,
// base files changed, plugins changed or needing install (each once), else none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { HostFailures, PluginMarks } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { failingPlugins, pluginState, pluginsStatus } from "../plugin-states.ts";

/** One failure of `plugin`. */
const failed = (name: string) => ({ plugin: ids.pluginPath(name), lines: [`${name}: broken`] });

/** The running hosts: the server (`d` failing), the page (`c`), worker `s1` (`a` and `d`), worker `s2` (none). */
const RUNNING: HostFailures[] = [
	{ host: { kind: "server" }, failed: [failed("d")] },
	{ host: { kind: "web" }, failed: [failed("c")] },
	{ host: { kind: "session", session: ids.session("s1") }, failed: [failed("a"), failed("d")] },
	{ host: { kind: "session", session: ids.session("s2") }, failed: [] },
];

/** Marks with `fields` over none. */
const marks = (fields: Partial<PluginMarks>): PluginMarks => ({
	dirty: [],
	install: [],
	set: false,
	base: [],
	...fields,
});

describe("which plugins fail now", () => {
	it("are every running host's current failures, each plugin once", () => {
		assert.deepEqual([...failingPlugins(RUNNING)].sort(), ["a", "c", "d"]);
	});

	it("are none while every running host reports none", () => {
		assert.deepEqual([...failingPlugins([{ host: { kind: "server" }, failed: [] }])], []);
	});
});

describe("a plugin's state", () => {
	const failing = new Set([ids.pluginPath("a")]);

	it("needs install first, also when it fails and is dirty", () => {
		assert.deepEqual(
			pluginState(
				ids.pluginPath("a"),
				marks({ install: [ids.pluginPath("a")], dirty: [ids.pluginPath("a")] }),
				failing,
			),
			{ kind: "needs_install" },
		);
	});

	it("is failed, changed since when it is also dirty (a failed build Chord keeps dirty)", () => {
		assert.deepEqual(pluginState(ids.pluginPath("a"), marks({ dirty: [ids.pluginPath("a")] }), failing), {
			kind: "failed",
			changedSince: true,
		});
		assert.deepEqual(pluginState(ids.pluginPath("a"), marks({}), failing), { kind: "failed", changedSince: false });
	});

	it("is changed when dirty and not failing, else loaded", () => {
		assert.deepEqual(pluginState(ids.pluginPath("b"), marks({ dirty: [ids.pluginPath("b")] }), failing), {
			kind: "changed",
		});
		assert.deepEqual(pluginState(ids.pluginPath("b"), marks({ dirty: [ids.pluginPath("a")] }), failing), {
			kind: "loaded",
		});
	});
});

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

describe("the chip's status", () => {
	it("is none when nothing changed, failed or needs a restart", () => {
		assert.deepEqual(pluginsStatus(MARKS, CLEAN), { kind: "none" });
	});

	it("counts changed plugins and those needing install, each once", () => {
		assert.deepEqual(
			pluginsStatus(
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
		assert.deepEqual(pluginsStatus({ ...MARKS, dirty: [ids.pluginPath("a")], base: ["src/server.ts"] }, CLEAN), {
			kind: "restart",
		});
	});

	it("says the apply failed while a running host has a failing plugin, over a restart needed and changes", () => {
		assert.deepEqual(
			pluginsStatus({ ...MARKS, dirty: [ids.pluginPath("coding")], base: ["src/server.ts"] }, FAILING),
			{
				kind: "failed",
			},
		);
		assert.deepEqual(pluginsStatus({ ...MARKS, dirty: [ids.pluginPath("coding")] }, CLEAN), {
			kind: "changed",
			count: 1,
		});
	});
});
