// Apply accepts the install (`src/accepted-installs.ts`) of a folder source on a real server: an author's own
// `npm install` in the folder, which nothing watches, ships with the author's next Apply once npm's lockfile shows it
// (an Apply before it keeps the mark; without a lockfile it is taken as done), whatever the watcher reported yet;
// never in a targeted apply (a switch, Check again), which publishes nothing outside its scope; `chord.external`
// judged on the package Apply accepts, by the version Node loaded (a restart only when one changed, a switched-off
// sharer's too); a failed worker build shows on the Apply's record though no session's worker runs.
// Each case its own server: every case changes the sources, which the others would see.

import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns } from "../support.ts";
import { folders, listing, plugin, serveSources, sourcesOf, staged, write } from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

/** The package `lib` at `version` as npm installs it (`main` answering the version), and npm's lockfile for it. */
function lib(version: string, lockfile: boolean): Record<string, string> {
	return {
		"node_modules/lib/package.json": JSON.stringify({ name: "lib", version, main: "index.js" }),
		"node_modules/lib/index.js": `module.exports = ${JSON.stringify(version)};\n`,
		...(lockfile
			? {
					"package-lock.json": JSON.stringify({
						lockfileVersion: 3,
						packages: { "": { dependencies: { lib: version } }, "node_modules/lib": { version } },
					}),
				}
			: {}),
	};
}

/** A `package.json` depending on `lib` at `version`, listing it in `chord.external` when `external`. */
const manifest = (version: string, external = false) =>
	JSON.stringify({ dependencies: { lib: version }, ...(external ? { chord: { external: ["lib"] } } : {}) });

/** A server facet writing what `lib` answers to `ran` (outside the folder: no edit of it). */
function writesLib(ran: string): string {
	return [
		'import { writeFileSync } from "node:fs";',
		'import { defineFacet } from "@earendil-works/pi-roam/v1";',
		'import lib from "lib";',
		`export default defineFacet(() => writeFileSync(${JSON.stringify(ran)}, lib));`,
	].join("\n");
}

/** A server whose sources hold folder `folder`, added, then the server restarted (its first load at a start). */
async function added(folder: string) {
	const served = await serveSources();
	t = served.server;
	const one = staged(await served.sources.stage(folder, undefined, context));
	await served.sources.submit([{ kind: "add", staged: one, turnOn: [] }], context);
	t = await served.server.restart(context);
	const sources = await sourcesOf(t);
	await listing(sources);
	return { server: t, sources, runtime: (await t.host.registry(ServerRuntime, context)).value };
}

/** A repository of two plugins, `ana.one` and `ana.two`, sharing its `package.json` (`extra` fields beside). */
function pair(extra: Record<string, unknown> = {}): Record<string, string> {
	const of = (name: string) =>
		Object.fromEntries(Object.entries(plugin(`ana.${name}`)).map(([file, text]) => [`${name}/${file}`, text]));
	return {
		"package.json": JSON.stringify({ chord: { plugins: ["one", "two"] }, ...extra }),
		...of("one"),
		...of("two"),
	};
}

describe("Apply accepts the author's install once npm shows it", () => {
	it("an Apply made before the author's npm install keeps the mark: the Apply after the install ships it", async () => {
		const folder = await temp();
		const ran = join(await temp(), "ran");
		await write(folder, {
			...plugin("ana.deps"),
			"package.json": manifest("1.0.0"),
			...lib("1.0.0", true),
			"server.ts": writesLib(ran),
		});
		const { server, sources } = await added(folder);
		await writeFile(join(folder, "package.json"), manifest("1.3.0"));
		await listing(sources, (list) => list.sources[0]?.state.kind === "deps_changed");
		// An Apply for another edit, say: npm has not run yet, its lockfile still lists 1.0.0.
		await server.apply(context);
		assert.deepEqual((await listing(sources)).sources[0]?.state, { kind: "deps_changed", next: "apply" });
		await write(folder, lib("1.3.0", true));
		await server.apply(context);
		assert.deepEqual(
			{ ran: await readFile(ran, "utf8"), state: (await listing(sources)).sources[0]?.state },
			{ ran: "1.3.0", state: { kind: "ready" } },
		);
	});

	it("Apply sees a finished install even before the watcher notifies", async () => {
		const folder = await temp();
		const ran = join(await temp(), "ran");
		await write(folder, {
			...plugin("ana.deps"),
			"package.json": manifest("1.0.0"),
			...lib("1.0.0", false),
			"server.ts": writesLib(ran),
		});
		const { server, sources } = await added(folder);
		// No lockfile: nothing to tell an install from none, taken as done. No wait for the watcher's mark.
		await write(folder, { "package.json": manifest("1.3.0"), ...lib("1.3.0", false) });
		await server.apply(context);
		assert.deepEqual(
			{ ran: await readFile(ran, "utf8"), state: (await listing(sources)).sources[0]?.state },
			{ ran: "1.3.0", state: { kind: "ready" } },
		);
	});
});

