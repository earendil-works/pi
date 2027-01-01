// The selection rule (`src/plugin-switches.ts`): each source decides over the ones below it (required, the device
// policy's deny, the base's always-on, the Pi's pi.json, the app's switch, the manifest's default); a required plugin
// in the file's `off` stays on, a denied one in `on` stays off, a name in both of the file's lists is in neither. A
// switch's check: names no plugin has, a named plugin required or locked the other way, and what it needs switched
// with it, walked through `requires` (cycles, self-edges), proposed once or blocked with the chain and why;
// `others: "leave"` switches the named plugins alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PluginManifestV2 } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ConfigSource } from "../src/api/v1/shared/config-layer.ts";
import type { SwitchRequest } from "../src/api/v1/shared/plugin-state.ts";
import type { ConfigState, LayerRead } from "../src/config/config-file.ts";
import type { PiConfig } from "../src/config/pi-config.ts";
import { pluginStateReport } from "../src/plugin-state-report.ts";
import {
	ALWAYS_ON,
	fileSwitchesOf,
	type ListedPlugin,
	proposalFor,
	type SwitchInputs,
	selected,
	selectionOf,
} from "../src/plugin-switches.ts";

/** The Pi's file. */
const PI_JSON: ConfigSource = { kind: "file", path: "/home/ana/.config/pi/server/default/pi.json" };

/** The device policy's file. */
const POLICY: ConfigSource = { kind: "file", path: "/etc/pi/pi.json" };

/** No input but the manifests. */
const NOTHING: SwitchInputs = {
	required: new Map(),
	denied: new Map(),
	file: { off: new Map(), on: new Map() },
	switches: new Map(),
};

describe("which source decides", () => {
	const x = ids.plugin("acme.x");
	const plugins = [plugin("acme.x")];
	const switchOf = (inputs: Partial<SwitchInputs>) => selectionOf(plugins, { ...NOTHING, ...inputs }).get(x);

	it("the manifest's default, then the app's switch over it", () => {
		assert.deepEqual(switchOf({}), { kind: "free", on: true, from: "default" });
		assert.deepEqual(selectionOf([plugin("acme.x", [], "off")], NOTHING).get(x), {
			kind: "free",
			on: false,
			from: "default",
		});
		assert.deepEqual(switchOf({ switches: new Map([[x, false]]) }), { kind: "free", on: false, from: "app" });
	});

	it("the Pi's file over the app's switch; a name in both of its lists in neither", () => {
		const file = { off: new Map([[x, PI_JSON]]), on: new Map() };
		assert.deepEqual(switchOf({ file, switches: new Map([[x, true]]) }), {
			kind: "locked",
			on: false,
			by: { kind: "file", origin: PI_JSON },
		});
		const both = { off: new Map([[x, PI_JSON]]), on: new Map([[x, PI_JSON]]) };
		assert.deepEqual(switchOf({ file: both, switches: new Map([[x, false]]) }), {
			kind: "free",
			on: false,
			from: "app",
		});
	});

	it("the device policy's deny over the file: a denied plugin in the file's on stays off", () => {
		assert.deepEqual(
			switchOf({ denied: new Map([[x, POLICY]]), file: { off: new Map(), on: new Map([[x, PI_JSON]]) } }),
			{ kind: "locked", on: false, by: { kind: "denied", origin: POLICY } },
			"deny wins over the file",
		);
	});

	it("required over everything: a required plugin in the file's off stays on", () => {
		const why = { kind: "admin", origin: POLICY } as const;
		assert.deepEqual(
			switchOf({
				required: new Map([[x, why]]),
				denied: new Map([[x, POLICY]]),
				file: { off: new Map([[x, PI_JSON]]), on: new Map() },
			}),
			{ kind: "required", why },
			"required wins",
		);
	});

	it("the base's always-on over the file and the app: pi.backup has no switch", () => {
		const backup = ids.plugin("pi.backup");
		assert.deepEqual(
			selectionOf([plugin("pi.backup")], {
				...NOTHING,
				file: { off: new Map([[backup, PI_JSON]]), on: new Map() },
				switches: new Map([[backup, false]]),
			}).get(backup),
			{ kind: "locked", on: true, by: { kind: "base", reason: ALWAYS_ON.get(backup)! } },
		);
	});

	it("selects what is required or on, never a row with nothing to switch", () => {
		assert.equal(selected({ kind: "required", why: { kind: "base" } }), true);
		assert.equal(selected({ kind: "free", on: false, from: "app" }), false);
		assert.equal(selected({ kind: "locked", on: true, by: { kind: "base", reason: "r" } }), true);
		assert.equal(selected(null), false);
	});
});

