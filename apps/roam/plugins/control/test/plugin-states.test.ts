// The one rule of how plugins stand (`plugin-states.ts`, target §21): failing now is a running host's current failure
// (the last apply's record is history, never read); a plugin's state, the first that applies: needs install, failed
// (changed since when also dirty), changed, loaded; a folder's row: refused, or refused but still running while some
// kind runs its folder, shadowed (never its winner's marks or failures), off, off or on while owed, else the plugin's
// state, with how many of its requirements are off; the chip's status,
// the first that applies: plugins failing now (how many), the device policy's file with a problem, base files or the
// device policy over plugins changed, plugins changed or needing install (each once), else none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
	HostFailures,
	PluginMarks,
	PluginName,
	PluginRow,
	PluginSourceKey,
	PluginsPolicy,
	PluginVerdict,
} from "@earendil-works/pi-roam/v1";
import type { OwedState } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { needText } from "../plugin-list.ts";
import {
	applyChangesOf,
	entryRows,
	entryState,
	failingPlugins,
	judgedRows,
	pluginsStatus,
	toApplyOf,
} from "../plugin-states.ts";

/** Nothing owed. */
const NO_DEBT: OwedState = { plugins: {}, repositories: [] };

/** One failure of `plugin`. */
const failed = (name: string) => ({ plugin: ids.pluginPath(name), lines: [`${name}: broken`] });

/** The running hosts: the server (`d` failing), the page (`c`), worker `s1` (`a` and `d`), worker `s2` (none). */
const RUNNING: HostFailures[] = [
	{ host: { kind: "server" }, failed: [failed("d")] },
	{ host: { kind: "web" }, failed: [failed("c")] },
	{ host: { kind: "session", session: ids.session("s1") }, failed: [failed("a"), failed("d")] },
	{ host: { kind: "session", session: ids.session("s2") }, failed: [] },
];

/** Marks with `fields` over none. */
const marks = (fields: Partial<PluginMarks>): PluginMarks => ({
	dirty: [],
	install: [],
	restart: [],
	set: false,
	base: [],
	...fields,
});

describe("which plugins fail now", () => {
	it("are every running host's current failures, each plugin once", () => {
		assert.deepEqual([...failingPlugins(RUNNING)].sort(), ["a", "c", "d"]);
	});

	it("are none while every running host reports none", () => {
		assert.deepEqual([...failingPlugins([{ host: { kind: "server" }, failed: [] }])], []);
	});
});

describe("a plugin's state", () => {
	/** Chosen folder `plugin`'s state with `given` marks and `a` failing on the server. */
	const stateOf = (plugin: string, given: PluginMarks) =>
		entryState(folder(plugin, "/own", { kind: "chosen" }), {
			marks: given,
			failures: [{ host: { kind: "server" }, failed: [failed("a")] }],
			applied: { kinds: {} },
			owed: NO_DEBT,
			projection: [],
		});

	it("needs install first, also when it fails and is dirty", () => {
		const both = marks({ install: [ids.pluginPath("a")], dirty: [ids.pluginPath("a")] });
		assert.deepEqual(stateOf("a", both), { kind: "needs_install", next: "apply" });
	});

	it("needs install by a restart when its install is one only a restart loads", () => {
		const restart = marks({ install: [ids.pluginPath("a")], restart: [ids.pluginPath("a")] });
		assert.deepEqual(stateOf("a", restart), { kind: "needs_install", next: "restart" });
	});

	it("is failed, changed since when it is also dirty (a failed build Chord keeps dirty)", () => {
		assert.deepEqual(stateOf("a", marks({ dirty: [ids.pluginPath("a")] })), { kind: "failed", changedSince: true });
		assert.deepEqual(stateOf("a", marks({})), { kind: "failed", changedSince: false });
	});

	it("is changed when dirty and not failing, else loaded", () => {
		assert.deepEqual(stateOf("b", marks({ dirty: [ids.pluginPath("b")] })), { kind: "changed" });
		assert.deepEqual(stateOf("b", marks({ dirty: [ids.pluginPath("a")] })), { kind: "loaded" });
	});
});

const MARKS: PluginMarks = { dirty: [], install: [], restart: [], set: false, base: [] };

const CLEAN: readonly HostFailures[] = [
	{ host: { kind: "server" }, failed: [] },
	{ host: { kind: "web" }, failed: [] },
];

const FAILING: readonly HostFailures[] = [
	{ host: { kind: "server" }, failed: [] },
	{
		host: { kind: "web" },
		failed: [{ plugin: ids.pluginPath("coding"), lines: ['plugin "coding": its web facet failed to build:'] }],
	},
];

