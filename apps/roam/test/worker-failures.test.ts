// What a plugin's worker facet failing does to a session's worker (`src/worker.ts`, Chord's `crossed`), on the real
// server with its workers as real processes: optional worker facets that throw at evaluation, at setup, a Chord error,
// and an error whose message can't be read, are reported on that session's host (Chord's code kept) while the worker
// says ready and another plugin's object there goes live; a required plugin's worker
// facet that throws (control's) fails every session's start as an ordinary crash, again at a retry. Each case has its
// own server: each starts on other plugins.

import assert from "node:assert/strict";
import { cp, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type HostFailures, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, WorkerRunners } from "@earendil-works/pi-roam/v1/server";
import { ids, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { PLUGINS } from "../src/install.ts";
import { recording } from "./observer.ts";
import { Probe } from "./plugins/probe/contract.ts";
import { AGENTS_PROBE, ANN, letIn, manifestOf, onlyBuiltIns, PROBE, written } from "./support.ts";
import { eventually } from "./until.ts";
import { warmWorkers } from "./worker-cache.ts";

/** A temporary folder of the case's own, removed after it. */
async function folder(t: TestContext, prefix: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** The probe on session `id`'s worker, held by a client signed in as Ann (closed after the case). */
async function probe(t: TestContext, server: TestServer, id: ReturnType<typeof ids.session>) {
	const client = await server.client(ANN, context);
	t.after(() => client.close(context));
	return client.hold(Probe, { session: id }, context);
}

/** What a setup that throws `thrown` (an expression) looks like as a worker facet. */
const throwingAtSetup = (thrown: string) =>
	`import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { void invalid; throw ${thrown}; });\n`;

describe("an optional worker facet that fails", () => {
	it("is reported on its session's host while the worker says ready and another plugin's object goes live", async (t) => {
		const data = await folder(t, "pi-roam-worker-");
		const plugins = join(data, "plugins");
		const facets: Readonly<Record<string, string>> = {
			"at-evaluation": 'throw new Error("broken at evaluation");\nexport default {};\n',
			"at-setup": throwingAtSetup('new Error("broken at setup")'),
			"chord-error":
				'import { invalid } from "@earendil-works/pi-roam/v1";\nthrow invalid("args", "refused at evaluation");\nexport default {};\n',
			unreadable: throwingAtSetup(
				'Object.defineProperty(new Error("x"), "message", { get() { throw new Error("no message"); } })',
			),
		};
		for (const [name, source] of Object.entries(facets)) {
			await written(join(plugins, name, "plugin.json"), manifestOf(name));
			await writeFile(join(plugins, name, "worker.ts"), source);
		}
		const server = await testServer(
			{ dataDir: data, plugins: [PROBE, AGENTS_PROBE], leaveOut: onlyBuiltIns("runner"), bases: "installed" },
			context,
		);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		await warmWorkers(runtime.cacheDir);
		const id = ids.session("s1");
		await letIn(server.host, id, ANN, context);
		const failures = recording<readonly HostFailures[]>();
		const attached = await runtime.plugins.failures(failures, context);
		t.after(() => attached?.detach());
		const held = await probe(t, server, id);
		await until(held.state, (state) => state.kind === "live", within("the probe live beside them", context));
		const onSession = () =>
			(failures.values.at(-1) ?? (attached?.value as readonly HostFailures[]))
				.find(({ host }) => host.kind === "session" && host.session === id)
				?.failed.map(({ plugin, lines }) => [plugin, lines[0]]) ?? [];
		await eventually(onSession, (failed) => failed.length === 4);
		assert.deepEqual(
			onSession().sort(),
			[
				["at-evaluation", "broken at evaluation"],
				["at-setup", 'plugin "at-setup": broken at setup'],
				["chord-error", "invalid: refused at evaluation"],
				// Chord's setup wrapper reads the message: the getter's own error is what failed.
				["unreadable", "no message"],
			],
			"each failure on the session's host, a Chord error by its code, an unreadable message never ending the worker",
		);
		(await server.host.registry(WorkerRunners, context)).value!.stop(id);
	});
});

describe("a required plugin's worker facet that fails", () => {
	it("fails every session's start as an ordinary crash, again at a retry", async (t) => {
		// The built-ins the probe's sessions need, control's worker facet throwing.
		const copy = await folder(t, "pi-roam-builtin-");
		// The whole root, so the kept plugins' contract imports resolve; only the runner and control run.
		await cp(PLUGINS, copy, { recursive: true, filter: (path) => basename(path) !== "test" });
		await writeFile(join(copy, "control", "worker.ts"), throwingAtSetup('new Error("control broken")'));
		const server = await testServer(
			{
				builtIn: copy,
				leaveOut: onlyBuiltIns("runner", "control"),
				plugins: [PROBE, AGENTS_PROBE],
				bases: "installed",
			},
			context,
		);
		t.after(() => server.close(context));
		await warmWorkers((await server.host.registry(ServerRuntime, context)).value.cacheDir);
		/** A new hold of the probe on `id`'s worker, once it failed: an ordinary crash. */
		const crashes = async (id: ReturnType<typeof ids.session>) => {
			const held = await probe(t, server, id);
			const failed = await until(
				held.state,
				(state) => state.kind === "failed",
				within("the session's start failed", context),
			);
			assert.ok(failed.kind === "failed" && failed.cause.kind === "waiting", JSON.stringify(failed));
			assert.match(failed.cause.error.message, /worker exited \(code 1\)/, "an ordinary crash");
		};
		for (const session of ["s1", "s2"]) {
			await letIn(server.host, ids.session(session), ANN, context);
			await crashes(ids.session(session));
		}
		// A retry starts a worker with the same scripts: it fails the same way.
		(await server.host.registry(WorkerRunners, context)).value!.retry(ids.session("s1"));
		await crashes(ids.session("s1"));
	});
});