describe("a switch's check", () => {
	// Notes and Coding require Files; Files requires Folders.
	const plugins = [
		plugin("pi.folders"),
		plugin("pi.files", ["pi.folders"]),
		plugin("pi.notes", ["pi.files"]),
		plugin("pi.coding", ["pi.files"]),
		plugin("pi.ssh"),
	];
	const check = (request: SwitchRequest, inputs: Partial<SwitchInputs> = {}) =>
		proposalFor(request, plugins, { ...NOTHING, ...inputs });

	it("names no plugin has, or that are no plugin names, are refused", () => {
		assert.deepEqual(check({ plugins: ["pi.gone", "Not A Name"], on: false }), [
			{ kind: "unknown", name: "pi.gone", why: "no plugin has it" },
			{
				kind: "unknown",
				name: "Not A Name",
				why: "expected dot-separated kebab-case names starting with a letter (acme.polls, my-app)",
			},
		]);
	});

	it("turning off a plugin others need proposes them once; asking again with them passes", () => {
		assert.deepEqual(
			check({ plugins: ["pi.files"], on: false }),
			[{ kind: "also", off: ["pi.coding", "pi.notes"], on: [] }],
			"its dependents proposed",
		);
		assert.deepEqual(check({ plugins: ["pi.files", "pi.coding", "pi.notes", "pi.files"], on: false }), []);
	});

	it("others: leave switches the named plugin alone", () => {
		assert.deepEqual(check({ plugins: ["pi.files"], on: false, others: "leave" }), []);
	});

	it("turning off proposes what runs needing it, also through a plugin that is off", () => {
		// A (on) requires B (off), B requires C.
		const chain = [plugin("acme.a", ["acme.b"]), plugin("acme.b", ["acme.c"], "off"), plugin("acme.c")];
		assert.deepEqual(
			proposalFor({ plugins: ["acme.c"], on: false }, chain, NOTHING),
			[{ kind: "also", off: ["acme.a"], on: [] }],
			"A proposed through B",
		);
	});

	it("turning off proposes only what is on: an off dependent needs nothing more", () => {
		const switches = new Map([[ids.plugin("pi.notes"), false]]);
		assert.deepEqual(check({ plugins: ["pi.folders"], on: false }, { switches }), [
			{ kind: "also", off: ["pi.coding", "pi.files"], on: [] },
		]);
	});

	it("a required or locked-on dependent blocks, with the chain to it", () => {
		const required = new Map([[ids.plugin("pi.coding"), { kind: "base" } as const]]);
		assert.deepEqual(check({ plugins: ["pi.folders"], on: false }, { required }), [
			{
				kind: "blocked",
				plugin: ids.plugin("pi.folders"),
				through: [ids.plugin("pi.files"), ids.plugin("pi.coding")],
				reason: { kind: "required", why: { kind: "base" } },
			},
		]);
		const file = { off: new Map(), on: new Map([[ids.plugin("pi.notes"), PI_JSON]]) };
		assert.deepEqual(check({ plugins: ["pi.files"], on: false }, { file }), [
			{
				kind: "blocked",
				plugin: ids.plugin("pi.files"),
				through: [ids.plugin("pi.notes")],
				reason: { kind: "locked", by: { kind: "file", origin: PI_JSON } },
			},
		]);
	});

	it("a named plugin required, or locked the other way, is refused", () => {
		const why = { kind: "admin", origin: POLICY } as const;
		assert.deepEqual(
			check({ plugins: ["pi.ssh"], on: false }, { required: new Map([[ids.plugin("pi.ssh"), why]]) }),
			[{ kind: "required", plugin: ids.plugin("pi.ssh"), why }],
		);
		const denied = new Map([[ids.plugin("pi.ssh"), POLICY]]);
		assert.deepEqual(check({ plugins: ["pi.ssh"], on: true }, { denied }), [
			{ kind: "locked", plugin: ids.plugin("pi.ssh"), by: { kind: "denied", origin: POLICY } },
		]);
		assert.deepEqual(check({ plugins: ["pi.ssh"], on: false }, { denied }), [], "already off as the lock says");
	});

	it("turning on proposes every requirement that is off, also through one that is on", () => {
		// A requires B (locked on), B requires C (off).
		const chain = [plugin("acme.a", ["acme.b"], "off"), plugin("acme.b", ["acme.c"]), plugin("acme.c", [], "off")];
		const file = { off: new Map(), on: new Map([[ids.plugin("acme.b"), PI_JSON]]) };
		assert.deepEqual(proposalFor({ plugins: ["acme.a"], on: true }, chain, { ...NOTHING, file }), [
			{ kind: "also", off: [], on: ["acme.c"] },
		]);
	});

	it("turning on a plugin whose requirement is missing or denied blocks, with why", () => {
		const leaves = [plugin("acme.a", ["acme.gone", "acme.denied"], "off"), plugin("acme.denied")];
		const denied = new Map([[ids.plugin("acme.denied"), POLICY]]);
		assert.deepEqual(proposalFor({ plugins: ["acme.a"], on: true }, leaves, { ...NOTHING, denied }), [
			{
				kind: "blocked",
				plugin: ids.plugin("acme.a"),
				through: [ids.plugin("acme.gone")],
				reason: { kind: "missing" },
			},
			{
				kind: "blocked",
				plugin: ids.plugin("acme.a"),
				through: [ids.plugin("acme.denied")],
				reason: { kind: "denied", origin: POLICY },
			},
		]);
	});

	it("walks a cycle and a self-edge once", () => {
		// A and B require each other, partly off; C requires itself.
		const cycle = [
			plugin("acme.a", ["acme.b"]),
			plugin("acme.b", ["acme.a", "acme.b"], "off"),
			plugin("acme.c", ["acme.c"]),
		];
		assert.deepEqual(proposalFor({ plugins: ["acme.a"], on: true }, cycle, NOTHING), [
			{ kind: "also", off: [], on: ["acme.b"] },
		]);
		assert.deepEqual(proposalFor({ plugins: ["acme.c"], on: false }, cycle, NOTHING), []);
		assert.deepEqual(
			proposalFor({ plugins: ["acme.b"], on: false }, cycle, {
				...NOTHING,
				switches: new Map([[ids.plugin("acme.b"), true]]),
			}),
			[{ kind: "also", off: ["acme.a"], on: [] }],
		);
	});
});

