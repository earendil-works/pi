// Discovery's choice of which plugins load (`src/selection-hook.ts`): each chosen row's switch from the rule and its
// choice for Chord (a selected plugin loads, required when its switch is; any other is excluded with why); a refused
// row is excluded with its refusal, a copy the Pi's own shadows with what shadows it, and a copy Chord shadowed gets
// no choice; a refused folder of a root required as a whole refuses the discovery, but for Pi's own plugins, whose
// refused folder the required set judges; the required set, while no step gives one, is a required root's chosen
// plugins; the steps' places run in order; the judgement is found again by the choices Chord installed; a discovery that can't be judged
// is refused before Chord installs it. Then on Pi Roam's real server: a plugin off by its manifest's default is listed
// off and never loaded, and one on loads; a shared copy of a folder the Pi's own root has too is listed shadowed by it.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Discovery } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT as context, type PluginManifestV2, type PluginRowV2 } from "@earendil-works/pi-roam/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, testServer } from "@earendil-works/pi-roam/v1/testing";
import type { ConfigSource } from "../src/api/v1/shared/config-layer.ts";
import { CaptureMoved, withCaptured } from "../src/captured-identity.ts";
import type { SelectionSnapshot } from "../src/plugin-selection.ts";
import { SelectionHook, type SelectionInputs } from "../src/selection-hook.ts";
import { PluginStateStore } from "../src/selection-store.ts";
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
		const judged = hook.of(choices);
		assert.ok(judged !== undefined, "the judgement found by its choices");
		assert.deepEqual(
			judged.rows.map(({ plugin, switch: current }) => [plugin, current]),
			[
				["polls", { kind: "free", on: true, from: "default" }],
				["ports", { kind: "free", on: false, from: "default" }],
				["ssh", { kind: "locked", on: false, by: { kind: "file", origin: PI_JSON } }],
			],
		);
	});

	it("a plugin of a required root loads required, whatever pi.json says; a refused row is excluded with why", async () => {
		const rows = [
			row("chrome", "pi.chrome", { rootRequired: true }),
			row("broken", "acme.broken", { refused: true }),
		];
		const file = { off: new Map([[ids.plugin("pi.chrome"), PI_JSON]]), on: new Map() };
		const choices = await new SelectionHook(judging(rows), { ...NO_INPUTS, file }).select(FOUND, context);
		assert.deepEqual(
			choices,
			new Map([
				["chrome", { kind: "load", required: true }],
				["broken", { kind: "exclude", reason: "plugin.json: refused" }],
			]),
		);
	});

	it("refuses a discovery with a refused folder of a root required as a whole but Pi's own: it runs every folder or none", async () => {
		const rows = [
			row("chrome", "pi.chrome", { rootRequired: true }),
			row("copy", "acme.copy", { rootRequired: true, refused: true }),
		];
		await assert.rejects(
			new SelectionHook(judging(rows), NO_INPUTS).select(FOUND, context),
			/acme\.copy in the required plugins folder \/plugins is refused: plugin\.json: refused/,
		);
	});

	it("leaves a refused folder of Pi's own plugins to the required set: excluded with why, the discovery kept", async () => {
		const shipped: PluginRowV2 = {
			...row("copy", "pi.copy", { rootRequired: true, refused: true }),
			origin: "earendil",
		};
		const choices = await new SelectionHook(
			judging([row("chrome", "pi.chrome", { rootRequired: true }), shipped]),
			NO_INPUTS,
		).select(FOUND, context);
		assert.deepEqual(choices.get("copy"), { kind: "exclude", reason: "plugin.json: refused" });
	});

	it("excludes a folder shadowed by the Pi's own copy of its name, saying by which", async () => {
		const shared: PluginRowV2 = {
			...row("polls-shared", "acme.polls"),
			verdict: { kind: "shadowed", by: { kind: "row", plugin: ids.pluginPath("polls"), root: "/own" } },
			switch: null,
		};
		const choices = await new SelectionHook(judging([row("polls", "acme.polls"), shared]), NO_INPUTS).select(
			FOUND,
			context,
		);
		assert.deepEqual(choices.get("polls-shared"), { kind: "exclude", reason: "shadowed by /own/polls" });
	});

	it("names no copy Chord shadowed, even with its name off: it was never handed to the hook", async () => {
		const copy: PluginRowV2 = {
			...row("polls", "acme.votes"),
			root: "/shared",
			verdict: { kind: "shadowed", by: { kind: "row", plugin: ids.pluginPath("polls"), root: "/plugins" } },
			switch: null,
		};
		const file = { off: new Map([[ids.plugin("acme.votes"), PI_JSON]]), on: new Map() };
		const choices = await new SelectionHook(judging([copy, row("ports", "acme.ports")]), {
			...NO_INPUTS,
			file,
		}).select(FOUND, context);
		assert.deepEqual(choices, new Map([["ports", { kind: "load", required: false }]]));
	});

	it("refuses a discovery where a targeted apply's capture moved, and answers one where it stands", async () => {
		// A discovery with no folder: a captured name no folder claims any more has moved.
		const hook = new SelectionHook(judging([]), NO_INPUTS);
		const winner = {
			plugin: ids.pluginPath("gone"),
			root: "/plugins",
			dir: "/plugins/gone",
			name: ids.plugin("acme.gone"),
		};
		const moved = withCaptured(
			{
				applied: { kinds: {} },
				targets: [{ target: { kind: "name", name: ids.plugin("acme.gone") }, winner, claimants: [] }],
			},
			context,
		);
		await assert.rejects(hook.select(FOUND, moved), (error) => error instanceof CaptureMoved);
		assert.deepEqual(
			await hook.select(FOUND, withCaptured({ applied: { kinds: {} }, targets: [] }, context)),
			new Map(),
			"nothing captured: it stands",
		);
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
			judge: () => Promise.reject(new Error("pi-roam: out of descriptors")),
			adopt: () => {},
		};
		await assert.rejects(
			new SelectionHook(failing, NO_INPUTS).select(FOUND, context),
			/pi-roam: the plugins could not be read: pi-roam: out of descriptors/,
		);
	});
});

