// A plugin gets the built-in plugins' contracts of the Pi Roam it was written for from the package in its own
// `node_modules` (`src/plugin-sources/contract-package.ts`): Pi fetches the version from npm once and links it into each
// plugin it installed; a folder plugin has what its author installed. Without the package a plugin doesn't run, says
// what it lacks, and runs once it is there. Git through `file://`, npm from a registry of the test's own.

import assert from "node:assert/strict";
import { lstat, mkdir, readdir, readFile, readlink, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PluginSources, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { nodeNpm } from "../../src/plugin-sources/commands.ts";
import { ContractPackages } from "../../src/plugin-sources/contract-package.ts";
import { Needs } from "../plugins-by-release/1.12.0/needs/contract.ts";
import { haveReleased, RELEASED } from "../released-package.ts";
import { type NpmRegistry, npmRegistry, PI_ROAM } from "./npm-registry.ts";
import { folders, gitRepository, listing, plugin, sourcesOf, write } from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
let registry: NpmRegistry | undefined;
afterEach(async () => {
	await t?.close(context);
	await registry?.close();
	t = undefined;
	registry = undefined;
});

/** The files of the plugin `acme.needs`, written for 1.12.0, its `package.json` as `change` has it. */
async function needs(change: (pkg: Record<string, unknown>) => void = () => {}): Promise<Record<string, string>> {
	const dir = fileURLToPath(new URL("../plugins-by-release/1.12.0/needs", import.meta.url));
	const files: Record<string, string> = {};
	for (const name of await readdir(dir)) files[name] = await readFile(join(dir, name), "utf8");
	const pkg = JSON.parse(files["package.json"]!);
	change(pkg);
	return { ...files, "package.json": JSON.stringify(pkg) };
}

/** What `acme.needs` answers: the contracts it was built with, then what they get of today's Pi. */
async function asked(server: TestServer): Promise<readonly string[]> {
	const client = await server.client(await owner(server, context), context);
	const ref = await client.get(Needs, {}, context);
	return [await ref.asked({}, context), await ref.update({}, context), await ref.signIn({}, context)];
}

/** `asked` where the plugin has 1.12.0's contracts. */
const PINNED = ["1 286afcd283f877f9, 1", "0 updated", "null"];

async function install(sources: PluginSources, source: string): Promise<void> {
	const staged = await sources.stageInstall(source, context);
	assert.ok(staged.kind === "install", JSON.stringify(staged));
	const { changes } = await sources.install(staged, [], context);
	assert.deepEqual(
		changes.map(({ outcome }) => (outcome.kind === "failed" ? outcome.why : outcome.kind)),
		["installed"],
	);
}

/** Where the Pi Roam of the one fetched plugin of `server` links to. */
async function linkOf(server: TestServer): Promise<string> {
	const copies = join(server.dataDir, "plugin-copies");
	const [copy] = await readdir(copies);
	return readlink(join(copies, copy!, "package", "node_modules", "@earendil-works", "pi-roam"));
}

describe("a plugin of a source", () => {
	it("from git: the version it pins is fetched once, linked, and what its contracts bind at", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		const { source } = await gitRepository("needs", await needs(), temp);
		t = await testServer({}, context);
		await install(await sourcesOf(t), source);
		assert.deepEqual(await asked(t), PINNED);
		assert.equal(await linkOf(t), join(t.dataDir, "pi-roam-packages", "1.12.0"));
		registry.down();
		t = await t.restart(context);
		assert.deepEqual(await asked(t), PINNED);
		assert.deepEqual(registry.asked, [PI_ROAM("1.12.0")]);
	});

	it("from npm, its package gone at a start without a network: it says so, all else runs; Retry has it again", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		await registry.publish(await needs());
		const other = await temp();
		await write(other, plugin("acme.other"));
		t = await testServer({}, context);
		let sources = await sourcesOf(t);
		await install(sources, "npm:acme-needs");
		await install(sources, other);
		assert.deepEqual(await asked(t), PINNED);
		// As after an update from a Pi Roam that linked none, without a network.
		await rm(join(t.dataDir, "pi-roam-packages"), { recursive: true });
		registry.down();
		t = await t.restart(context);
		const said =
			/^npm:acme-needs doesn't run: Pi Roam 1\.12\.0, which it was written for, can't be had from npm \([^()]*ECONNREFUSED [\d.:]+\)\. Pi tries again by itself$/;
		sources = await sourcesOf(t);
		const [found] = (await listing(sources)).sources.filter(({ source }) => source === "npm:acme-needs");
		assert.ok(found?.state.kind === "failed");
		assert.match(found.state.why, said);
		const { plugins } = (await t.host.registry(ServerRuntime, context)).value;
		const row = plugins.rows().all.find(({ manifest }) => manifest?.name === "acme.needs");
		assert.equal(row?.verdict.kind, "chosen");
		registry.up();
		const staged = await sources.stage(found.request, undefined, context);
		assert.ok(staged.kind === "staged", JSON.stringify(staged));
		const again = { kind: "follow", source: found.source, staged, revision: found.revision } as const;
		const { changes } = await sources.submit([again], context);
		assert.equal(changes[0]?.outcome.kind, "retried");
		assert.deepEqual(await asked(t), PINNED);
		await listing(sources, (list) => list.sources.every(({ state }) => state.kind === "ready"));
	});

	it("is not installed while the version it pins can't be had, and its row says why", async () => {
		registry = await npmRegistry([], temp);
		registry.announce("1.12.0");
		const { source } = await gitRepository("unheard-of", await needs(), temp);
		t = await testServer({}, context);
		const sources = await sourcesOf(t);
		const staged = await sources.stageInstall(source, context);
		assert.ok(staged.kind === "install", JSON.stringify(staged));
		const { changes } = await sources.install(staged, [], context);
		assert.ok(changes[0]?.outcome.kind === "failed");
		assert.match(
			changes[0].outcome.why,
			/^git:git\.test\/acme\/unheard-of: installing the dependencies of acme\.needs failed: Pi Roam 1\.12\.0, which it was written for, can't be had from npm \(Not Found - GET /,
		);
		assert.deepEqual((await listing(sources)).sources, []);
	});
});