describe("the Pi's pi.json's switches", () => {
	/** A state of the Pi's pi.json whose layer is `pi`. */
	const stateOf = (pi: LayerRead<PiConfig>): ConfigState<PiConfig, unknown> => ({
		name: "pi.json",
		generation: 1,
		layers: { admin: { kind: "absent" }, pi },
		problems: [],
	});
	const value: PiConfig = { plugins: { off: ["pi.ssh", "Not A Name"], on: ["acme.x"] } };

	it("takes each listed plugin name with the source that set it, and leaves out what is no plugin name", () => {
		const switches = fileSwitchesOf(
			stateOf({ kind: "read", value, sources: [{ source: PI_JSON, value, kept: false }] }),
		);
		assert.deepEqual(switches, {
			off: new Map([[ids.plugin("pi.ssh"), PI_JSON]]),
			on: new Map([[ids.plugin("acme.x"), PI_JSON]]),
		});
	});

	it("an unreadable file's held value still applies; an absent file sets nothing", () => {
		const held = stateOf({
			kind: "unreadable",
			problems: [],
			held: { value, sources: [{ source: PI_JSON, value, kept: false }] },
		});
		assert.deepEqual(fileSwitchesOf(held).off, new Map([[ids.plugin("pi.ssh"), PI_JSON]]));
		assert.deepEqual(fileSwitchesOf(stateOf({ kind: "absent" })), { off: new Map(), on: new Map() });
	});
});

