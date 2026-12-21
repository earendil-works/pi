// Each running host's current failures (`src/plugin-failures.ts`, `pi.control.plugins`' `failures`):
// every report a host makes is its complete list, so the latest replaces its entry (a start's, a step's reload or
// publication, a worker's skip with nothing failing); a worker's exit removes its entry; a report of a lower worker
// number than the session's highest is dropped, also when a wrap delivers two workers' reports out of order; the base's
// hosts and the sessions are apart (a session named `server` is a session); an unchanged list publishes nothing and
// keeps its entry's object. The page's entry adds the load failures its pages report: once each (answered as new for
// the log), only of plugins the pages are served, shown behind their plugin's build failure while it stands, kept until
// an apply's page step publishes another script of the plugin. And the ground of a worker's skip report: `runsAll` is
// false while a build of the set failed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type HostFailures,
	type LoadedScript,
	type ReloadReport,
	type RunningHost,
} from "@earendil-works/pi-roam/v1";
import { type PluginScript, runsAll } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { failedPlugins } from "../src/failure-lines.ts";
import { PluginFailures } from "../src/plugin-failures.ts";
import { recording } from "./observer.ts";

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

/** A page step that published nothing anew. */
const NONE = { added: [], changed: [], removed: [] };

/** The entries as host names and plugin names, in their order. */
function shown(failures: PluginFailures): [string, string[]][] {
	return failures.followed.value.map(({ host, failed }) => [nameOf(host), failed.map(({ plugin }) => plugin)]);
}