/** No device policy over plugins: the owner's roots load, nothing waits for a restart. */
const POLICY: PluginsPolicy = { ownFolder: { on: true, origin: null }, change: { kind: "same" } };

/** The device policy's file changed what a restart would load. */
const POLICY_CHANGED: PluginsPolicy = {
	...POLICY,
	change: { kind: "changed", fields: ["deny"], origins: ["/etc/pi/pi.json"] },
};

/** The device policy's file has a problem the next start would refuse. */
const POLICY_INVALID: PluginsPolicy = {
	...POLICY,
	change: { kind: "invalid", problems: ["/etc/pi/pi.json /plugins/deny/0: pi.ssh is both required and denied"] },
};

describe("the chip's status", () => {
	/** The status over `marks` (also what an Apply would take, no debt owed), `failures`, `policy` and `updates`. */
	const status = (marks: PluginMarks, failures: readonly HostFailures[], policy: PluginsPolicy, updates: number) =>
		pluginsStatus(failures, marks, policy, toApplyOf([], marks, NO_DEBT), updates);

	it("is none when nothing changed, failed or needs a restart", () => {
		assert.deepEqual(status(MARKS, CLEAN, POLICY, 0), { kind: "none" });
	});

	it("counts changed plugins and those needing install, each once", () => {
		assert.deepEqual(
			status(
				{
					...MARKS,
					dirty: [ids.pluginPath("a"), ids.pluginPath("b")],
					install: [ids.pluginPath("b"), ids.pluginPath("c")],
				},
				CLEAN,
				POLICY,
				0,
			),
			{
				kind: "changed",
				count: 3,
			},
		);
	});

	it("says a restart is needed over changed plugins", () => {
		assert.deepEqual(status({ ...MARKS, dirty: [ids.pluginPath("a")], base: ["src/server.ts"] }, CLEAN, POLICY, 0), {
			kind: "restart",
		});
	});

	it("says a restart is needed for an install only a restart loads, which an Apply doesn't count", () => {
		const restart = { ...MARKS, install: [ids.pluginPath("a"), ids.pluginPath("b")], restart: [ids.pluginPath("a")] };
		assert.deepEqual(status(restart, CLEAN, POLICY, 0), { kind: "restart" });
		assert.deepEqual(
			applyChangesOf([], restart, NO_DEBT).map((change) => (change.kind === "plugin" ? change.plugin : change.kind)),
			[ids.pluginPath("b")],
		);
	});

	it("says the apply failed while a running host has a failing plugin, over a restart needed and changes", () => {
		assert.deepEqual(
			status({ ...MARKS, dirty: [ids.pluginPath("coding")], base: ["src/server.ts"] }, FAILING, POLICY, 0),
			{
				kind: "failed",
				count: 1,
			},
			"the failure first",
		);
		assert.deepEqual(status(MARKS, RUNNING, POLICY, 0), { kind: "failed", count: 3 });
		assert.deepEqual(status({ ...MARKS, dirty: [ids.pluginPath("coding")] }, CLEAN, POLICY, 0), {
			kind: "changed",
			count: 1,
		});
	});

	it("counts plugin sources with an update last, after every other status", () => {
		assert.deepEqual(status(MARKS, CLEAN, POLICY, 2), { kind: "updates", count: 2 });
		assert.deepEqual(status({ ...MARKS, dirty: [ids.pluginPath("a")] }, CLEAN, POLICY, 2), {
			kind: "changed",
			count: 1,
		});
	});

	it("says a restart is needed when the device policy over plugins changed, over changed plugins", () => {
		assert.deepEqual(status({ ...MARKS, dirty: [ids.pluginPath("a")] }, CLEAN, POLICY_CHANGED, 0), {
			kind: "restart",
		});
	});

	it("says the device policy has a problem over a restart needed, below a failure", () => {
		const restart = { ...MARKS, base: ["src/server.ts"] };
		assert.deepEqual(status(restart, CLEAN, POLICY_INVALID, 0), { kind: "policy" });
		assert.deepEqual(status(restart, FAILING, POLICY_INVALID, 0), { kind: "failed", count: 1 });
	});

	it("counts what an Apply would take: each plugin owed by name (its row's, or its name with no row) and each owed repository's plugins (the repository itself with none)", () => {
		const owed: OwedState = {
			plugins: { "acme.a": "on", "acme.gone": "off" },
			repositories: [
				{ repository: "npm-polls", source: "npm:polls" as PluginSourceKey },
				{ repository: "npm-new", source: "npm:new" as PluginSourceKey },
			],
		};
		const rows = [
			folder("a", "/own", { kind: "chosen" }),
			folder("npm-polls/polls", "/links", { kind: "chosen" }),
			folder("npm-polls/votes", "/links", { kind: "chosen" }),
		];
		// a (owed by name, also dirty: once), npm-polls/polls and /votes, acme.gone, npm-new.
		assert.equal(toApplyOf(rows, { ...MARKS, dirty: [ids.pluginPath("a")] }, owed), 5);
	});

	it("lists what an Apply would take, each change once with every reason it has, the same changes it counts", () => {
		const owed: OwedState = {
			plugins: { "acme.a": "on", "acme.gone": "off" },
			repositories: [
				{ repository: "npm-polls", source: "npm:polls" as PluginSourceKey },
				{ repository: "npm-new", source: "npm:new" as PluginSourceKey },
			],
		};
		const rows = [folder("a", "/own", { kind: "chosen" }), folder("npm-polls/polls", "/links", { kind: "chosen" })];
		const marks = { ...MARKS, dirty: [ids.pluginPath("a"), ids.pluginPath("loose")], install: [ids.pluginPath("a")] };
		const changes = applyChangesOf(rows, marks, owed);
		assert.deepEqual(changes, [
			{ kind: "plugin", plugin: ids.pluginPath("a"), name: "acme.a", why: ["files", "install", "on"] },
			{ kind: "plugin", plugin: ids.pluginPath("loose"), name: null, why: ["files"] },
			{ kind: "named", name: "acme.gone", why: ["off"] },
			{ kind: "plugin", plugin: ids.pluginPath("npm-polls/polls"), name: "acme.npm-polls/polls", why: ["source"] },
			{ kind: "repository", repository: "npm-new", source: "npm:new" },
		]);
		assert.equal(toApplyOf(rows, marks, owed), changes.length);
	});
});

