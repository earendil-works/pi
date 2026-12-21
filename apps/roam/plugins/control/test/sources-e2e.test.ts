// `pi.control.sources` end to end (`sources-object.ts` over the base's plugin sources, target §21 "Plugin sources"): a
// real server with the control plugin, folder sources written by the case, the owner's `pi.control.plugins` and the
// control's server commands. A preview offers a requirement that is switched off, and a switch made after the preview
// refuses its install; a preview of a plugin named as one installed is refused before any ticket; Update all judges its
// updates as one batch.
// Each case its own server: every case installs sources, which the others would see.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { folders, gitRepository, plugin } from "../../../test/plugin-sources/sources-server.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { ControlPlugins } from "../contract.ts";

const { temp, clean } = folders();
after(clean);

/** A server facet that builds. */
const SERVER_OK = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

let server: TestServer | undefined;
/** The folder source of `z.base`, installed before each case. */
let base: string;
/** The folder source of `a.consumer`, requiring `z.base`. */
let consumer: string;

beforeEach(async () => {
	server = await testServer({ plugins: [], leaveOut: onlyBuiltIns("control"), bases: "installed" }, context);
	base = await repository("z.base");
	consumer = await repository("a.consumer", ["z.base"]);
	const installed = await command<{ kind: string }>("plugin-install", { kind: "source", source: base, turnOn: [] });
	assert.equal(installed.kind, "installed", JSON.stringify(installed));
});

afterEach(async () => {
	await server?.close(context);
	server = undefined;
});

/** A plugin repository beside the Pi's data, in no plugin root: plugin `name` at 1.2.3, requiring `requires`. */
async function repository(name: string, requires: readonly string[] = [], folder = name): Promise<string> {
	const dir = join(server!.dataDir, "..", folder);
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({ name, version: "1.2.3", title: name, description: name, requires }),
	);
	await writeFile(join(dir, "server.ts"), SERVER_OK);
	return dir;
}

/** Runs the control's server command `name` with `args`, as `pi-roam` sends it. */
async function command<T>(name: string, args: JsonValue): Promise<T> {
	const found = (await server!.host.registry(ServerCommands, context)).value.get(name);
	assert.ok(found, `the command ${name}`);
	// What the command answers is its JSON as declared: the case reads the fields it checks.
	return (await found.run(context, args)) as T;
}

/** The owner's `pi.control.plugins`. */
async function owned() {
	return (await server!.client(await owner(server!, context), context)).get(ControlPlugins, {}, context);
}

describe("a preview and the switches", () => {
	// Astra, ERNDL-1737 5a/5b review (5): the preview said the requirement was off but offered nothing to turn on.
	it("offers a requirement that is switched off, and turns it on with the install", async () => {
		const plugins = await owned();
		assert.equal((await plugins.switch({ plugins: ["z.base"], on: false }, context)).kind, "delivered");
		const preview = await plugins.lookUp({ source: consumer }, context);
		assert.ok(preview.kind === "ready", JSON.stringify(preview));
		assert.deepEqual(preview.offered, ["z.base"]);
		const installed = await plugins.install({ ticket: preview.ticket, turnOn: [ids.plugin("z.base")] }, context);
		assert.ok(installed.kind === "installed", JSON.stringify(installed));
		assert.equal(installed.switched?.kind, "delivered");
	});

	// Astra, ERNDL-1737 5a/5b review (5): a switch made after the preview left its install going through.
	it("refuses the install of a preview whose requirement was switched since", async () => {
		const plugins = await owned();
		const preview = await plugins.lookUp({ source: consumer }, context);
		assert.ok(preview.kind === "ready");
		assert.deepEqual(preview.offered, []);
		assert.equal((await plugins.switch({ plugins: ["z.base"], on: false }, context)).kind, "delivered");
		const answer = await plugins.install({ ticket: preview.ticket, turnOn: [] }, context);
		assert.equal(answer.kind, "refused", JSON.stringify(answer));
	});
});

describe("a preview and the plugins found", () => {
	// Astra, ERNDL-1737 5a/5b review (11): a repository naming a plugin as one installed got a ready preview and ticket.
	it("refuses the preview of a plugin named as one installed, before any ticket", async () => {
		const other = await repository("z.base", [], "z-other");
		const plugins = await owned();
		const preview = await plugins.lookUp({ source: other }, context);
		assert.equal(preview.kind, "refused", JSON.stringify(preview));
	});
});

describe("pi-roam plugin remove", () => {
	// Opus, ERNDL-1737 5a/5b review (S1): only the key was taken, which `pi-roam plugin sources` prints only in --json.
	it("takes a source by the folder that added it, relative to the command's working folder", async () => {
		const removed = await command<{ sources: { outcome: { kind: string } }[] }>("plugin-remove", {
			source: "./z.base",
			base: join(base, ".."),
		});
		assert.deepEqual(
			removed.sources.map(({ outcome }) => outcome.kind),
			["removed"],
			JSON.stringify(removed),
		);
	});
});

describe("Update all", () => {
	// Astra, ERNDL-1737 final review (9): each update was judged alone against the names the other gives up.
	it("judges its updates as one batch: one giving up a name another takes in the same batch", async () => {
		const alpha = await gitRepository("alpha", plugin("probe.alpha"), temp);
		const beta = await gitRepository("beta", plugin("probe.beta"), temp);
		for (const { source } of [alpha, beta]) {
			const installed = await command<{ kind: string }>("plugin-install", { kind: "source", source, turnOn: [] });
			assert.equal(installed.kind, "installed", JSON.stringify(installed));
		}
		await alpha.commit(plugin("probe.gamma", "2.0.0"));
		await beta.commit(plugin("probe.alpha", "2.0.0"));
		const plugins = await owned();
		const checked = await plugins.checkUpdates({}, context);
		assert.deepEqual(
			checked.flatMap(({ update }) => (update === null ? [] : [update.result.kind])),
			["available", "available"],
		);
		const updated = await plugins.update({}, context);
		assert.deepEqual(
			updated.sources.map(({ outcome }) => outcome.kind),
			["updated", "updated"],
			JSON.stringify(updated.sources),
		);
	});
});