describe("each running host's failures", () => {
	it("are the base hosts' latest complete reports", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a", "b"));
		failures.webStarted([], [{ plugin: ids.pluginPath("c"), lines: ["c.tsx:1:1: x"] }]);
		failures.webStarted([], []);
		assert.deepEqual(shown(failures), [
			["server", ["a", "b"]],
			["web", ["c"]],
		]);
		// A step's report replaces the entry: `a` repaired, `b` failing again, `d` failing now, `c` removed from the set.
		failures.serverReported(failedPlugins(failing("b", "d").failed));
		failures.webReported([], NONE);
		assert.deepEqual(shown(failures), [
			["server", ["b", "d"]],
			["web", []],
		]);
	});

	it("are each worker incarnation's latest report: its start, a reload, a skip with nothing failing; gone at its exit", () => {
		const failures = new PluginFailures();
		const [one, two] = [1, 2];
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: one, report: failing("a", "b") });
		failures.worker(ids.session("s2"), { kind: "ready", incarnation: two, report: failing() });
		failures.worker(ids.session("s1"), { kind: "reloaded", incarnation: one, report: reload(["a"], ["b"]) });
		failures.worker(ids.session("s2"), { kind: "reloaded", incarnation: two, report: reload([], ["e"]) });
		assert.deepEqual(shown(failures), [
			["session s1", ["b"]],
			["session s2", ["e"]],
		]);
		// `s2` skips the next reload: it runs the set, nothing fails there.
		failures.worker(ids.session("s2"), { kind: "runs", incarnation: two });
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: one });
		assert.deepEqual(shown(failures), [["session s2", []]]);
	});

	it("drop a report of a lower worker number than the session's current one", () => {
		const failures = new PluginFailures();
		const [old, current] = [1, 2];
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: old, report: failing() });
		// The session's next worker started (its old one replaced); the old one's late reports change nothing.
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: current, report: failing("fresh") });
		failures.worker(ids.session("s1"), { kind: "runs", incarnation: old });
		failures.worker(ids.session("s1"), { kind: "reloaded", incarnation: old, report: reload(["fresh"]) });
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: old });
		assert.deepEqual(shown(failures), [["session s1", ["fresh"]]]);
		failures.worker(ids.session("s9"), { kind: "runs", incarnation: old });
		assert.deepEqual(shown(failures), [["session s1", ["fresh"]]]);
	});

	it("keep the base's server and a session named server apart", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("base-broken"));
		failures.worker(ids.session("server"), { kind: "ready", incarnation: 1, report: failing("worker-broken") });
		failures.worker(ids.session("server"), { kind: "runs", incarnation: 1 });
		failures.worker(ids.session("web"), { kind: "ready", incarnation: 2, report: failing("w") });
		assert.deepEqual(shown(failures), [
			["server", ["base-broken"]],
			["session server", []],
			["session web", ["w"]],
		]);
	});

	it("keep an unchanged entry as the same object: a skip after nothing failing publishes nothing", () => {
		const failures = new PluginFailures();
		failures.serverStarted(failing("a"));
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 1, report: failing() });
		const before = failures.followed.value;
		failures.worker(ids.session("s1"), { kind: "runs", incarnation: 1 });
		failures.worker(ids.session("s1"), { kind: "reloaded", incarnation: 1, report: reload(["b"]) });
		assert.equal(failures.followed.value, before);
		const [server] = before;
		failures.worker(ids.session("s2"), { kind: "ready", incarnation: 2, report: failing() });
		assert.equal(failures.followed.value[0], server);
	});

	it("publish nothing for a report with the same failures, plugin by plugin and line by line", async () => {
		const failures = new PluginFailures();
		const observer = recording<HostFailures[]>();
		await failures.followed.attach(observer, context);
		failures.serverStarted(failing("a", "b"));
		failures.webStarted([], [{ plugin: ids.pluginPath("c"), lines: ["c.tsx:1:1: x"] }]);
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 1, report: failing("d") });
		const before = failures.followed.value;
		const sends = observer.values.length;
		// The same lists in new arrays, as a clean apply's server, web and workers steps report them.
		failures.serverReported(failedPlugins(failing("a", "b").failed));
		failures.webReported([{ plugin: ids.pluginPath("c"), lines: ["c.tsx:1:1: x"] }], NONE);
		failures.worker(ids.session("s1"), { kind: "reloaded", incarnation: 1, report: reload([], ["d"]) });
		assert.equal(failures.followed.value, before);
		assert.equal(observer.values.length, sends);
		// A changed line, a line more, another plugin with the same lines, a changed order, one plugin fewer: each is a
		// new list.
		failures.webReported([{ plugin: ids.pluginPath("c"), lines: ["c.tsx:1:2: x"] }], NONE);
		failures.webReported([{ plugin: ids.pluginPath("c"), lines: ["c.tsx:1:2: x", "c.tsx:2:1: y"] }], NONE);
		failures.webReported([{ plugin: ids.pluginPath("e"), lines: ["c.tsx:1:2: x", "c.tsx:2:1: y"] }], NONE);
		failures.serverReported(failedPlugins(failing("b", "a").failed));
		failures.serverReported(failedPlugins(failing("b").failed));
		assert.equal(observer.values.length, sends + 5);
		assert.deepEqual(shown(failures), [
			["server", ["b"]],
			["web", ["e"]],
			["session s1", ["d"]],
		]);
	});
});

