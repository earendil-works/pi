// The one rule of a plugin's state (`contract.ts`'s `failingPlugins` and `pluginState`, target §21): failing now is a
// running host's start failure or a failure in the last apply on a host that still runs (an exited worker's outcome is
// history); the first that applies wins: needs install, failed (changed since when also dirty), changed, loaded.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type ApplyRecord,
	failingPlugins,
	type HostFailures,
	type PluginMarks,
	pluginState,
} from "@earendil-works/p4/v1";

/** One failure of `plugin`. */
const failed = (plugin: string) => ({ plugin, lines: [`${plugin}: broken`] });

/** A record whose workers step reloaded `s1` with `a` failed and `gone` with `b` failed, and whose web publish failed `c`. */
const LAST: ApplyRecord = {
	seq: 1,
	at: 0,
	steps: [
		{ name: "server", hosts: [{ kind: "reloaded", host: "server", failed: [] }] },
		{
			name: "workers",
			hosts: [
				{ kind: "reloaded", host: "s1", failed: [failed("a")] },
				{ kind: "reloaded", host: "gone", failed: [failed("b")] },
			],
		},
		{ name: "web", hosts: [{ kind: "reloaded", host: "web", failed: [failed("c")] }] },
	],
	stopped: null,
	restartNeeded: [],
	comparison: { kind: "compared" },
};

/** The running hosts: the server (`d` failed at its start), the page, worker `s1`. */
const RUNNING: HostFailures[] = [
	{ host: "server", failed: [failed("d")] },
	{ host: "web", failed: [] },
	{ host: "s1", failed: [] },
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
	it("counts a running host's start failure and the last apply's failures on running hosts, not an exited worker's", () => {
		assert.deepEqual([...failingPlugins({ failedAtStart: RUNNING, lastApply: LAST })].sort(), ["a", "c", "d"]);
	});

	it("counts nothing of the last apply on a host that does not run any more", () => {
		const onlyServer = [{ host: "server", failed: [] }];
		assert.deepEqual([...failingPlugins({ failedAtStart: onlyServer, lastApply: LAST })], []);
	});

	it("counts start failures before any apply", () => {
		assert.deepEqual([...failingPlugins({ failedAtStart: RUNNING, lastApply: null })], ["d"]);
	});
});

describe("a plugin's state", () => {
	const failing = new Set(["a"]);

	it("needs install first, also when it fails and is dirty", () => {
		assert.deepEqual(pluginState("a", marks({ install: ["a"], dirty: ["a"] }), failing), { kind: "needs_install" });
	});

	it("is failed, changed since when it is also dirty (a failed build Chord keeps dirty)", () => {
		assert.deepEqual(pluginState("a", marks({ dirty: ["a"] }), failing), { kind: "failed", changedSince: true });
		assert.deepEqual(pluginState("a", marks({}), failing), { kind: "failed", changedSince: false });
	});

	it("is changed when dirty and not failing, else loaded", () => {
		assert.deepEqual(pluginState("b", marks({ dirty: ["b"] }), failing), { kind: "changed" });
		assert.deepEqual(pluginState("b", marks({ dirty: ["a"] }), failing), { kind: "loaded" });
	});
});
