// `/v1/testing`'s helpers for a kind's and a plugin's tests. `thingsStore`: one binding of the things store per host,
// however often a test asks. `pluginFacet`: a plugin found in the root its test names, as `workerScripts` finds it (a
// scoped repository's plugin named `@scope/<repository>/<plugin>`, importing the repository's files; past a repository
// listing further up); a built-in in the built-in plugins' root; a lone folder as a root of its own. `kindServer`: a
// start that fails leaves no host, store or directory behind.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { builtInPlugin, kindServer, pluginFacet, thingsStore, workerScripts } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../src/things/contract.server.ts";
import { manifestOf } from "./support.ts";
import { world } from "./things/world.ts";

it("thingsStore binds the things store once per host, however often a test asks", async () => {
	const w = await world(context);
	try {
		const ask = () => w.host.root(async (ctx) => void (await (await thingsStore(w.host, ctx)).persons(ctx)), context);
		await ask();
		const bindings = w.host.references(ThingsStore);
		const first = bindings.value.length;
		for (let i = 0; i < 20; i++) await ask();
		assert.equal(bindings.value.length, first);
	} finally {
		await w.close(context);
	}
});

it("pluginFacet names and builds a plugin as its root does: a scoped repository's, importing its files", async () => {
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-plugin-facet-suite-")));
	const suite = join(root, "@acme/suite");
	try {
		await mkdir(join(suite, "polls"), { recursive: true });
		await mkdir(join(suite, "stats"));
		await writeFile(join(suite, "package.json"), JSON.stringify({ chord: { plugins: ["polls", "stats"] } }));
		await writeFile(join(suite, "shared.ts"), `export { defineFacet } from "@earendil-works/pi-roam/v1";\n`);
		for (const name of ["polls", "stats"])
			await writeFile(join(suite, name, "plugin.json"), manifestOf(`acme.${name}`));
		await writeFile(
			join(suite, "polls/worker.ts"),
			`import { defineFacet } from "../shared.ts";\nexport default defineFacet(() => {});\n`,
		);
		await writeFile(
			join(suite, "stats/worker.ts"),
			`import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n`,
		);
		const production = await workerScripts(root, context);
		assert.deepEqual(
			production.map(({ plugin, built }) => [plugin.name, built.kind]),
			[
				["@acme/suite/polls", "script"],
				["@acme/suite/stats", "script"],
			],
		);
		const polls = await pluginFacet(join(suite, "polls"), "worker", context, { root });
		assert.equal(polls.name, "@acme/suite/polls");
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

it("pluginFacet finds a plugin in the root its test names, past a repository listing further up", async () => {
	// The runner's test plugins: a root of their own inside the built-in plugins' repository (`plugins/package.json`).
	const root = "plugins/runner/test/workers";
	const gated = (await workerScripts(root, context)).find(({ plugin }) => plugin.name === "gated");
	assert.equal(gated?.built.kind, "script");
	assert.equal((await pluginFacet(join(root, "gated"), "worker", context, { root })).name, "gated");
});

it("pluginFacet takes a built-in from the built-in plugins' root and a lone folder as a root of its own", async () => {
	assert.equal((await pluginFacet(builtInPlugin("markdown-documents"), "server", context)).name, "markdown-documents");
	assert.equal((await pluginFacet("test/plugins/box-machine", "server", context)).name, "box-machine");
});

it("kindServer leaves nothing behind when its plugin's setup fails", async () => {
	const temp = await mkdtemp(join(tmpdir(), "pi-roam-kind-server-failed-"));
	const before = process.env.TMPDIR;
	// The helpers make their folders in the temporary folder Node names at each call.
	process.env.TMPDIR = temp;
	try {
		const broken = defineFacet(() => {
			throw new Error("bad setup");
		});
		await assert.rejects(kindServer({ name: "test.broken", root: temp, server: broken }, DocumentKind, context), {
			message: /plugins failed/,
		});
		assert.deepEqual(await readdir(temp), []);
	} finally {
		if (before === undefined) delete process.env.TMPDIR;
		else process.env.TMPDIR = before;
		await rm(temp, { recursive: true, force: true });
	}
});
