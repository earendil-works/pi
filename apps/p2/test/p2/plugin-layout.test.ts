// p2's plugins are laid out for Chord's plugin builder (`@earendil-works/chord/plugins`): `plugins/` is one repository
// whose every folder is a plugin named after it, every facet builds on its own against p2's plugin API (`@p2/app/v1`),
// with no import of base code by path or of Chord directly; a test's selection of plugins is a root Chord lists without
// problems.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";
import { buildFacet, discoverPlugins } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT } from "@p2/app/v1";
import { WORKER_PACKAGES } from "../../src/hosts/host-packages.ts";
import { createP2Plugins, SERVER_PACKAGES } from "../../src/hosts/plugins.ts";
import { APP } from "./helpers.ts";

const KINDS = ["server", "worker", "tui", "web"] as const;

/**
 * The packages a TUI or web facet shares with its host as instances (never bundled), besides the API. Server and worker
 * facets get exactly what their hosts supply (`SERVER_PACKAGES`, `WORKER_PACKAGES`), so this test cannot drift from
 * them.
 */
const SHARED = [
	"@earendil-works/pi-ai",
	"@earendil-works/pi-ai/api/anthropic-messages.lazy",
	"@earendil-works/pi-ai/api/google-generative-ai.lazy",
	"@earendil-works/pi-ai/api/openai-completions.lazy",
	"@earendil-works/pi-ai/api/openai-responses.lazy",
	"@earendil-works/pi-ai/models",
	"@earendil-works/pi-ai/providers/all",
	"@earendil-works/pi-ai/providers/faux",
	"@earendil-works/pi-ai/providers/radius",
	"@earendil-works/pi-ai/providers/radius-config",
	"@earendil-works/pi-codemode",
	"@earendil-works/pi-durable",
	"@earendil-works/pi-durable/codemode",
	"@earendil-works/pi-durable/env",
	"@earendil-works/pi-durable/env/node",
	"@earendil-works/pi-durable/tool-search",
	"@earendil-works/pi-durable/tools",
	"@earendil-works/pi-env",
	"@earendil-works/pi-mcp",
	"@earendil-works/pi-mcp/oauth",
	"@earendil-works/pi-schema",
	"@earendil-works/pi-schema/formats",
	"@earendil-works/pi-tui",
	"ws",
	"yaml",
];

/** The host packages each kind may import: React and React DOM in the page (docs/plugin-loading.md, host packages). */
const HOST_PACKAGES: Record<(typeof KINDS)[number], readonly string[]> = {
	server: Object.keys(SERVER_PACKAGES),
	worker: Object.keys(WORKER_PACKAGES),
	tui: ["@p2/app/v1", "@p2/app/v1/tui", ...SHARED],
	web: ["@p2/app/v1", "@p2/app/v1/web", "react", "react/jsx-runtime", "react-dom", ...SHARED],
};

test("every plugin directory is a plugin named after it", async () => {
	const { plugins, problems } = await discoverPlugins(
		[{ path: join(APP, "plugins"), required: true }],
		{ kinds: [...KINDS] },
		BACKGROUND_CONTEXT,
	);
	assert.deepEqual(problems, []);
	for (const plugin of plugins) assert.equal(plugin.name, relative(join(APP, "plugins"), plugin.dir));
});

test("every server, worker, TUI and web facet builds against the plugin API alone", async () => {
	const { plugins } = await discoverPlugins(
		[{ path: join(APP, "plugins"), required: true }],
		{ kinds: [...KINDS] },
		BACKGROUND_CONTEXT,
	);
	const failures: string[] = [];
	for (const plugin of plugins) {
		for (const kind of KINDS) {
			if (plugin.facets[kind] === undefined) continue;
			const built = await buildFacet(
				plugin,
				kind,
				{
					hostPackages: [...HOST_PACKAGES[kind]],
					platform: kind === "web" ? "browser" : "node",
					api: { name: "@p2/app", versions: ["v1"] },
				},
				BACKGROUND_CONTEXT,
			);
			if (built.kind === "failed") failures.push(...built.errors.map((error) => `${plugin.name}/${kind}: ${error}`));
		}
	}
	assert.deepEqual(failures, []);
});

test("p2's tsconfig maps every workspace package the repository's maps, and the plugin API", () => {
	const paths = (directory: string) =>
		(
			JSON.parse(readFileSync(join(directory, "tsconfig.json"), "utf8")) as {
				compilerOptions: { paths: Record<string, string[]> };
			}
		).compilerOptions.paths;
	const repository = resolve(APP, "../..");
	const absolute = (directory: string, entries: Record<string, string[]>) =>
		Object.fromEntries(
			Object.entries(entries).map(([pattern, targets]) => [
				pattern,
				targets.map((target) => resolve(directory, target)),
			]),
		);
	const own = absolute(APP, paths(APP));
	for (const [pattern, targets] of Object.entries(absolute(repository, paths(repository)))) {
		if (pattern.startsWith("@earendil-works/") || pattern === "typebox")
			assert.deepEqual(own[pattern], targets, pattern);
	}
	assert.deepEqual(own["@p2/app/v1"], [join(APP, "src/api/v1/index.ts")]);
});

for (const selection of [[], ["quiet-tools", "chat"]]) {
	test(`a selection of ${JSON.stringify(selection)} is a root Chord lists without problems (terminal-only plugins left to p2)`, async () => {
		const selected = createP2Plugins(selection, () => {}, BACKGROUND_CONTEXT);
		try {
			await selected.plugins.build([], BACKGROUND_CONTEXT);
			assert.deepEqual(selected.plugins.discovery.problems, []);
			const names = selected.plugins.discovery.plugins.map(({ name }) => name);
			assert.deepEqual(names, selection.includes("chat") ? ["chat"] : []);
		} finally {
			selected.close();
		}
	});
}