describe("which plugins load on Pi Roam's server", () => {
	it("a plugin off by its manifest's default is listed off and never loaded; one on loads", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		await plugin(server.userRoot, "acme-on", "acme.on", "on");
		await plugin(server.userRoot, "acme-off", "acme.off", "off");
		await server.apply(context);
		const commands = (await server.host.registry(ServerCommands, context)).value;
		assert.deepEqual(
			[commands.has("acme-on-ping"), commands.has("acme-off-ping")],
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

	it("a folder inside a plugin that is off is still refused as a source: the off plugin owns its path", async (t) => {
		const server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
		const outer = join(server.home, "outer");
		await plugin(server.home, "outer", "acme.outer", "off");
		await plugin(outer, "inner", "acme.inner");
		const first = await view.sources.stage(`dir:${outer}`, undefined, context);
		assert.equal(first.kind, "staged");
		if (first.kind !== "staged") return;
		const added = await view.sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		assert.equal(added.changes[0]?.outcome.kind, "installed");
		assert.deepEqual(view.rows().byName(ids.plugin("acme.outer"))?.switch, {
			kind: "free",
			on: false,
			from: "default",
		});
		const nested = await view.sources.stage(`dir:${join(outer, "inner")}`, undefined, context);
		assert.equal(nested.kind, "refused", "a folder inside an off plugin is refused");
	});

	it("a plugin the selection store holds off is off at the next start", async (t) => {
		let server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		await plugin(server.userRoot, "polls", "acme.polls");
		await server.apply(context);
		const store = await server.host.get(PluginStateStore, {}, context);
		await store.switch({ switches: [{ plugin: ids.plugin("acme.polls"), on: false }] }, context);
		server = await server.restart(context);
		const commands = (await server.host.registry(ServerCommands, context)).value;
		assert.equal(commands.has("polls-ping"), false, "off by the stored switch");
		const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
		assert.deepEqual(view.rows().byName(ids.plugin("acme.polls"))?.switch, { kind: "free", on: false, from: "app" });
	});

	it("a plugin turned off never runs through a shadowed copy of its name", async (t) => {
		const sharedRoot = await mkdtemp(join(tmpdir(), "pi-roam-shared-"));
		t.after(() => rm(sharedRoot, { recursive: true, force: true }));
		const server = await testServer(
			{ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed", sharedRoot },
			context,
		);
		t.after(() => server.close(context));
		await plugin(sharedRoot, "polls", "acme.polls", "on");
		await plugin(server.userRoot, "polls-mine", "acme.polls", "off");
		await server.apply(context);
		const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
		assert.equal(view.rows().byPath(ids.pluginPath("polls"))?.verdict.kind, "shadowed");
		const commands = (await server.host.registry(ServerCommands, context)).value;
		assert.deepEqual(
			[commands.has("polls-ping"), commands.has("polls-mine-ping")],
			[false, false],
			"no copy of an off name runs",
		);
	});

	it("lists the shared copy of a folder the Pi's own root has too, shadowed by the Pi's own row", async (t) => {
		const sharedRoot = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-shared-")));
		t.after(() => rm(sharedRoot, { recursive: true, force: true }));
		const server = await testServer(
			{ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed", sharedRoot },
			context,
		);
		t.after(() => server.close(context));
		await plugin(sharedRoot, "polls", "acme.polls");
		await plugin(server.userRoot, "polls", "acme.votes");
		await server.apply(context);
		const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
		const own = await realpath(server.userRoot);
		const polls = view.rows().all.filter(({ plugin }) => plugin === "polls");
		assert.deepEqual(
			polls.map(({ root, verdict, manifest }) => [root, verdict, manifest?.name]),
			[
				[own, { kind: "chosen" }, "acme.votes"],
				[sharedRoot, { kind: "shadowed", by: { kind: "row", plugin: "polls", root: own } }, "acme.polls"],
			],
		);
		assert.equal(view.rows().byPath(ids.pluginPath("polls"))?.root, own, "the Chord name's row is the Pi's own");
		assert.equal(view.rows().byName(ids.plugin("acme.polls")), undefined, "a shadowed copy holds no name");
	});

	it("a name off in pi.json never runs through a shared copy, nor a duplicate added later", async (t) => {
		const sharedRoot = await mkdtemp(join(tmpdir(), "pi-roam-shared-"));
		t.after(() => rm(sharedRoot, { recursive: true, force: true }));
		let server = await testServer({ plugins: [], leaveOut: onlyBuiltIns(), bases: "installed", sharedRoot }, context);
		t.after(() => server.close(context));
		await plugin(server.userRoot, "local", "acme.tools");
		await plugin(sharedRoot, "family", "acme.tools");
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { off: ["acme.tools"] } }));
		server = await server.restart(context);
		const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
		const commands = await server.host.registry(ServerCommands, context);
		const locked = view.rows().byName(ids.plugin("acme.tools"))?.switch;
		assert.ok(locked?.kind === "locked" && !locked.on && locked.by.kind === "file", "locked off by pi.json");
		assert.deepEqual([commands.value.has("local-ping"), commands.value.has("family-ping")], [false, false]);
		await plugin(server.userRoot, "local-two", "acme.tools");
		await server.apply(context);
		assert.equal(view.rows().byPath(ids.pluginPath("local-two"))?.verdict.kind, "refused");
		assert.deepEqual(
			[commands.value.has("local-ping"), commands.value.has("local-two-ping"), commands.value.has("family-ping")],
			[false, false, false],
			"no duplicate of an off name runs",
		);
	});
});

/** A stand-in selection judging every discovery as `rows`. */
function judging(rows: readonly PluginRowV2[]) {
	return {
		judge: async (discovery: Discovery): Promise<SelectionSnapshot> => ({
			discovery,
			verdicts: [],
			rows,
			locations: new Map(),
		}),
		// The stand-in keeps no claims.
		adopt: () => {},
	};
}

/** A judged row of the plugin at `path` named `name`: chosen (else refused), on by default (else off). */
function row(
	path: string,
	name: string,
	options: { readonly off?: boolean; readonly rootRequired?: boolean; readonly refused?: boolean } = {},
): PluginRowV2 {
	const manifest: PluginManifestV2 = {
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
		// As the selection's rows come (`rowOf`): the switch the hook replaces.
		switch:
			options.refused === true
				? null
				: options.rootRequired === true
					? { kind: "required", why: { kind: "base" } }
					: { kind: "free", on: true, from: "default" },
	};
}

/**
 * Writes the plugin `name` in `root`'s folder `folder`, on or off by default, its server facet a command
 * `<folder>-ping` (two copies of one name tell apart).
 */
async function plugin(root: string, folder: string, name: string, on: "on" | "off" = "on"): Promise<void> {
	const dir = join(root, folder);
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({ name, version: "1.0.0", title: name, description: `The plugin ${name}.`, default: on }),
	);
	await writeFile(
		join(dir, "server.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("${name}").id("${folder}-ping"), (self) => {
		self.contribute(ServerCommands, { name: "${folder}-ping", run: async () => "pong" });
	});
});
`,
	);
}
