// Turning plugins off and on through the control plugin (`plugins-object.ts`'s `switch`, `server.ts`'s commands
// `plugin-switch` and `plugin-list`, `answer.ts`, `plugin-list.ts`) on Pi Roam's real server: the owner's switch
// delivered and its plugin's code gone; a refusal answered with its words, saying what to send instead (the plugins
// needing it, or `--only`), nothing written; `others: "leave"` switching a needed plugin alone; a command's arguments
// that are no switch refused at the socket's boundary; the answer with each switched plugin's state after; how many
// changes an Apply would take (`toApply`); the list with each plugin's switch, state, requirements and what of them is
// off (a requirement no plugin has among them, by the same rule as the page's details and count), and its lines; a
// plugin turned off whose registry another plugin contributes to is not reported for it (the
// server's reporter filters what concerns the plugins excluded on purpose). One server for the file: each case switches
// plugins of its own.

import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue, until } from "@earendil-works/pi-roam/v1";
import { type PluginListAnswer, ServerCommands, type SwitchAnswer } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns } from "../../../test/support.ts";
import { ControlPlugins } from "../contract.ts";

let server: TestServer;

before(async () => {
	server = await testServer({ plugins: [], leaveOut: onlyBuiltIns("control"), bases: "installed" }, context);
	await plugin("polls", "acme.polls");
	await plugin("ports", "acme.ports");
	await plugin("files", "acme.files");
	await plugin("notes", "acme.notes", ["acme.files"]);
	await plugin("folders", "acme.folders");
	await plugin("search", "acme.search", ["acme.folders"]);
	await plugin("lonely", "acme.lonely", ["acme.missing"]);
	await board();
	await server.apply(context);
});

after(() => server?.close(context));

describe("the owner's switch", () => {
	it("turns a plugin off: delivered, and its code leaves the server", async () => {
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
		);
		const answer = await plugins.switch({ plugins: ["acme.polls"], on: false }, context);
		assert.equal(answer.kind, "delivered", JSON.stringify(answer));
		assert.deepEqual(answer.kind === "delivered" ? answer.switched : [], [{ plugin: "acme.polls", on: false }]);
		assert.deepEqual(
			answer.kind === "delivered" ? answer.states : [],
			[{ plugin: "acme.polls", state: "off" }],
			"each switched plugin's state after",
		);
		assert.equal(await runs("polls"), false, "its command is gone");
	});

	it("counts what an Apply would take: an edited plugin's change, none once applied", async () => {
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
		);
		await until(plugins.toApply, (count) => count === 0, within("nothing to apply", context));
		await writeFile(
			join(server.userRoot, "ports", "server.ts"),
			`${await readFile(join(server.userRoot, "ports", "server.ts"), "utf8")}// edited\n`,
		);
		await until(plugins.toApply, (count) => count === 1, within("one change to apply", context));
		await server.apply(context);
		await until(plugins.toApply, (count) => count === 0, within("applied: nothing to apply", context));
	});

	it("answers a switched plugin whose folder is refused now with that state, a manifest unread too", async (t) => {
		// A server of its own: the switch stays owed (a refused folder runs nowhere), which the shared one must not keep.
		let own = await testServer({ plugins: [], leaveOut: onlyBuiltIns("control"), bases: "installed" }, context);
		t.after(() => own.close(context));
		const dir = join(own.userRoot, "maker");
		await mkdir(dir, { recursive: true });
		const manifest = { name: "acme.maker", version: "1.0.0", title: "Maker", description: "M.", default: "off" };
		await writeFile(join(dir, "plugin.json"), JSON.stringify(manifest));
		const facet =
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';
		await writeFile(join(dir, "server.ts"), facet);
		const blank = { ...manifest, name: "acme.blank", title: "Blank" };
		await mkdir(join(own.userRoot, "blank"));
		await writeFile(join(own.userRoot, "blank", "plugin.json"), JSON.stringify(blank));
		await writeFile(join(own.userRoot, "blank", "server.ts"), facet);
		own = await own.restart(context);
		// Its maker renamed since (not applied): the same folder still claims the name, refused now.
		await writeFile(join(dir, "plugin.ts"), 'export const other = plugin("acme.other");\n');
		const plugins = await (await own.client(await owner(own, context), context)).get(ControlPlugins, {}, context);
		const answer = await plugins.switch({ plugins: ["acme.maker"], on: true }, context);
		assert.deepEqual(
			answer.kind === "refused" ? answer : answer.states,
			[{ plugin: "acme.maker", state: "refused" }],
			"the switched plugin kept, refused",
		);
		// A manifest no longer whole (no description): none read, the same folder still claims the name, refused now.
		await writeFile(join(own.userRoot, "blank", "plugin.json"), JSON.stringify({ ...blank, description: undefined }));
		const unread = await plugins.switch({ plugins: ["acme.blank"], on: true }, context);
		assert.deepEqual(
			unread.kind === "refused" ? unread : unread.states,
			[{ plugin: "acme.blank", state: "refused" }],
			"kept by the folder claiming it, with no manifest read",
		);
	});

	it("refuses a name no plugin has, nothing written", async () => {
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
		);
		assert.deepEqual(await plugins.switch({ plugins: ["acme.gone"], on: false }, context), {
			kind: "refused",
			refusals: [{ kind: "unknown", name: "acme.gone", why: "no plugin has it" }],
		});
	});
});