describe("the page's load failures", () => {
	/** A page's report of `plugin` failing to load with `line`. */
	const loaded = (plugin: string, line: string) => ({ plugin: ids.pluginPath(plugin), lines: [line] });

	it("follow the page's build failures in its entry, each answered once as new, again only with other lines", async () => {
		const failures = new PluginFailures();
		failures.webStarted(["d"], [loaded("c", "c.tsx:1:1: x")]);
		const observer = recording<HostFailures[]>();
		await failures.followed.attach(observer, context);
		assert.deepEqual(failures.pageFailed([loaded("d", "d broken")]), [loaded("d", "d broken")]);
		assert.deepEqual(shown(failures), [["web", ["c", "d"]]]);
		const sends = observer.values.length;
		// A second page, or the same page's next reload, telling the same: nothing new, nothing published.
		assert.deepEqual(failures.pageFailed([loaded("d", "d broken")]), []);
		assert.equal(observer.values.length, sends);
		assert.deepEqual(failures.pageFailed([loaded("d", "d broken otherwise")]), [loaded("d", "d broken otherwise")]);
		assert.deepEqual(failures.followed.value[0]!.failed[1], loaded("d", "d broken otherwise"));
	});

	it("keep and log the failure of a script still served while its plugin's build fails, shown again once a build stands", () => {
		const failures = new PluginFailures();
		failures.webStarted(["c"], []);
		// The rebuild failed: the pages keep the last script, which throws there.
		failures.webReported([loaded("c", "c.tsx:1:1: x")], NONE);
		assert.deepEqual(failures.pageFailed([loaded("c", "c loads badly")]), [loaded("c", "c loads badly")]);
		assert.deepEqual(failures.followed.value[0]!.failed, [loaded("c", "c.tsx:1:1: x")]);
		assert.deepEqual(failures.webLoads(), []);
		// The file back to the script served: built again, nothing published anew.
		failures.webReported([], NONE);
		assert.deepEqual(failures.followed.value[0]!.failed, [loaded("c", "c loads badly")]);
		assert.deepEqual(failures.webLoads(), [loaded("c", "c loads badly")]);
	});

	it("stay until an apply's page step publishes another script of their plugin, then go", () => {
		const failures = new PluginFailures();
		failures.webStarted(["d", "e", "f"], []);
		failures.pageFailed([loaded("d", "d broken"), loaded("e", "e broken"), loaded("f", "f broken")]);
		failures.webReported([], { added: [], changed: ["e"], removed: ["f"] });
		assert.deepEqual(shown(failures), [["web", ["d"]]]);
		assert.deepEqual(failures.webLoads(), [loaded("d", "d broken")]);
	});

	it("are kept only for plugins the pages are served: the first set's built ones, then the steps' added, less their removed", () => {
		const failures = new PluginFailures();
		// `c`'s build failed: the pages run no script of it.
		failures.webStarted(["d"], [loaded("c", "c.tsx:1:1: x")]);
		assert.deepEqual(failures.pageFailed([loaded("c", "late"), loaded("x", "never served")]), []);
		failures.webReported([], { added: ["e"], changed: [], removed: ["d"] });
		// A late report of a removed plugin, and one of an added plugin.
		assert.deepEqual(failures.pageFailed([loaded("d", "d broken"), loaded("e", "e broken")]), [
			loaded("e", "e broken"),
		]);
		assert.deepEqual(shown(failures), [["web", ["e"]]]);
	});

	it("take a page step with no first set before it as the first publication: it serves what it added", () => {
		const failures = new PluginFailures();
		failures.webReported([], { added: ["d"], changed: [], removed: [] });
		assert.deepEqual(failures.pageFailed([loaded("d", "d broken"), loaded("x", "never served")]), [
			loaded("d", "d broken"),
		]);
	});

	it("show before the page's first set, which then adds its build failures and drops those of plugins it doesn't serve", () => {
		const failures = new PluginFailures();
		failures.pageFailed([loaded("d", "d broken"), loaded("x", "x broken")]);
		assert.deepEqual(shown(failures), [["web", ["d", "x"]]]);
		failures.webStarted(["d"], [loaded("c", "c.tsx:1:1: x")]);
		assert.deepEqual(shown(failures), [["web", ["c", "d"]]]);
	});
});

