// Plugin layouts (decision "A plugin is a folder of a repository"). A root holds repositories: one without a
// `chord.plugins` list is one plugin, its facet files at its top or in `src/`; one with a list is the plugins it
// lists. Chord names a plugin by its folder's path in the root, never by a `package.json` name; a plugin's
// dependencies are those of the nearest `package.json` above its facet files inside its repository, installed once at
// its install top (the workspace top that lists it, else the `package.json`'s own folder). A build copies any file of
// the root it imports (another plugin's, a repository's `shared/`) and records it: an edit marks every importer.
// Here: a single flat plugin, a single plugin in `src/`, a suite of two plugins sharing one `package.json` and a
// `shared/` file, a workspace of two packages, and a folder that holds no plugin (reported).
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/102-plugin-layout.ts
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import { createPlugins } from "../../src/node/plugins/index.ts";

const context = BACKGROUND_CONTEXT;
const root = await realpath(await mkdtemp(join(tmpdir(), "chord-example-102-")));
const facet = (label: string) =>
	`import { defineFacet } from "@earendil-works/chord";\nexport default defineFacet(() => ${JSON.stringify(label)});\n`;

/** Writes `files` (path to text) under the root. */
async function write(files: Readonly<Record<string, string>>): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), text);
	}
}

// 1. Five repositories in one root.
await write({
	// A single flat plugin: its facet files at its top, no package.json (no dependencies).
	"clock/server.ts": facet("clock"),
	// A single plugin with its sources in src/: still named by its repository.
	"weather/package.json": JSON.stringify({ dependencies: { "weather-api": "1.0.0" } }),
	"weather/README.md": "# weather\n",
	"weather/src/server.ts": facet("weather"),
	// Two plugins of one repository: one package.json, one shared file both copy.
	"polls-suite/package.json": JSON.stringify({ chord: { plugins: ["polls", "stats"] } }),
	"polls-suite/shared/vote.ts": 'export const VOTE = "vote v1";\n',
	"polls-suite/polls/server.ts": 'import { VOTE } from "../shared/vote.ts";\nexport default { setup: () => VOTE };\n',
	"polls-suite/stats/server.ts": 'import { VOTE } from "../shared/vote.ts";\nexport default { setup: () => VOTE };\n',
	// npm workspaces: each package its own package.json, installed once at the workspace top.
	"tools/package.json": JSON.stringify({ workspaces: ["packages/*"], chord: { plugins: ["packages/*"] } }),
	"tools/packages/lint/package.json": JSON.stringify({ dependencies: { "lint-rules": "1.0.0" } }),
	"tools/packages/lint/server.ts": facet("lint"),
	"tools/packages/format/server.ts": facet("format"),
	// A folder with no facet file and no list: no plugin found.
	"notes-on-plugins/README.md": "# just notes\n",
});

// 2. Discovery: each plugin's name, its package's folder and install top (relative to the root).
const plugins = createPlugins(
	{
		roots: [root],
		kinds: { server: { platform: "node", hostPackages: ["@earendil-works/chord"] } },
		onError: () => {},
	},
	context,
);
const shown = (path: string | undefined) => (path === undefined ? "-" : relative(root, path) || ".");
await plugins.build([], context);
for (const plugin of plugins.discovery.plugins) {
	const own = plugin.package;
	console.log(`1. ${plugin.name}: package ${shown(own?.dir)}, installed at ${shown(own?.top)}`);
}
for (const problem of plugins.discovery.problems) console.log(`   reported ${shown(problem.path)}: ${problem.error}`);

// 3. The suite's plugins each copy the shared file; an edit of it marks both.
const scripts = await plugins.scripts("server", context);
for (const { plugin, built } of scripts.filter(({ plugin }) => plugin.name.startsWith("polls-suite/"))) {
	if (built.kind === "script") console.log(`2. ${plugin.name} copied: ${built.copied.map(shown).join(", ")}`);
}
await writeFile(join(root, "polls-suite", "shared", "vote.ts"), 'export const VOTE = "vote v2";\n');
// The watcher's event comes when it comes: wait for it (10 s at most), as an app's apply control does.
const deadline = Date.now() + 10_000;
while (plugins.state.value.dirty.length < 2) {
	if (Date.now() > deadline) throw new Error("the watcher marked no edit within 10 s");
	await new Promise((resolve) => setTimeout(resolve, 10));
}
console.log("3. the shared file edited, dirty:", plugins.state.value.dirty.join(", "));

plugins.close();
await rm(root, { recursive: true, force: true });