describe("what a plugin needs", () => {
	it("counts a requirement no plugin has as needed: the list, the details and the page's count agree", async () => {
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
			{ follow: ["plugins"] },
		);
		const { plugins: listed } = await command<PluginListAnswer>("plugin-list", null);
		const rows = await until(
			plugins.plugins,
			(list) => list.rows.some(({ plugin }) => plugin === "lonely"),
			within("the page's rows", context),
		);
		const row = rows.rows.find(({ plugin }) => plugin === "lonely")!;
		const details = await plugins.details({ plugin: row.plugin, root: row.root }, context);
		assert.deepEqual(
			[listed.find(({ name }) => name === "acme.lonely")?.needs, details.lacking, row.needs],
			[["acme.missing"], [{ plugin: "acme.missing", state: "missing", source: null, atLeast: null }], 1],
			"one rule: missing is needed",
		);
	});
});

describe("the server's reports", () => {
	it("says nothing of a plugin turned off whose registry another plugin contributes to", async () => {
		const plugins = await (await server.client(await owner(server, context), context)).get(
			ControlPlugins,
			{},
			context,
		);
		const answer = await plugins.switch({ plugins: ["acme.board"], on: false }, context);
		assert.equal(answer.kind, "delivered", JSON.stringify(answer));
		assert.deepEqual(
			server.errors.filter((error) => error.kind === "host" && error.error.kind === "registry_undeclared"),
			[],
			"no report about the excluded plugin's registry",
		);
	});
});

