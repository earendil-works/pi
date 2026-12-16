// Discovery's choice of which plugins load (`src/selection-hook.ts`): each chosen row's switch from the rule and its
// choice for Chord (a selected plugin loads, required when its switch is; any other is excluded with why); a refused
// row gets no choice; the required set, while no step gives one, is a required root's chosen plugins; the steps'
// places run in order; the judgement is found again by the choices Chord installed; a discovery that can't be judged
// is refused before Chord installs it. Then on p4's real server: a plugin off by its manifest's default is listed off
// and never loaded, and one on loads.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Discovery, PluginsDiscovery } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT as context, type PluginManifest, type PluginRow } from "@earendil-works/p4/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids, testServer } from "@earendil-works/p4/v1/testing";
import type { ConfigSource } from "../src/api/v1/shared/config-layer.ts";
import type { SelectionSnapshot } from "../src/plugin-selection.ts";
import { SelectionHook, type SelectionInputs } from "../src/selection-hook.ts";
import { recording } from "./observer.ts";
import { onlyBuiltIns } from "./support.ts";

/** The Pi's file. */
const PI_JSON: ConfigSource = { kind: "file", path: "/home/ana/.config/pi/server/default/pi.json" };

/** No switch set anywhere. */
const NO_INPUTS: SelectionInputs = { denied: new Map(), file: { off: new Map(), on: new Map() }, switches: new Map() };

/** A discovery as Chord found it: what the stand-in selection judges. */
const FOUND: Discovery = { plugins: [], shadowed: [], problems: [] };

describe("which discovered plugins load", () => {
	it("a plugin on loads, one off by its default or by pi.json is excluded with why, each row with its switch", async () => {
		const rows = [row("polls", "acme.polls"), row("ports", "acme.ports", { off: true }), row("ssh", "acme.ssh")];
		const file = { off: new Map([[ids.plugin("acme.ssh"), PI_JSON]]), on: new Map() };
		const hook = new SelectionHook(judging(rows), { ...NO_INPUTS, file });
		const choices = await hook.select(FOUND, context);
		assert.deepEqual(
			choices,
			new Map([
				["polls", { kind: "load", required: false }],
				["ports", { kind: "exclude", reason: "turned off" }],
				["ssh", { kind: "exclude", reason: "turned off in pi.json" }],
			]),
			"the off plugins excluded",
		);
		const judged = await hook.judge({ ...FOUND, excluded: [], choices }, context);
		assert.deepEqual(
			judged.rows.map(({ plugin, switch: current }) => [plugin, current]),
			[
				["polls", { kind: "free", on: true, from: "default" }],
				["ports", { kind: "free", on: false, from: "default" }],
				["ssh", { kind: "locked", on: false, by: { kind: "file", origin: PI_JSON } }],
			],
		);
	});

	it("a plugin of a required root loads required, whatever pi.json says; a refused row gets no choice", async () => {
		const rows = [
			row("chrome", "pi.chrome", { rootRequired: true }),
			row("broken", "acme.broken", { refused: true }),
		];
		const file = { off: new Map([[ids.plugin("pi.chrome"), PI_JSON]]), on: new Map() };
		const choices = await new SelectionHook(judging(rows), { ...NO_INPUTS, file }).select(FOUND, context);
		assert.deepEqual(choices, new Map([["chrome", { kind: "load", required: true }]]));
	});

	it("runs the steps' places in order: the sources' verdict, then the required set, then the switches", async () => {
		const order: string[] = [];
		const hook = new SelectionHook(judging([row("polls", "acme.polls")]), NO_INPUTS, {
			sources: async (snapshot) => {
				order.push("sources");
				return snapshot;
			},
			required: async () => {
				order.push("required");
				return new Map([[ids.plugin("acme.polls"), { kind: "base" } as const]]);
			},
		});
		assert.deepEqual(await hook.select(FOUND, context), new Map([["polls", { kind: "load", required: true }]]));
		assert.deepEqual(order, ["sources", "required"]);
	});

	it("refuses a discovery that can't be judged: nothing for Chord to install", async () => {
		const failing = {
			judge: () => Promise.reject(new Error("p4: out of descriptors")),
		};
		await assert.rejects(
			new SelectionHook(failing, NO_INPUTS).select(FOUND, context),
			/p4: the plugins could not be read: p4: out of descriptors/,
		);
	});

	it("judges a discovery no hook chose for (the component's first, empty one) when it is asked", async () => {
		const empty: PluginsDiscovery = { ...FOUND, excluded: [], choices: undefined };
		const judged = await new SelectionHook(judging([]), NO_INPUTS).judge(empty, context);
		assert.deepEqual(judged.rows, []);
	});
});

describe("which plugins load on p4's server", () => {
	it("a plugin off by its manifest's default is listed off and never loaded; one on loads", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		await plugin(server.userRoot, "acme-on", "acme.on", "on");
		await plugin(server.userRoot, "acme-off", "acme.off", "off");
		await server.apply(context);
		const commands = (await server.host.registry(ServerCommands, context)).value;
		assert.deepEqual(
			[commands.has("acme.on-ping"), commands.has("acme.off-ping")],
			[true, false],
			"only acme.on runs",
		);
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const rows = (await runtime.plugins.discovery(recording(), context))?.value.plugins ?? [];
		assert.deepEqual(
			rows
				.filter(({ plugin }) => plugin.startsWith("acme-"))
				.map(({ plugin, switch: current }) => [plugin, current]),
			[
				["acme-off", { kind: "free", on: false, from: "default" }],
				["acme-on", { kind: "free", on: true, from: "default" }],
			],
		);
	});
});

/** A stand-in selection judging every discovery as `rows`. */
function judging(rows: readonly PluginRow[]) {
	return {
		judge: async (discovery: Discovery): Promise<SelectionSnapshot> => ({
			discovery,
			verdicts: [],
			rows,
			locations: new Map(),
		}),
	};
}

/** A judged row of the plugin at `path` named `name`: chosen (else refused), on by default (else off). */
function row(
	path: string,
	name: string,
	options: { readonly off?: boolean; readonly rootRequired?: boolean; readonly refused?: boolean } = {},
): PluginRow {
	const manifest: PluginManifest = {
		name: ids.plugin(name),
		version: "1.0.0",
		title: name,
		description: "",
		icon: null,
		requires: [],
		default: options.off === true ? "off" : "on",
	};
	return {
		plugin: ids.pluginPath(path),
		root: "/plugins",
		rootRequired: options.rootRequired === true,
		dir: `/plugins/${path}`,
		facets: ["server"],
		origin: "yours",
		manifest,
		warnings: [],
		docs: { readme: false, changelog: false },
		verdict: options.refused === true ? { kind: "refused", reason: "plugin.json: refused" } : { kind: "chosen" },
		// As the selection's rows come: the switch the hook replaces.
		switch: options.refused === true ? null : { kind: "free", on: true, from: "default" },
	};
}

/** Writes the plugin `name` in `root`'s folder `folder`, on or off by default, its server facet a command `<name>-ping`. */
async function plugin(root: string, folder: string, name: string, on: "on" | "off"): Promise<void> {
	const dir = join(root, folder);
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({ name, version: "1.0.0", title: name, description: `The plugin ${name}.`, default: on }),
	);
	await writeFile(
		join(dir, "server.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("${name}").id("ping"), (self) => {
		self.contribute(ServerCommands, { name: "${name}-ping", run: async () => "pong" });
	});
});
`,
	);
}