describe("a plugin in a folder", () => {
	it("has what its author installed, else today's contracts, and nothing is written into it", async () => {
		await haveReleased("1.12.0");
		const folder = join(await temp(), "needs");
		await write(folder, await needs());
		t = await testServer({}, context);
		await install(await sourcesOf(t), folder);
		const client = await t.client(await owner(t, context), context);
		assert.match(await (await client.get(Needs, {}, context)).asked({}, context), /^2 /);
		assert.equal(await lstat(join(folder, "node_modules")).catch(() => "none"), "none");
		await mkdir(join(folder, "node_modules", "@earendil-works"), { recursive: true });
		await symlink(join(RELEASED, "1.12.0"), join(folder, "node_modules", "@earendil-works", "pi-roam"), "junction");
		t = await t.restart(context);
		assert.deepEqual(await asked(t), PINNED);
	});
});

describe("the version a package is linked to", () => {
	const pinned = (dev: Record<string, string>, peer: Record<string, string> = {}) =>
		JSON.stringify({ devDependencies: dev, peerDependencies: peer });
	const ROAM = "@earendil-works/pi-roam";

	/** The links made in a copy of `files` by a Pi Roam 1.13.0, each package's folder with its version. */
	async function linked(files: Readonly<Record<string, string>>): Promise<Record<string, string>> {
		const root = await temp();
		const store = await temp();
		await write(root, files);
		const packages = new ContractPackages(store, "1.13.0", nodeNpm());
		const versions = await packages.link(root);
		const links: Record<string, string> = {};
		for (const path of await readdir(root, { recursive: true })) {
			if (!path.endsWith(join("@earendil-works", "pi-roam")) || !(await lstat(join(root, path))).isSymbolicLink())
				continue;
			links[path.slice(0, -join("node_modules", ROAM).length).replaceAll("\\", "/")] = (
				await readlink(join(root, path))
			).slice(store.length + 1);
		}
		assert.deepEqual([...versions].sort(), [...new Set(Object.values(links))].sort());
		// Made again, nothing changes.
		assert.deepEqual(await packages.link(root), versions);
		return links;
	}

	it("is its exact pin, else its lockfile's, else the lowest of its ranges, never one before 1.12.0", async () => {
		const lock = JSON.stringify({ packages: { [`node_modules/${ROAM}`]: { version: "1.12.4" } } });
		const cases: readonly (readonly [string, Record<string, string>, Record<string, string>])[] = [
			["an exact pin", { "package.json": pinned({ [ROAM]: "1.12.3" }, { [ROAM]: "^1.12.0" }) }, { "": "1.12.3" }],
			[
				"a range, a lockfile",
				{ "package.json": pinned({ [ROAM]: "^1.12.1" }), "package-lock.json": lock },
				{ "": "1.12.4" },
			],
			["a range alone", { "package.json": pinned({ [ROAM]: "^1.12.1" }, { [ROAM]: ">=1.12.0" }) }, { "": "1.12.1" }],
			["a peer range alone", { "package.json": pinned({}, { [ROAM]: ">=1.12.2 <2" }) }, { "": "1.12.2" }],
			["an older pin", { "package.json": pinned({ [ROAM]: "1.11.0" }) }, { "": "1.12.0" }],
			["any", { "package.json": pinned({}, { [ROAM]: "*" }) }, { "": "1.12.0" }],
			["a newer one than runs", { "package.json": pinned({ [ROAM]: "1.14.0" }) }, {}],
			["none", { "package.json": pinned({ typescript: "5.0.0" }) }, {}],
		];
		for (const [what, files, links] of cases) assert.deepEqual(await linked(files), links, what);
	});

	it("is each package's own, where the one above has another; what npm put there stays", async () => {
		const links = await linked({
			"package.json": pinned({ [ROAM]: "1.12.0" }),
			"plugins/a/package.json": pinned({}, { [ROAM]: "^1.12.0" }),
			"plugins/b/package.json": pinned({ [ROAM]: "1.12.5" }),
			"node_modules/same/package.json": pinned({ [ROAM]: "1.12.0" }),
			"node_modules/@acme/other/package.json": pinned({ [ROAM]: "1.12.6" }),
			"node_modules/plain/package.json": "{}",
			"node_modules/npms/package.json": pinned({ [ROAM]: "1.12.7" }),
			[`node_modules/npms/node_modules/${ROAM}/package.json`]: JSON.stringify({ version: "1.12.7" }),
		});
		assert.deepEqual(links, { "": "1.12.0", "plugins/b/": "1.12.5", "node_modules/@acme/other/": "1.12.6" });
	});
});