describe("what the Pi's pi.json on and off entries did", () => {
	const entries = (state: ConfigState<PiConfig, unknown>, inputs: Partial<SwitchInputs>) =>
		pluginStateReport(
			state,
			selectionOf([plugin("acme.x"), plugin("acme.core"), plugin("acme.ports"), plugin("pi.backup")], {
				...NOTHING,
				...inputs,
			}),
		).entries.map(({ at, status, effective, text }) => [at, status, effective, text]);
	const file = (value: PiConfig): ConfigState<PiConfig, unknown> => ({
		name: "pi.json",
		generation: 3,
		layers: {
			admin: { kind: "absent" },
			pi: { kind: "read", value, sources: [{ source: PI_JSON, value, kept: false }] },
		},
		problems: [],
	});

	it("loses to what is stronger when it asks the other way, saying so with the position in force", () => {
		const value: PiConfig = { plugins: { off: ["acme.core", "pi.backup", "acme.x"], on: ["acme.ports"] } };
		assert.deepEqual(
			entries(file(value), {
				required: new Map([[ids.plugin("acme.core"), { kind: "base" }]]),
				denied: new Map([[ids.plugin("acme.ports"), POLICY]]),
			}),
			[
				["/plugins/off/0", "not-applied", true, "acme.core stays on: acme.core is required"],
				["/plugins/off/1", "not-applied", true, "pi.backup stays on: pi.backup is always on (backups need it)"],
				["/plugins/off/2", "applied", undefined, "acme.x off: set in pi.json"],
				["/plugins/on/0", "not-applied", false, "acme.ports stays off: acme.ports is denied by the device policy"],
			],
		);
	});

	it("applies an entry asking what a stronger source holds anyway", () => {
		const value: PiConfig = { plugins: { off: ["acme.ports"], on: ["acme.core", "pi.backup"] } };
		assert.deepEqual(
			entries(file(value), {
				required: new Map([[ids.plugin("acme.core"), { kind: "base" }]]),
				denied: new Map([[ids.plugin("acme.ports"), POLICY]]),
			}),
			[
				["/plugins/off/0", "applied", undefined, "acme.ports off: acme.ports is denied by the device policy"],
				["/plugins/on/0", "applied", undefined, "acme.core on: acme.core is required"],
				["/plugins/on/1", "applied", undefined, "pi.backup on: pi.backup is always on (backups need it)"],
			],
		);
	});

	it("reports a generation with no plugins section too, empty, bound to its generation", () => {
		const report = pluginStateReport(file({}), selectionOf([plugin("acme.x")], NOTHING));
		assert.deepEqual([report.generation, report.reporter, report.entries], [3, "pi.plugin-state", []]);
	});
});

/** A plugin of `name` requiring `requires`, on or off by default. */
function plugin(name: string, requires: readonly string[] = [], on: "on" | "off" = "on"): ListedPlugin {
	const manifest: PluginManifestV2 = {
		name: ids.plugin(name),
		version: "1.0.0",
		title: name,
		description: "",
		icon: null,
		requires: requires.map(ids.plugin),
		default: on,
	};
	return { name: ids.plugin(name), manifest };
}