// Astra, piece B round 3 recheck: a runner wrap delivering an old worker's reports after its successor's `ready` showed
// the old worker's failure and then removed the successor's entry.
describe("reports of a session's workers out of order", () => {
	it("keep the newer worker's entry when the older one's ready, reload and exit arrive after its ready", () => {
		const failures = new PluginFailures();
		// Worker 1's reports are held; worker 2 started after it, and its `ready` arrives first.
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 2, report: failing("refused by 2") });
		const before = failures.followed.value;
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 1, report: failing("refused by 1") });
		failures.worker(ids.session("s1"), { kind: "reloaded", incarnation: 1, report: reload([], ["refused by 1"]) });
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: 1 });
		assert.equal(failures.followed.value, before);
		assert.deepEqual(shown(failures), [["session s1", ["refused by 2"]]]);
	});

	it("leave nothing behind when the older worker's reports arrive after the newer one exited", () => {
		const failures = new PluginFailures();
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 2, report: failing("refused by 2") });
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: 2 });
		// The entry and its number are gone: worker 1's late `ready` shows it again, until its own `exited` follows.
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 1, report: failing("refused by 1") });
		assert.deepEqual(shown(failures), [["session s1", ["refused by 1"]]]);
		failures.worker(ids.session("s1"), { kind: "reloaded", incarnation: 1, report: reload([], ["refused by 1"]) });
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: 1 });
		assert.deepEqual(shown(failures), []);
	});

	// Astra, piece B round 3 recheck 2: a healthy worker replaced while its predecessor's exit was in transit
	// republished the unchanged list.
	it("publish nothing for a next worker with its predecessor's list before the predecessor's exit, and keep its number", async () => {
		const failures = new PluginFailures();
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 1, report: failing() });
		const before = failures.followed.value;
		const observer = recording<HostFailures[]>();
		await failures.followed.attach(observer, context);
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 2, report: failing() });
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: 1 });
		assert.deepEqual(observer.values, []);
		assert.equal(failures.followed.value, before);
		// The kept number is the next worker's: its exit removes the entry.
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: 2 });
		assert.deepEqual(observer.values, [[]]);
	});

	it("publish a next worker's entry that moves or whose list changed", async () => {
		const failures = new PluginFailures();
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 1, report: failing() });
		failures.worker(ids.session("s2"), { kind: "ready", incarnation: 2, report: failing() });
		const observer = recording<HostFailures[]>();
		await failures.followed.attach(observer, context);
		// `s1`'s next worker goes last, behind `s2`; then the one after it fails `x`.
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 3, report: failing() });
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 4, report: failing("x") });
		assert.equal(observer.values.length, 2);
		assert.deepEqual(shown(failures), [
			["session s2", []],
			["session s1", ["x"]],
		]);
	});

	it("drop the older worker's reports while the newer one runs, and apply the newer one's", () => {
		const failures = new PluginFailures();
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 1, report: failing("a") });
		failures.worker(ids.session("s1"), { kind: "ready", incarnation: 2, report: failing("b") });
		failures.worker(ids.session("s1"), { kind: "runs", incarnation: 1 });
		failures.worker(ids.session("s1"), { kind: "reloaded", incarnation: 2, report: reload([], ["c"]) });
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: 1 });
		assert.deepEqual(shown(failures), [["session s1", ["c"]]]);
		failures.worker(ids.session("s1"), { kind: "exited", incarnation: 2 });
		assert.deepEqual(shown(failures), []);
	});
});

describe("a worker's skip", () => {
	/** A set of plugin `p` at digest 1, with plugin `q` either at digest 1 or a failed build. */
	const set = (q: "script" | "failed") =>
		[
			{ plugin: { name: "p", dir: "/plugins/p" }, built: { kind: "script", digest: "1" } },
			{
				plugin: { name: "q", dir: "/plugins/q" },
				built: q === "script" ? { kind: "script", digest: "1" } : { kind: "failed", errors: ["x"] },
			},
		] as unknown as PluginScript[];
	const p: LoadedScript = { digest: "1", dir: "/plugins/p" };

	it("happens only when it runs every plugin of the set at its digest from its directory: never while a build of the set failed", () => {
		const runs = new Map([
			["p", p],
			["q", { digest: "1", dir: "/plugins/q" }],
		]);
		assert.equal(runsAll(runs, set("script")), true);
		assert.equal(runsAll(runs, set("failed")), false);
		assert.equal(runsAll(new Map([["p", p]]), set("failed")), false);
		// The same digest from another directory binds another `pluginFile` (ERNDL-1548).
		assert.equal(runsAll(new Map([...runs, ["q", { digest: "1", dir: "/other/q" }]]), set("script")), false);
	});
});
