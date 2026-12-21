// Plugin sources on every host (`src/plugin-sources/plugin-sources.ts` through the control plugin's commands, target
// §21, "Plugin sources"): a git source whose plugin has server, worker and web facets, installed, runs on the server, a
// running session's routed worker and the page; updated to a new commit, it is delivered to all three (each runs the
// new copy's folder); removed, no host runs it. Pi Roam's real server and workers; git through `file://` bare
// repositories, no network.
// roam-test: heavy (launches workers and applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { after, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue } from "@earendil-works/pi-roam/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { sourceDirs } from "../../src/files.ts";
import { Probe } from "../plugins/probe/contract.ts";
import { AGENTS_PROBE, letIn, onlyBuiltIns, PROBE, pageHtml } from "../support.ts";
import { warmWorkers } from "../worker-cache.ts";
import { folders, gitRepository } from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

/** A facet that builds and does nothing. */
const QUIET = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** A repository's files: plugin `name` at `version` with a server, a worker and a web facet. */
function everywhere(name: string, version: string): Record<string, string> {
	return {
		"plugin.json": JSON.stringify({ name, version, title: name, description: `The ${name} plugin.` }),
		"server.ts": QUIET,
		"worker.ts": QUIET,
		"web.tsx": QUIET,
	};
}

/** A server with the control plugin, the runner and a session's worker running; its runtime and commands. */
async function started(t: TestContext) {
	const server = await testServer(
		{ plugins: [PROBE, AGENTS_PROBE], leaveOut: onlyBuiltIns("control", "runner", "harness"), bases: "installed" },
		context,
	);
	t.after(() => server.close(context));
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	await warmWorkers(runtime.cacheDir);
	const machineOwner = await owner(server, context);
	await letIn(server.host, ids.session("s1"), machineOwner, context);
	await (await server.client(machineOwner, context)).get(Probe, { session: ids.session("s1") }, context);
	// The page's first set: the web kind runs from here.
	await pageHtml(server.port);
	const commands = (await server.host.registry(ServerCommands, context)).value;
	const command = async <T>(name: string, args: JsonValue): Promise<T> => {
		const found = commands.get(name);
		assert.ok(found !== undefined, `the command ${name}`);
		// The control plugin's answer to its own command, as declared.
		return (await found.run(context, args)) as T;
	};
	return { server, runtime, command };
}

/** The host kinds running a folder under link `link` now, by the base's record (sorted), each with that folder. */
async function foldersOf(runtime: ServerRuntime, link: string): Promise<[string, string][]> {
	const attached = (await runtime.plugins.applied({ advance: () => {}, end: () => {} }, context))!;
	attached.detach();
	return Object.entries(attached.value.kinds)
		.flatMap(([kind, found]): [string, string][] =>
			found.filter(({ plugin }) => plugin === link || plugin.startsWith(`${link}/`)).map(({ dir }) => [kind, dir]),
		)
		.sort(([a], [b]) => a.localeCompare(b));
}

/** What a source command answers: its kind and each source's outcome. */
type Answered = {
	readonly kind: string;
	readonly sources?: readonly { readonly outcome: { readonly kind: string } }[];
	readonly rollout?: { readonly kind: string };
};

describe("a plugin source on every host", () => {
	it("runs on the server, a session's worker and the page once installed and updated, and on none once removed", async (t) => {
		const { server, runtime, command } = await started(t);
		const repository = await gitRepository("hosts", everywhere("acme.hosts", "1.0.0"), temp);
		const installed = await command<Answered>("plugin-install", {
			kind: "source",
			source: repository.source,
			turnOn: [],
		});
		assert.equal(installed.kind, "installed", JSON.stringify(installed));
		const link = runtime.plugins.rows().byName(ids.plugin("acme.hosts"))?.plugin ?? "";
		// Each host runs the folder the link points at: the copy installed now.
		const linked = async () => realpath(join(sourceDirs(server.dataDir).sources, link));
		const first = await linked();
		const everyHost = (dir: string) => ["server", "web", "worker"].map((kind) => [kind, dir]);
		assert.deepEqual(await foldersOf(runtime, link), everyHost(first), "every host runs it");
		await repository.commit(everywhere("acme.hosts", "2.0.0"));
		const updated = await command<Answered>("plugin-update", { source: repository.source });
		assert.deepEqual(
			[updated.sources?.map(({ outcome }) => outcome.kind), updated.rollout?.kind],
			[["updated"], "applied"],
			JSON.stringify(updated),
		);
		const second = await linked();
		assert.notEqual(second, first, "a new copy");
		// Astra, ERNDL-1737 review r6 (3): the same link name before and after said nothing of what each host received.
		assert.deepEqual(await foldersOf(runtime, link), everyHost(second), "every host runs the update's copy");
		const removed = await command<Answered>("plugin-remove", { source: repository.source });
		assert.deepEqual(
			removed.sources?.map(({ outcome }) => outcome.kind),
			["removed"],
		);
		assert.deepEqual(await foldersOf(runtime, link), [], "no host runs it");
	});
});