describe("pi-roam plugin's commands", () => {
	it("refuses a plugin others need, saying what to add to the same command; --only switches it alone", async () => {
		const refused = await command<SwitchAnswer>("plugin-switch", { plugins: ["acme.files"], on: false });
		assert.deepEqual(refused, {
			ok: false,
			lines: [
				"acme.files is needed by acme.notes: name them too (add acme.notes to the command), or switch acme.files alone (add --only to the command)",
			],
		});
		assert.equal(await runs("files"), true, "nothing written for a refused switch");
		const alone = await command<SwitchAnswer>("plugin-switch", {
			plugins: ["acme.files"],
			on: false,
			others: "leave",
		});
		assert.equal(alone.ok, true, alone.lines.join("\n"));
		assert.equal(alone.lines[0], "acme.files  off");
		assert.deepEqual([await runs("files"), await runs("notes")], [false, true], "its dependent runs without it");
	});

	it("refuses arguments that are no switch at the socket's boundary", async () => {
		const answer = await command<SwitchAnswer>("plugin-switch", { plugins: [], on: false });
		assert.equal(answer.ok, false, "refused at the socket's boundary");
		assert.match(answer.lines[0] ?? "", /^pi-roam: not a switch: /);
	});

	it("lists each plugin with its switch, its state, what it requires and what of that is off", async () => {
		await command<SwitchAnswer>("plugin-switch", { plugins: ["acme.folders"], on: false, others: "leave" });
		const { plugins, lines } = await command<PluginListAnswer>("plugin-list", null);
		const search = plugins.find(({ name }) => name === "acme.search");
		assert.deepEqual(search && { requires: search.requires, needs: search.needs, state: search.state }, {
			requires: ["acme.folders"],
			needs: ["acme.folders"],
			state: "loaded",
		});
		const folders = plugins.find(({ name }) => name === "acme.folders");
		assert.deepEqual(folders && { switch: folders.switch, state: folders.state }, {
			switch: { kind: "free", on: false, from: "app" },
			state: "off",
		});
		assert.ok(
			lines.some((line) => /^yours\s+acme\.folders\s+off\s+1\.0\.0$/.test(line)),
			`the line of an off plugin: ${lines.join("\n")}`,
		);
	});
});

/** Whether the plugin in folder `folder` runs on the server: its command is served. */
async function runs(folder: string): Promise<boolean> {
	return (await server.host.registry(ServerCommands, context)).value.has(`${folder}-ping`);
}

/** Runs the server's command `name` with `args`, as the socket does: its answer. */
async function command<T>(name: string, args: JsonValue): Promise<T> {
	const found = (await server.host.registry(ServerCommands, context)).value.get(name);
	assert.ok(found !== undefined, `the command ${name}`);
	// The control plugin's answer to its own command.
	return (await found.run(context, args)) as T;
}

/** Writes a plugin named `name` in the user root's folder `folder`, requiring `requires`, its command `<folder>-ping`. */
async function plugin(folder: string, name: string, requires: readonly string[] = []): Promise<void> {
	const dir = join(server.userRoot, folder);
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({ name, version: "1.0.0", title: name, description: `The plugin ${name}.`, requires }),
	);
	await writeFile(
		join(dir, "server.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("${name}").id("ping"), (self) => {
		self.contribute(ServerCommands, { name: "${folder}-ping", run: async () => "pong" });
	});
});
`,
	);
}

/**
 * Writes the plugin `acme.board` (folder `board`), serving its registry `acme.board.cards`, and `acme.pins` (folder
 * `pins`), contributing to it: with the board off, the pins' contribution has no provider.
 */
async function board(): Promise<void> {
	const registry = `plugin("acme.board").registry<string, readonly string[]>("cards", { version: 1 })`;
	await mkdir(join(server.userRoot, "board"), { recursive: true });
	await writeFile(
		join(server.userRoot, "board", "plugin.json"),
		JSON.stringify({ name: "acme.board", version: "1.0.0", title: "Board", description: "A board." }),
	);
	await writeFile(
		join(server.userRoot, "board", "server.ts"),
		`import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";

export default defineFacet((host) => {
	host.serve(${registry}, { compose: (table) => table.map(({ value }) => value) });
});
`,
	);
	await mkdir(join(server.userRoot, "pins"), { recursive: true });
	await writeFile(
		join(server.userRoot, "pins", "plugin.json"),
		JSON.stringify({ name: "acme.pins", version: "1.0.0", title: "Pins", description: "Pins." }),
	);
	await writeFile(
		join(server.userRoot, "pins", "server.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";

export default defineFacet((host) => {
	contribute(host, plugin("acme.pins").id("card"), (self) => {
		self.contribute(${registry}, "a pin");
	});
});
`,
	);
}
