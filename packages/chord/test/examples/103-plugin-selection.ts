// A selection of plugins (ERNDL-1839). The app's `select(found, ctx)` hook runs after every discovery and answers per
// plugin: it loads (required or not), or it is excluded with a reason. An excluded plugin is one discovery did not
// find, on every host: never built, never evaluated, listed in `discovery.excluded`. A plugin answered required makes
// `load` reject when it fails, whatever its root says. `applyOnly(which, steps, ctx)` applies only the plugins whose
// names `which` takes: a switch turns one plugin on or off while another plugin's saved edit stays pending.
// Here: three plugins, `ssh` turned off and `clock` required; then `ssh` on and `notes` off, with `clock` edited.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/103-plugin-selection.ts
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import { createHost } from "../../src/host/index.ts";
import * as chord from "../../src/index.ts";
import { createPlugins, type PluginChoice, type RolloutStep } from "../../src/node/plugins/index.ts";

const context = BACKGROUND_CONTEXT;
const root = await realpath(await mkdtemp(join(tmpdir(), "chord-example-103-")));
const modules = { "@earendil-works/chord": chord };
const facet = (label: string) =>
	`import { defineFacet } from "@earendil-works/chord";\nexport default defineFacet(() => ${JSON.stringify(label)});\n`;

/** Writes `files` (path to text) under the root. */
async function write(files: Readonly<Record<string, string>>): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), text);
	}
}

// 1. Three plugins; the app's switches say `ssh` is off, and `clock` is one the app cannot run without.
await write({ "clock/server.ts": facet("clock"), "notes/server.ts": facet("notes"), "ssh/server.ts": facet("ssh") });
let switches = new Map<string, PluginChoice>([
	["ssh", { kind: "exclude", reason: "Turned off" }],
	["clock", { kind: "load", required: true }],
]);
const plugins = createPlugins(
	{
		roots: [root],
		kinds: { server: { platform: "node", hostPackages: ["@earendil-works/chord"] } },
		// Asked after every discovery with everything found (its plugins, shadowed copies and problems).
		select: async (found) => {
			console.log(`   select asked about: ${found.plugins.map(({ name }) => name).join(", ")}`);
			return switches;
		},
		onError: () => {},
	},
	context,
);
const host = createHost({ onError: () => {} });
await plugins.load(host, { kind: "server", core: [], modules }, context);
const running = () =>
	plugins.current("server")!.map(({ plugin }) => `${plugin.name}${plugin.required ? " (required)" : ""}`);
console.log("1. loaded:", running().join(", "));
console.log(
	"   excluded:",
	plugins.discovery.excluded.map(({ plugin, reason }) => `${plugin.name} (${reason})`).join(", "),
);

// 2. A required plugin that fails rejects a host's load; an optional one would only be reported.
await write({ "clock/server.ts": 'throw new Error("clock is broken");\nexport default {};\n' });
const kinds = { server: { platform: "node", hostPackages: ["@earendil-works/chord"] } } as const;
const broken = createPlugins({ roots: [root], kinds, select: async () => switches, onError: () => {} }, context);
try {
	await broken.load(createHost({ onError: () => {} }), { kind: "server", core: [], modules }, context);
} catch (error) {
	console.log(`2. load rejected: ${(error as Error).message}`);
}
broken.close();

// 3. `ssh` on, `notes` off, each through a scoped apply: only the switched plugin is built or removed; `clock`'s
// edit (fixed again since step 2) stays pending for the next full apply.
await write({ "clock/server.ts": facet("clock v2") });
const server: RolloutStep = plugins.step("server", host);
switches = new Map([
	["notes", { kind: "exclude", reason: "Turned off" }],
	["clock", { kind: "load", required: true }],
]);
for (const name of ["ssh", "notes"]) {
	const applied = await plugins.applyOnly((each) => each === name, [server], context);
	const report = applied.steps[0]!.hosts[0]!;
	const changes = report.kind === "reloaded" ? report.report.plugins : undefined;
	console.log(
		`3. applied ${name}: added ${changes?.added.join(", ") || "-"}, removed ${changes?.removed.join(", ") || "-"}`,
	);
}
await plugins.changedBase(context);
console.log(`   running: ${running().join(", ")}; still dirty: ${plugins.state.value.dirty.join(", ")}`);

await host.close(context);
plugins.close();
await rm(root, { recursive: true, force: true });