/** Folder `plugin` of root `root`, judged `verdict`, its manifest naming `acme.<plugin>` with `warnings`. */
function folder(plugin: string, root: string, verdict: PluginVerdict, warnings: string[] = []): PluginRow {
	return {
		plugin: ids.pluginPath(plugin),
		root,
		rootRequired: false,
		dir: `${root}/${plugin}`,
		facets: ["server"],
		origin: "yours",
		manifest: {
			name: `acme.${plugin}` as PluginName,
			version: "1.0.0",
			title: plugin,
			description: "x",
			icon: null,
			requires: [],
			default: "on",
		},
		warnings,
		docs: { readme: false, changelog: false },
		verdict,
		switch: verdict.kind === "chosen" ? { kind: "free", on: true, from: "default" } : null,
	};
}

describe("a folder's row", () => {
	const refused: PluginVerdict = { kind: "refused", reason: "plugin.json: version: missing" };
	const shadowed: PluginVerdict = { kind: "shadowed", by: { kind: "row", plugin: ids.pluginPath("a"), root: "/own" } };
	const inputs = {
		marks: marks({ dirty: [ids.pluginPath("a")] }),
		failures: [{ host: { kind: "server" as const }, failed: [failed("a")] }],
		applied: { kinds: { server: [{ plugin: ids.pluginPath("r"), root: "/own", dir: "/own/r", name: null }] } },
		owed: { plugins: {}, repositories: [] },
		projection: [],
	};

	it("is refused, or refused but still running while a kind runs its folder", () => {
		assert.deepEqual(entryState(folder("q", "/own", refused), inputs), {
			kind: "refused",
			reason: "plugin.json: version: missing",
		});
		assert.deepEqual(
			entryState(folder("r", "/own", refused), inputs),
			{ kind: "refused_running", reason: "plugin.json: version: missing" },
			"a kind still records the refused folder: refused_running",
		);
	});

	it("is shadowed, never borrowing the failures and marks of its winner of the same Chord name", () => {
		assert.deepEqual(
			entryState(folder("a", "/shared", shadowed), inputs),
			{ kind: "shadowed", by: shadowed.by },
			"a shadowed folder's own state",
		);
		assert.deepEqual(entryState(folder("a", "/own", { kind: "chosen" }), inputs), {
			kind: "failed",
			changedSince: true,
		});
	});

	it("is off while its switch is off, off not removed everywhere yet or on not running everywhere yet while owed", () => {
		const off = {
			...folder("o", "/own", { kind: "chosen" }),
			switch: { kind: "free", on: false, from: "app" },
		} as const;
		assert.deepEqual(entryState(off, inputs), { kind: "off" });
		const owing = (plugin: string, on: "on" | "off") => ({
			...inputs,
			owed: { plugins: { [`acme.${plugin}`]: on }, repositories: [] },
			projection: [],
		});
		assert.deepEqual(entryState(off, owing("o", "off")), { kind: "off_pending" });
		assert.deepEqual(entryState(folder("n", "/own", { kind: "chosen" }), owing("n", "on")), { kind: "on_pending" });
	});

	it("counts the requirements switched off", () => {
		const needing = folder("n", "/own", { kind: "chosen" });
		const rows = entryRows(
			[
				{
					...needing,
					manifest: { ...needing.manifest!, requires: ["acme.o" as PluginName, "acme.b" as PluginName] },
				},
				{ ...folder("o", "/own", { kind: "chosen" }), switch: { kind: "free", on: false, from: "app" } },
				folder("b", "/own", { kind: "chosen" }),
			],
			inputs,
		);
		assert.equal(rows.find(({ plugin }) => plugin === "n")?.needs, 1);
	});

	it("says what each requirement lacks: missing or too old with where it comes from, or off", () => {
		const needing = folder("n", "/own", { kind: "chosen" });
		const from = (plugin: string, atLeast: string) => ({
			plugin: plugin as PluginName,
			source: `npm:${plugin}`,
			atLeast,
		});
		const requires = ["acme.gone", "acme.lost", "acme.o", "acme.b", "acme.c"] as PluginName[];
		const requiresFrom = [from("acme.gone", "1.2.0"), from("acme.b", "9.0.0"), from("acme.c", "0.1.0")];
		const [row] = judgedRows(
			[
				{ ...needing, manifest: { ...needing.manifest!, requires } },
				{ ...folder("o", "/own", { kind: "chosen" }), switch: { kind: "free", on: false, from: "app" } },
				folder("b", "/own", { kind: "chosen" }),
				folder("c", "/own", { kind: "chosen" }),
			],
			{ ...inputs, requiresFrom: ({ plugin }) => (plugin === "n" ? requiresFrom : []) },
			(request) => `<${request}>`,
		);
		const source = (name: string) => ({ request: `npm:${name}`, label: `<npm:${name}>` });
		assert.deepEqual(row?.needs, [
			{ plugin: "acme.gone", state: "missing", source: source("acme.gone"), atLeast: "1.2.0" },
			{ plugin: "acme.lost", state: "missing", source: null, atLeast: null },
			{ plugin: "acme.o", state: "off", source: null, atLeast: null },
			{ plugin: "acme.b", state: "old", source: source("acme.b"), atLeast: "9.0.0" },
		]);
		assert.deepEqual(row?.needs.map(needText), [
			"needs acme.gone 1.2.0 or newer, not installed (pi-roam plugin install npm:acme.gone)",
			"needs acme.lost, not installed",
			"needs acme.o, off",
			"needs acme.b 9.0.0 or newer: update it",
		]);
	});

	it("lists each folder by Chord name then root, with its manifest's display fields and how many warnings", () => {
		const rows = entryRows(
			[
				folder("b", "/own", { kind: "chosen" }, ['unknown field "x"']),
				folder("a", "/shared", shadowed),
				folder("a", "/own", { kind: "chosen" }),
			],
			inputs,
		);
		assert.deepEqual(
			rows.map(({ plugin, root, state, warnings }) => [plugin, root, state.kind, warnings]),
			[
				["a", "/own", "failed", 0],
				["a", "/shared", "shadowed", 0],
				["b", "/own", "loaded", 1],
			],
		);
		assert.deepEqual(rows[2]!.manifest, {
			name: "acme.b",
			version: "1.0.0",
			title: "b",
			description: "x",
			icon: null,
		});
		assert.equal(rows[1]!.switch, null);
	});

	it("tells two single-file plugins of one root apart by Chord name: one running leaves the other refused", () => {
		const row = {
			...folder("bad", "/r", { kind: "refused", reason: "a plugin needs a folder with plugin.json" }),
			dir: "/r",
		};
		const applied = { kinds: { server: [{ plugin: ids.pluginPath("good"), root: "/r", dir: "/r", name: null }] } };
		assert.equal(
			entryState(row, {
				marks: marks({}),
				failures: [],
				applied,
				owed: { plugins: {}, repositories: [] },
				projection: [],
			}).kind,
			"refused",
		);
	});
});
