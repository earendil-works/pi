// Each running host's current failures (`src/plugin-failures.ts`, `control.plugins`' `failures`): every report a host
// makes is its complete list, so the latest replaces its entry (a start's, a step's reload or publication, a worker's
// skip with nothing failing); a worker's exit removes its entry; a report of another incarnation than the session's
// current one is dropped; the base's hosts and the sessions are apart (a session named `server` is a session); an
// unchanged entry's object stays the same. And the ground of a worker's skip report: `runsAll` is false while a build
// of the set failed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ReloadReport, RunningHost } from "@earendil-works/p4/v1";
import { type PluginScript, runsAll } from "@earendil-works/p4/v1/server";
import { failedPlugins } from "../src/failure-lines.ts";
import { PluginFailures } from "../src/plugin-failures.ts";

/** A report of plugins `failed` failing. */
const failing = (...failed: string[]) => ({
	failed: failed.map((plugin) => ({ plugin, error: new Error(`${plugin}: broken`) })),
});

/** A reload's report: `changed` reloaded, `failed` failing. */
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
	it("are the base hosts' latest complete reports", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a", "b"));
		failures.webStarted([{ plugin: "c", lines: ["c.tsx:1:1: x"] }]);
		failures.webStarted([]);
		assert.deepEqual(shown(failures), [
			["server", ["a", "b"]],
			["web", ["c"]],
		]);
		// A step's report replaces the entry: `a` repaired, `b` failing again, `d` failing now, `c` removed from the set.
		failures.baseReported("server", failedPlugins(failing("b", "d").failed));
		failures.baseReported("web", []);
		assert.deepEqual(shown(failures), [
			["server", ["b", "d"]],
			["web", []],
		]);
	});

	it("are each worker incarnation's latest report: its start, a reload, a skip with nothing failing; gone at its exit", () => {
		const failures = new PluginFailures();
		const [one, two] = [{}, {}];
		failures.worker("s1", { kind: "ready", incarnation: one, report: failing("a", "b") });
		failures.worker("s2", { kind: "ready", incarnation: two, report: failing() });
		failures.worker("s1", { kind: "reloaded", incarnation: one, report: reload(["a"], ["b"]) });
		failures.worker("s2", { kind: "reloaded", incarnation: two, report: reload([], ["e"]) });
		assert.deepEqual(shown(failures), [
			["session s1", ["b"]],
			["session s2", ["e"]],
		]);
		// `s2` skips the next reload: it runs the set, nothing fails there.
		failures.worker("s2", { kind: "runs", incarnation: two });
		failures.worker("s1", { kind: "exited", incarnation: one });
		assert.deepEqual(shown(failures), [["session s2", []]]);
	});

	it("drop a report of an incarnation other than the session's current one", () => {
		const failures = new PluginFailures();
		const [old, current] = [{}, {}];
		failures.worker("s1", { kind: "ready", incarnation: old, report: failing() });
		// The session's next worker started (its old one replaced); the old one's late reports change nothing.
		failures.worker("s1", { kind: "ready", incarnation: current, report: failing("fresh") });
		failures.worker("s1", { kind: "runs", incarnation: old });
		failures.worker("s1", { kind: "reloaded", incarnation: old, report: reload(["fresh"]) });
		failures.worker("s1", { kind: "exited", incarnation: old });
		assert.deepEqual(shown(failures), [["session s1", ["fresh"]]]);
		failures.worker("s9", { kind: "runs", incarnation: old });
		assert.deepEqual(shown(failures), [["session s1", ["fresh"]]]);
	});

	it("keep the base's server and a session named server apart", () => {
		const failures = new PluginFailures();
		const worker = {};
		failures.serverStarted(failing("base-broken"));
		failures.worker("server", { kind: "ready", incarnation: worker, report: failing("worker-broken") });
		failures.worker("server", { kind: "runs", incarnation: worker });
		failures.worker("web", { kind: "ready", incarnation: {}, report: failing("w") });
		assert.deepEqual(shown(failures), [
			["server", ["base-broken"]],
			["session server", []],
			["session web", ["w"]],
		]);
	});

	it("keep an unchanged entry as the same object: a skip after nothing failing publishes nothing", () => {
		const failures = new PluginFailures();
		const worker = {};
		failures.serverStarted(failing("a"));
		failures.worker("s1", { kind: "ready", incarnation: worker, report: failing() });
		const before = failures.followed.value;
		failures.worker("s1", { kind: "runs", incarnation: worker });
		failures.worker("s1", { kind: "reloaded", incarnation: worker, report: reload(["b"]) });
		assert.equal(failures.followed.value, before);
		const [server] = before;
		failures.worker("s2", { kind: "ready", incarnation: {}, report: failing() });
		assert.equal(failures.followed.value[0], server);
	});
});

describe("a worker's skip", () => {
	/** A set of plugin `p` at digest 1, with plugin `q` either at digest 1 or a failed build. */
	const set = (q: "script" | "failed") =>
		[
			{ plugin: { name: "p" }, built: { kind: "script", digest: "1" } },
			{
				plugin: { name: "q" },
				built: q === "script" ? { kind: "script", digest: "1" } : { kind: "failed", errors: ["x"] },
			},
		] as unknown as PluginScript[];

	it("happens only when it runs every plugin of the set at its digest: never while a build of the set failed", () => {
		const runs = new Map([
			["p", "1"],
			["q", "1"],
		]);
		assert.equal(runsAll(runs, set("script")), true);
		assert.equal(runsAll(runs, set("failed")), false);
		assert.equal(runsAll(new Map([["p", "1"]]), set("failed")), false);
	});
});
