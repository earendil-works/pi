// `/v1/testing`'s helpers for a kind's and a plugin's tests. `thingsStore`: one binding of the things store per host,
// however often a test asks. `pluginFacet`: a plugin in a repository of several builds as a Pi's root builds it, named
// `<repository>/<plugin>` and importing the repository's files. `kindServer`: a start that fails leaves no host, store
// or directory behind.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { kindServer, pluginFacet, thingsStore, workerScripts } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../src/things/contract.server.ts";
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

it("pluginFacet builds a plugin of a repository of several as a Pi's root does: named in it, importing its files", async () => {
	const root = await realpath(await mkdtemp(join(tmpdir(), "p4-plugin-facet-suite-")));
	const suite = join(root, "suite");
	try {
		await mkdir(join(suite, "polls"), { recursive: true });
		await mkdir(join(suite, "stats"));
		await writeFile(join(suite, "package.json"), JSON.stringify({ chord: { plugins: ["polls", "stats"] } }));
		await writeFile(join(suite, "shared.ts"), `export { defineFacet } from "@earendil-works/p4/v1";\n`);
		await writeFile(
			join(suite, "polls/worker.ts"),
			`import { defineFacet } from "../shared.ts";\nexport default defineFacet(() => {});\n`,
		);
		await writeFile(
			join(suite, "stats/worker.ts"),
			`import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n`,
		);
		const production = await workerScripts(root, context);
		assert.deepEqual(
			production.map(({ plugin, built }) => [plugin.name, built.kind]),
			[
				["suite/polls", "script"],
				["suite/stats", "script"],
			],
		);
		assert.equal((await pluginFacet(join(suite, "polls"), "worker", context)).name, "suite/polls");
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

it("kindServer leaves nothing behind when its plugin's setup fails", async () => {
	const temp = await mkdtemp(join(tmpdir(), "p4-kind-server-failed-"));
	const before = process.env.TMPDIR;
	// The helpers make their folders in the temporary folder Node names at each call.
	process.env.TMPDIR = temp;
	try {
		const broken = defineFacet(() => {
			throw new Error("bad setup");
		});
		await assert.rejects(kindServer({ name: "test.broken", root: temp, server: broken }, NotesKind, context), {
			message: /plugins failed/,
		});
		assert.deepEqual(await readdir(temp), []);
	} finally {
		if (before === undefined) delete process.env.TMPDIR;
		else process.env.TMPDIR = before;
		await rm(temp, { recursive: true, force: true });
	}
});
