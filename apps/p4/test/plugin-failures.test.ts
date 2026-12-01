// Each running host's current failures (`src/plugin-failures.ts`, `control.plugins`' `failures`): a start makes a new
// incarnation of its host's entry (the server's load, the page's first web set, a worker's `ready`), a reload's report
// takes out what it reloaded and puts in what failed again, a plugin an apply set up everywhere leaves the entries of
// the incarnations up to the rollout's start and no later one, a worker's exit removes its entry; the base's hosts and
// the sessions are apart (a session named `server` is a session); a running host without failures has an empty entry;
// an unchanged entry's object stays the same.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ReloadReport, RunningHost } from "@earendil-works/p4/v1";
import { PluginFailures } from "../src/plugin-failures.ts";

/** A report of plugins `failed` failing. */
const failing = (...failed: string[]) => ({
	failed: failed.map((plugin) => ({ plugin, error: new Error(`${plugin}: broken`) })),
});

/** A reload's report: `changed` reloaded, `failed` failing again. */
function reload(changed: readonly string[], failed: readonly string[] = []): ReloadReport {
	return { plugins: { added: [], changed: [...changed], removed: [] }, ...failing(...failed), objects: [] };
}

/** A host as the test names it: `server`, `web`, `session s1`. */
function nameOf(host: RunningHost): string {
	return host.kind === "session" ? `session ${host.session}` : host.kind;
}

/** The entries as host names and plugin names, in their order. */
function shown(failures: PluginFailures): [string, string[]][] {
	return failures.followed.value.map(({ host, failed }) => [nameOf(host), failed.map(({ plugin }) => plugin)]);
}

describe("each running host's failures", () => {
	it("are the server's start's, less what a reload repaired, plus what failed again in it (also an unrelated apply's)", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a", "b"));
		assert.deepEqual(shown(failures), [["server", ["a", "b"]]]);
		failures.baseReloaded("server", reload(["a"]));
		assert.deepEqual(shown(failures), [["server", ["b"]]]);
		// Failing again, rebuilt by an apply of another plugin: still failing, now with its new lines.
		failures.baseReloaded("server", reload(["other"], ["b"]));
		assert.deepEqual(shown(failures), [["server", ["b"]]]);
		// A plugin whose new code fails in an apply, though it set up at the start, fails now.
		failures.baseReloaded("server", reload([], ["b", "c"]));
		assert.deepEqual(shown(failures), [["server", ["b", "c"]]]);
		failures.baseReloaded("server", reload(["b", "c"]));
		assert.deepEqual(shown(failures), [["server", []]]);
	});

	it("are the page's first web set's; a later web set changes nothing but through its reload report", () => {
		const failures = new PluginFailures();
		failures.webStarted([{ plugin: "c", lines: ["c.tsx:1:1: x"] }]);
		failures.webStarted([]);
		assert.deepEqual(failures.followed.value, [
			{ host: { kind: "web" }, failed: [{ plugin: "c", lines: ["c.tsx:1:1: x"] }] },
		]);
		failures.baseReloaded("web", reload(["c"]));
		assert.deepEqual(shown(failures), [["web", []]]);
	});

	it("are a worker's latest start's, less what its reloads reloaded, plus what failed in them, and gone with it", () => {
		const failures = new PluginFailures();
		failures.worker("s1", { kind: "ready", report: failing("a", "b") });
		failures.worker("s2", { kind: "ready", report: failing() });
		// A reload lists only what it reloaded: `b`, not reloaded, still fails there.
		failures.worker("s1", { kind: "reloaded", report: reload(["a"]) });
		failures.worker("s2", { kind: "reloaded", report: reload([], ["e"]) });
		assert.deepEqual(shown(failures), [
			["session s1", ["b"]],
			["session s2", ["e"]],
		]);
		failures.worker("s1", { kind: "exited" });
		// The session's next worker: its own entry, nothing of the worker before it.
		failures.worker("s1", { kind: "ready", report: failing("c") });
		assert.deepEqual(shown(failures), [
			["session s2", ["e"]],
			["session s1", ["c"]],
		]);
	});

	it("keep the base's server and a session named server apart", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("base-broken"));
		failures.worker("server", { kind: "ready", report: failing("worker-broken") });
		failures.worker("server", { kind: "reloaded", report: reload(["base-broken"]) });
		assert.deepEqual(shown(failures), [
			["server", ["base-broken"]],
			["session server", ["worker-broken"]],
		]);
		failures.worker("server", { kind: "exited" });
		assert.deepEqual(shown(failures), [["server", ["base-broken"]]]);
	});

	it("leave out a plugin an apply set up everywhere on the hosts that ran when its rollout began, not on one started since", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a", "b"));
		failures.worker("s1", { kind: "ready", report: failing("a") });
		const begun = failures.incarnation();
		// A worker that started during the rollout with the shipped bytes and failed them.
		failures.worker("s2", { kind: "ready", report: failing("a") });
		failures.cleared(["a"], begun);
		assert.deepEqual(shown(failures), [
			["server", ["b"]],
			["session s1", []],
			["session s2", ["a"]],
		]);
	});

	it("publish nothing for a clearing, a reload or an exit that changed no entry", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a"));
		const before = failures.followed.value;
		failures.cleared(["z"], failures.incarnation());
		failures.cleared([], failures.incarnation());
		failures.cleared(["a"], 0);
		failures.baseReloaded("server", reload(["other"]));
		failures.baseReloaded("web", reload(["a"]));
		failures.worker("s9", { kind: "reloaded", report: reload(["a"]) });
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