describe("a targeted apply accepts no install", () => {
	it("switching one plugin of a repository off leaves another plugin's install asked for", async () => {
		const folder = await temp();
		await write(folder, pair());
		const { sources, runtime } = await added(folder);
		await writeFile(join(folder, "package.json"), pair({ dependencies: { lib: "1.3.0" } })["package.json"]!);
		await listing(sources, (list) => list.sources[0]?.state.kind === "deps_changed");
		const answer = await runtime.plugins.change(
			{ kind: "switch", request: { plugins: [ids.plugin("ana.one")], on: false } },
			context,
		);
		assert.equal(answer.kind, "delivered", JSON.stringify(answer));
		assert.deepEqual((await listing(sources)).sources[0]?.state, { kind: "deps_changed", next: "apply" });
	});

	it("Check again on one plugin of a repository leaves another plugin's install asked for", async () => {
		const folder = await temp();
		await write(folder, pair());
		const { sources, runtime } = await added(folder);
		await writeFile(join(folder, "package.json"), pair({ dependencies: { lib: "1.3.0" } })["package.json"]!);
		const before = await listing(sources, (list) => list.sources[0]?.state.kind === "deps_changed");
		const row = runtime.plugins.rows().all.find((each) => each.plugin === `${before.sources[0]?.repository}/one`);
		assert.ok(row);
		await runtime.plugins.recheck({ plugin: row.plugin, root: row.root }, context);
		assert.deepEqual((await listing(sources)).sources[0]?.state, { kind: "deps_changed", next: "apply" });
	});

	it("a targeted apply cannot change another plugin's requiredness, even with installs", async () => {
		const required = join(await temp(), "required");
		const dataDir = await temp();
		const target = join(dataDir, "plugins", "one");
		await write(required, plugin("acme.required"));
		await write(target, { ...plugin("acme.one"), "package.json": "{}" });
		await write(join(dataDir, "plugins", "other"), plugin("acme.other"));
		t = await testServer({ plugins: [required], dataDir, bases: "installed", leaveOut: onlyBuiltIns() }, context);
		const server = t;
		const { plugins } = (await server.host.registry(ServerRuntime, context)).value;
		const other = () => plugins.rows().byName(ids.plugin("acme.other"))?.switch?.kind;
		const before = other();
		await writeFile(join(target, "package.json"), '{"version":"2.0.0"}');
		await until(server.plugins, (marks) => marks.install.includes("one"), context);
		await writeFile(
			join(required, "plugin.json"),
			JSON.stringify({
				name: "acme.required",
				title: "A",
				description: "A",
				version: "1",
				requires: ["acme.other"],
			}),
		);
		await assert.rejects(plugins.recheck(plugins.rows().byName(ids.plugin("acme.one"))!, context), /Apply/);
		assert.deepEqual({ other: other(), install: server.plugins.value.install }, { other: before, install: ["one"] });
	});
});

