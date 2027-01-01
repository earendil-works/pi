// `pi.control.sources` end to end (`sources-object.ts` over the base's plugin sources, target §21 "Plugin sources"): a
// real server with the control plugin, folder sources written by the case, the owner's `pi.control.plugins` and the
// control's server commands. A preview offers a requirement that is switched off, and a switch made after the preview
// refuses its install; the plugins a plugin says it needs from a source are shown, come with it and run; a preview of
// a plugin named as one installed is refused before any ticket; Update all judges its updates as one batch. Each case
// its own server: every case installs sources, which the others would see.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue } from "@earendil-works/pi-roam/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { folders, gitRepository, listing, plugin } from "../../../test/plugin-sources/sources-server.ts";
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

describe("a plugin that says where the ones it requires come from", () => {
	/** A git repository of plugin `name`, `more` over its manifest. */
	async function published(name: string, more: object = {}) {
		const files = plugin(name);
		const manifest = { ...(JSON.parse(files["plugin.json"] ?? "{}") as object), ...more };
		return gitRepository(name, { ...files, "plugin.json": JSON.stringify(manifest) }, temp);
	}

	/** Each plugin's state on the Plugins page, by name. */
	async function states(): Promise<Record<string, string>> {
		const listed = await command<{ plugins: { name: string; state: string }[] }>("plugin-list", {});
		return Object.fromEntries(listed.plugins.map(({ name, state }) => [name, state]));
	}

	it("brings them on the page: shown first, installed with one yes, running also when their default is off", async () => {
		const votes = await published("probe.votes", { default: "off" });
		const requiresFrom = { "probe.votes": { source: votes.source } };
		const polls = await published("probe.polls", { requires: ["probe.votes", "z.base"], requiresFrom });
		const plugins = await owned();
		const preview = await plugins.lookUp({ source: polls.source }, context);
		assert.ok(preview.kind === "ready", JSON.stringify(preview));
		assert.deepEqual(preview.plugins[0]?.requires, [
			{ name: "probe.votes", state: "added" },
			{ name: "z.base", state: "on" },
		]);
		assert.deepEqual(
			preview.with.map(({ label, artifact }) => [label, artifact.kind === "git" && artifact.commit]),
			[[votes.source, votes.head()]],
		);
		assert.equal((await states())["probe.votes"], undefined, "shown, not installed");
		// What was shown is what is installed, though the source moved on meanwhile.
		const shown = votes.head();
		await votes.commit(plugin("probe.votes", "9.0.0"));
		const answer = await plugins.install({ ticket: preview.ticket, turnOn: [] }, context);
		assert.ok(answer.kind === "installed", JSON.stringify(answer));
		const outcome = answer.with[0]?.outcome;
		assert.equal(outcome?.kind === "installed" && outcome.artifact.kind === "git" && outcome.artifact.commit, shown);
		assert.equal(answer.switched, null, "on with the install itself, no switch after it");
		const { "probe.polls": polling, "probe.votes": voting } = await states();
		assert.deepEqual([polling, voting], ["loaded", "loaded"]);
	});

	// Astra 6, ERNDL-2015: the install's own switch came after its rollout, over one the owner made meanwhile.
	it("leaves a brought plugin off when the owner switches it off while the install runs, and on over a restart", async () => {
		const runtime = (await server!.host.registry(ServerRuntime, context)).value;
		const plugins = await owned();
		for (const [name, off] of [
			["probe.late", true],
			["probe.kept", false],
		] as const) {
			const needed = await published(name, { default: "off" });
			const asked = await published(`${name}-user`, {
				requires: [name],
				requiresFrom: { [name]: { source: needed.source } },
			});
			const preview = await plugins.lookUp({ source: asked.source }, context);
			assert.ok(preview.kind === "ready", JSON.stringify(preview));
			const installed = plugins.install({ ticket: preview.ticket, turnOn: [] }, context);
			let switched: Promise<unknown> | undefined;
			if (off) {
				// Queued once the install is listed: inside its turn, before its rollout.
				await listing(runtime.plugins.sources, (list) =>
					list.sources.some(({ source }) => source === needed.source),
				);
				const request = { plugins: [ids.plugin(name)], on: false, others: "leave" as const };
				switched = runtime.plugins.change({ kind: "switch", request }, context);
			}
			await installed;
			await switched;
			assert.equal((await states())[name], off ? "off" : "loaded");
		}
		server = await server!.restart(context);
		const { "probe.late": late, "probe.kept": kept } = await states();
		assert.deepEqual([late, kept], ["off", "loaded"]);
	});

	// Astra 5, ERNDL-2015: an older command showed the new preview without what comes with it.
	it("shows an older command what comes with it as warnings, in the answer it knows", async () => {
		const needed = await published("probe.old-needed");
		const asked = await published("probe.old-asked", {
			requires: ["probe.old-needed"],
			requiresFrom: { "probe.old-needed": { source: needed.source } },
		});
		const preview = await command<{ warnings: string[]; plugins: { requires: unknown[] }[] }>("plugin-look-up", {
			source: asked.source,
		});
		assert.ok(!("with" in preview));
		assert.ok(
			preview.warnings.includes(`installs probe.old-needed too, ${needed.source} ${needed.head().slice(0, 7)}`),
			JSON.stringify(preview.warnings),
		);
		assert.deepEqual(preview.plugins[0]?.requires, [{ name: "probe.old-needed", state: "missing" }]);
	});

	// Opus 6, ERNDL-2015: what an install brought off made the same checkbox skip the question.
	it("asks what a plugin turned on with it needs, also when the install brought one that was off", async () => {
		const plugins = await owned();
		const tool = await repository("probe.tool", ["z.base"]);
		await command("plugin-install", { kind: "source", source: tool, turnOn: [] });
		await plugins.switch({ plugins: ["probe.tool", "z.base"], on: false }, context);
		const needed = await published("probe.quiet", { default: "off" });
		const asked = await published("probe.both", {
			requires: ["probe.tool", "probe.quiet"],
			requiresFrom: { "probe.quiet": { source: needed.source } },
		});
		const preview = await plugins.lookUp({ source: asked.source }, context);
		assert.ok(preview.kind === "ready" && preview.offered.includes(ids.plugin("probe.tool")));
		const answer = await plugins.install({ ticket: preview.ticket, turnOn: [ids.plugin("probe.tool")] }, context);
		assert.ok(answer.kind === "installed");
		assert.deepEqual(answer.switched, {
			kind: "refused",
			refusals: [{ kind: "also", off: [], on: ["z.base"] }],
		});
		assert.equal((await states())["probe.quiet"], "loaded");
	});

	it("brings them with the command, and leaves nothing when one can't be had", async () => {
		const marks = await published("probe.marks");
		const pages = await published("probe.pages", {
			requires: ["probe.marks"],
			requiresFrom: { "probe.marks": { source: marks.source } },
		});
		const answer = await command<{ lines: string[]; failed: boolean }>("plugin-install", {
			kind: "source",
			source: pages.source,
			turnOn: [],
		});
		assert.equal(answer.failed, false, JSON.stringify(answer));
		assert.deepEqual(answer.lines.slice(0, 2), [
			`installed ${pages.source} ${pages.head().slice(0, 7)}`,
			`installed ${marks.source} ${marks.head().slice(0, 7)}`,
		]);
		const branches = await published("probe.branches");
		const lost = await published("probe.lost", {
			requires: ["probe.gone"],
			requiresFrom: { "probe.gone": { source: `${branches.source}@nowhere` } },
		});
		const refused = await command<{ kind: string; lines: string[] }>("plugin-install", {
			kind: "source",
			source: lost.source,
			turnOn: [],
		});
		assert.match(
			refused.lines.join(),
			/^refused: probe\.gone, which probe\.lost requires: .*no branch or tag nowhere/,
		);
		assert.equal((await states())["probe.lost"], undefined);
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
	// Astra 2, ERNDL-2015's last round: the refusal of the first stood beside its update, and the command failed.
	it("says only that a source was updated, where a later one's update took it along", async () => {
		const files = (plugins: Readonly<Record<string, Record<string, string>>>) => ({
			"package.json": JSON.stringify({ chord: { plugins: Object.keys(plugins) } }),
			...Object.fromEntries(
				Object.entries(plugins).flatMap(([folder, each]) =>
					Object.entries(each).map(([path, text]) => [`${folder}/${path}`, text]),
				),
			),
		});
		const home = await gitRepository("new-home", files({ home: plugin("probe.home") }), temp);
		const old = await gitRepository(
			"old-home",
			files({ old: plugin("probe.old"), mover: plugin("probe.mover") }),
			temp,
		);
		// Listed in this order: the new home is looked at first, and refused while the old one has the plugin.
		for (const { source } of [home, old]) await command("plugin-install", { kind: "source", source, turnOn: [] });
		await home.commit(files({ home: plugin("probe.home", "2.0.0"), mover: plugin("probe.mover", "2.0.0") }));
		const needing = JSON.parse(plugin("probe.old", "2.0.0")["plugin.json"] ?? "{}") as object;
		const requiresFrom = { "probe.mover": { source: home.source } };
		const manifest = JSON.stringify({ ...needing, requires: ["probe.mover"], requiresFrom });
		await old.commit(files({ old: { ...plugin("probe.old"), "plugin.json": manifest } }));
		const plugins = await owned();
		await plugins.checkUpdates({}, context);
		const said = await command<{ failed: boolean; sources: { source: string; outcome: { kind: string } }[] }>(
			"plugin-update",
			{ may: "yes" },
		);
		const ours = said.sources.filter(({ source }) => [home.source, old.source].includes(source));
		assert.deepEqual(ours.map(({ outcome }) => outcome.kind).sort(), ["updated", "updated"], JSON.stringify(said));
		assert.equal(said.failed, false);
	});

	it("updates each on its own; one that would take a plugin away is left, named with why", async () => {
		const alpha = await gitRepository("alpha", plugin("probe.alpha"), temp);
		const beta = await gitRepository("beta", plugin("probe.beta"), temp);
		for (const { source } of [alpha, beta]) {
			const installed = await command<{ kind: string }>("plugin-install", { kind: "source", source, turnOn: [] });
			assert.equal(installed.kind, "installed", JSON.stringify(installed));
		}
		await alpha.commit(plugin("probe.gamma", "2.0.0"));
		await beta.commit(plugin("probe.beta", "2.0.0"));
		const plugins = await owned();
		await plugins.checkUpdates({}, context);
		const updated = await plugins.update({}, context);
		assert.ok(updated.kind === "updated");
		const outcomeOf = (source: string) => updated.changed.sources.find((each) => each.source === source)?.outcome;
		assert.equal(outcomeOf(beta.source)?.kind, "updated");
		assert.deepEqual(outcomeOf(alpha.source), {
			kind: "refused",
			why: "its update also removes probe.alpha: update it by itself to see all it does",
		});
	});
});
