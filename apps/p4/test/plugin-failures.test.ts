// Each running host's current failures (`src/plugin-failures.ts`, `control.plugins`' `failedAtStart`): a start sets
// a host's entry (the server's load, the page's first web set, a worker's `ready`), a reload's report takes out what it
// reloaded, a worker's exit removes its entry; a running host without failures has an empty entry; an unchanged
// entry's object stays the same.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ReloadReport } from "@earendil-works/p4/v1";
import { PluginFailures } from "../src/plugin-failures.ts";

/** A report of plugins `failed` failing. */
const failing = (...failed: string[]) => ({
	failed: failed.map((plugin) => ({ plugin, error: new Error(`${plugin}: broken`) })),
});

/** A reload's report: `changed` reloaded, `failed` failing again. */
function reload(changed: readonly string[], failed: readonly string[] = []): ReloadReport {
	return { plugins: { added: [], changed: [...changed], removed: [] }, ...failing(...failed), objects: [] };
}

/** The entries as host and plugin names. */
function shown(failures: PluginFailures): Record<string, string[]> {
	return Object.fromEntries(
		failures.followed.value.map(({ host, failed }) => [host, failed.map(({ plugin }) => plugin)]),
	);
}

describe("each running host's failures", () => {
	it("are the server's start's, until a reload of the server reloads them: a plugin repaired by an apply shows none", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a", "b"));
		assert.deepEqual(shown(failures), { server: ["a", "b"] });
		failures.reloaded("server", reload(["a"]));
		assert.deepEqual(shown(failures), { server: ["b"] });
		// Failing again: the apply's record has it now.
		failures.reloaded("server", reload([], ["b"]));
		assert.deepEqual(shown(failures), { server: [] });
	});

	it("are the page's first web set's; a later web set changes nothing but through its reload report", () => {
		const failures = new PluginFailures();
		failures.webStarted([{ plugin: "c", lines: ["c.tsx:1:1: x"] }]);
		failures.webStarted([]);
		assert.deepEqual(failures.followed.value, [{ host: "web", failed: [{ plugin: "c", lines: ["c.tsx:1:1: x"] }] }]);
		failures.reloaded("web", reload(["c"]));
		assert.deepEqual(shown(failures), { web: [] });
	});

	it("are a worker's latest start's, less what its reloads reloaded, and gone with it", () => {
		const failures = new PluginFailures();
		failures.worker("s1", { kind: "ready", report: failing("a", "b") });
		failures.worker("s2", { kind: "ready", report: failing() });
		assert.deepEqual(shown(failures), { s1: ["a", "b"], s2: [] });
		// A reload lists only what it reloaded: `b`, not reloaded, still fails there.
		failures.worker("s1", { kind: "reloaded", report: reload(["a"]) });
		assert.deepEqual(shown(failures), { s1: ["b"], s2: [] });
		failures.worker("s1", { kind: "exited" });
		assert.deepEqual(shown(failures), { s2: [] });
		// The session's next worker: its own entry.
		failures.worker("s1", { kind: "ready", report: failing("c") });
		assert.deepEqual(shown(failures), { s2: [], s1: ["c"] });
	});

	it("publish nothing for a reload that took nothing out or an exit of a host with no entry", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a"));
		const before = failures.followed.value;
		failures.reloaded("server", reload(["other"]));
		failures.reloaded("s9", reload(["a"]));
		failures.worker("s9", { kind: "exited" });
		assert.equal(failures.followed.value, before);
	});

	it("keep an unchanged host's entry as the same object", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a"));
		const [server] = failures.followed.value;
		failures.worker("s1", { kind: "ready", report: failing() });
		assert.equal(failures.followed.value[0], server);
	});
});