describe("chord.external: a restart only for another version than Node loaded", () => {
	/** A folder plugin depending on `lib` 1.0.0, external when `from`, then on 2.0.0, external when `to`; its row after Apply. */
	async function judged(from: boolean, to: boolean, version: string) {
		const folder = await temp();
		await write(folder, { ...plugin("ana.lib"), "package.json": manifest("1.0.0", from), ...lib("1.0.0", false) });
		const { server, sources } = await added(folder);
		await write(folder, { "package.json": manifest("2.0.0", to), ...lib(version, false) });
		await listing(sources, (list) => list.sources[0]?.state.kind === "deps_changed");
		await server.apply(context);
		return (await listing(sources)).sources[0]?.state;
	}

	it("Apply judges chord.external on the package it accepts, not the previous one: dropped, it is bundled anew", async () => {
		assert.deepEqual(await judged(true, false, "2.0.0"), { kind: "ready" });
	});

	it("Apply judges chord.external on the package it accepts, not the previous one: listed anew, Node never loaded it", async () => {
		assert.deepEqual(await judged(false, true, "2.0.0"), { kind: "ready" });
	});

	it("an external package installed at another version than Node loaded asks for a restart", async () => {
		assert.deepEqual(await judged(true, true, "2.0.0"), { kind: "deps_changed", next: "restart" });
	});

	it("an external package at the version Node loaded is no reason to restart", async () => {
		assert.deepEqual(await judged(true, true, "1.0.0"), { kind: "ready" });
	});

	it("keeps the restart for an external sharer turned off after it loaded", async () => {
		const dir = await temp();
		const ran = join(await temp(), "ran");
		const metadata = { workspaces: ["native", "plain"], chord: { plugins: ["native", "plain"] } };
		await write(dir, { "package.json": JSON.stringify(metadata), ...lib("1.0.0", false) });
		await write(join(dir, "plain"), { ...plugin("acme.plain"), "package.json": "{}" });
		await write(join(dir, "native"), {
			...plugin("acme.native"),
			"package.json": manifest("1", true),
			"server.ts": writesLib(ran),
		});
		const served = await serveSources();
		t = served.server;
		const { server, sources } = served;
		const first = staged(await sources.stage(dir, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const toggle = (on: boolean) =>
			runtime.plugins.change({ kind: "switch", request: { plugins: [ids.plugin("acme.native")], on } }, context);
		assert.equal(await readFile(ran, "utf8"), "1.0.0");
		assert.equal((await toggle(false)).kind, "delivered");
		await writeFile(join(dir, "package.json"), JSON.stringify({ ...metadata, version: "2.0.0" }));
		await write(dir, lib("2.0.0", false));
		await listing(sources, (list) => list.sources[0]?.state.kind === "deps_changed");
		await server.apply(context);
		await writeFile(ran, "stopped");
		assert.equal((await toggle(true)).kind, "delivered");
		assert.deepEqual(
			{
				ran: await readFile(ran, "utf8"),
				state: (await listing(sources, (list) => list.sources[0]?.state.kind === "deps_changed")).sources[0]?.state,
			},
			{ ran: "1.0.0", state: { kind: "deps_changed", next: "restart" } },
		);
	});
});

describe("the Apply's record", () => {
	it("A missing worker dependency is visible on the Apply result, even without a session", async () => {
		const folder = await temp();
		await write(folder, {
			...plugin("ana.deps"),
			"package.json": manifest("1.0.0"),
			...lib("1.0.0", false),
			"worker.ts": 'import lib from "lib";\nexport default lib;\n',
		});
		const { server, sources, runtime } = await added(folder);
		await writeFile(join(folder, "package.json"), manifest("2.0.0"));
		await rm(join(folder, "node_modules"), { recursive: true });
		await listing(sources, (list) => list.sources[0]?.state.kind === "deps_changed");
		await runtime.workerScripts(context);
		const { record } = await server.apply(context);
		const workers = record.steps.find(({ name }) => name === "workers");
		assert.deepEqual(
			{ hosts: workers?.hosts, unreported: workers?.unreported?.map(({ plugin }) => plugin) },
			{ hosts: [], unreported: [`${(await listing(sources)).sources[0]?.repository}`] },
		);
		assert.match(workers?.unreported?.[0]?.lines.join("\n") ?? "", /Could not resolve "lib"/);
	});
});
