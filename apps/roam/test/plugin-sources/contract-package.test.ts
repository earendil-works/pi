// A plugin gets the built-in plugins' contracts of the Pi Roam it was written for (`src/plugin-sources/contract-package.ts`):
// what its own `node_modules` have, else the version its `package.json` names, which Pi fetches from npm once into a
// folder of its own. One rule for a plugin from git, from npm and in a folder; nothing is written into any. Without the
// package a plugin doesn't run, says what it lacks, and runs once the package is there. Git through `file://`, npm from
// a registry of the test's own.

import assert from "node:assert/strict";
import { mkdir, readdir, readFile, rm, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PluginRowKey, sleep, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type PluginSources, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { nodeNpm } from "../../src/plugin-sources/commands.ts";
import {
	ContractPackages,
	type PluginAt,
	withoutPiRoam,
	writtenFor,
} from "../../src/plugin-sources/contract-package.ts";
import { Needs } from "../plugins-by-release/1.12.0/needs/contract.ts";
import { RELEASED } from "../released-package.ts";
import { type NpmRegistry, npmRegistry, PI_ROAM } from "./npm-registry.ts";
import { folders, gitRepository, listing, plugin, sourcesOf, write } from "./sources-server.ts";

const ROAM = "@earendil-works/pi-roam";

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

/** A server giving each plugin the contracts it was written for, as a person's Pi does. */
const pi = () => testServer({ writtenFor: true }, context);

/** Installs `source` into `sources`; why not, where it isn't. */
async function install(sources: PluginSources, source: string): Promise<string | undefined> {
	const staged = await sources.stageInstall(source, context);
	assert.ok(staged.kind === "install", JSON.stringify(staged));
	const { changes } = await sources.install(staged, [], context);
	const [change, ...more] = changes;
	assert.deepEqual(more, []);
	return change?.outcome.kind === "failed" ? change.outcome.why : undefined;
}

/** A `package.json` that develops with `dev` and runs on `peer`. */
const pinned = (dev: Record<string, string>, peer: Record<string, string> = {}) =>
	JSON.stringify({ devDependencies: dev, peerDependencies: peer });

/** A Pi Roam 1.13.0 that runs, none of whose files a case reads. */
const RUNNING = { version: "1.13.0", dir: "/pi-roam-1.13.0", shipped: true };

/** What fails of `acme.needs` on `server` now: its build's errors. */
async function failing(server: TestServer): Promise<readonly string[]> {
	const { plugins } = (await server.host.registry(ServerRuntime, context)).value;
	const attached = await plugins.failures({ advance: () => {}, end: () => {} }, context);
	attached?.detach();
	// The failures as `ServerRuntime` follows them.
	const hosts = attached!.value as readonly { readonly failed: readonly { readonly lines: readonly string[] }[] }[];
	return hosts.flatMap(({ failed }) => failed.flatMap(({ lines }) => lines));
}

describe("a plugin Pi fetched", () => {
	it("from git: its version is fetched once, before the install is answered; the plugin is left as it was", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		const { source } = await gitRepository("needs", await needs(), temp);
		t = await pi();
		assert.equal(await install(await sourcesOf(t), source), undefined);
		assert.deepEqual(await asked(t), PINNED);
		const copies = join(t.dataDir, "plugin-copies");
		const [copy] = await readdir(copies);
		const files = (await readdir(join(copies, copy!, "package"))).filter((name) => name !== "node_modules");
		assert.deepEqual(files.sort(), Object.keys(await needs()).sort());
		registry.down();
		t = await t.restart(context);
		assert.deepEqual(await asked(t), PINNED);
		assert.deepEqual(registry.asked, [PI_ROAM("1.12.0")]);
	});

	it("from npm, its version gone at a start without a network: it says so, all else runs; checked again, it runs", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		await registry.publish(await needs());
		const other = await temp();
		await write(other, plugin("acme.other"));
		t = await pi();
		const sources = await sourcesOf(t);
		assert.equal(await install(sources, "npm:acme-needs"), undefined);
		assert.equal(await install(sources, other), undefined);
		assert.deepEqual(await asked(t), PINNED);
		// As after an update from a Pi Roam that fetched none, without a network.
		await rm(join(t.dataDir, "pi-roam-packages"), { recursive: true });
		registry.down();
		t = await t.restart(context);
		const lines = (await failing(t)).filter((line) => !line.endsWith("failed to build:"));
		assert.ok(lines.length > 0);
		// Each import that lacks it says why; nothing else fails, `acme.other` among the rest.
		for (const line of lines)
			assert.match(
				line,
				/^server\.ts:\d+:\d+: "@earendil-works\/pi-roam\/v1\/[\w/-]+": Pi Roam 1\.12\.0, which it was written for, can't be had from npm \([^()]*ECONNREFUSED [\d.:]+\)$/,
			);
		registry.up();
		const { plugins } = (await t.host.registry(ServerRuntime, context)).value;
		const row = plugins.rows().all.find(({ manifest }) => manifest?.name === "acme.needs")!;
		const key: PluginRowKey = { plugin: row.plugin, root: row.root };
		// At once: no failure of a moment ago is taken for an answer after a second.
		for (let failed = true; failed; failed = (await failing(t)).length > 0) {
			await sleep(200, context);
			await plugins.recheck(key, context);
		}
		assert.deepEqual(await asked(t), PINNED);
	});

	it("is not installed while its version can't be had, with why", async () => {
		registry = await npmRegistry([], temp);
		registry.announce("1.12.0");
		const { source } = await gitRepository("unheard-of", await needs(), temp);
		t = await pi();
		const sources = await sourcesOf(t);
		assert.match(
			(await install(sources, source))!,
			/^git:git\.test\/acme\/unheard-of: installing the dependencies of acme\.needs failed: Pi Roam 1\.12\.0, which it was written for, can't be had from npm \(Not Found - GET /,
		);
		assert.deepEqual((await listing(sources)).sources, []);
	});

	it("written for a Pi Roam npm never had gets 1.12.0's", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		const pinned = await needs((pkg) => Object.assign(pkg, { devDependencies: { [ROAM]: "1.10.0" } }));
		const { source } = await gitRepository("early", pinned, temp);
		t = await pi();
		assert.equal(await install(await sourcesOf(t), source), undefined);
		assert.deepEqual(await asked(t), PINNED);
	});
});

describe("a plugin in a folder", () => {
	it("has what its author installed, else the version it names, fetched; nothing is written into it", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		const folder = join(await temp(), "needs");
		await write(folder, await needs());
		t = await pi();
		assert.equal(await install(await sourcesOf(t), folder), undefined);
		assert.deepEqual(await asked(t), PINNED);
		assert.deepEqual(registry.asked, [PI_ROAM("1.12.0")]);
		assert.deepEqual((await readdir(folder)).sort(), Object.keys(await needs()).sort());
		const said = async () => {
			const { plugins } = (await t!.host.registry(ServerRuntime, context)).value;
			return plugins.writtenFor(plugins.rows().all.find(({ manifest }) => manifest?.name === "acme.needs")!);
		};
		assert.deepEqual(await said(), { version: "1.12.0", by: "package.json", names: null });
		// Its author's `npm install`: the package in its `node_modules`, whatever Pi has.
		await mkdir(join(folder, "node_modules", "@earendil-works"), { recursive: true });
		await symlink(join(RELEASED, "1.12.0"), join(folder, "node_modules", ROAM), "junction");
		await rm(join(t.dataDir, "pi-roam-packages"), { recursive: true });
		registry.down();
		t = await t.restart(context);
		assert.deepEqual(await asked(t), PINNED);
		assert.deepEqual(await failing(t), []);
		assert.deepEqual(await said(), { version: "1.12.0", by: "node_modules", names: null });
		// Raised, and not installed yet: its author is told.
		await write(folder, await needs((pkg) => Object.assign(pkg, { devDependencies: { [ROAM]: "1.13.0" } })));
		assert.deepEqual(await said(), { version: "1.12.0", by: "node_modules", names: "1.13.0" });
	});
});

describe("the version a package was written for", () => {
	it("is its exact pin, else its lockfile's, else the lowest of its ranges, never one before 1.12.0", async () => {
		const lock = JSON.stringify({ packages: { [`node_modules/${ROAM}`]: { version: "1.12.4" } } });
		const cases: readonly (readonly [string, Record<string, string>, string, string, string?])[] = [
			[
				"an exact pin",
				{ "package.json": pinned({ [ROAM]: "1.12.3" }, { [ROAM]: "^1.12.0" }) },
				"1.12.3",
				"package.json",
			],
			[
				"a range, a lockfile",
				{ "package.json": pinned({ [ROAM]: "^1.12.1" }), "package-lock.json": lock },
				"1.12.4",
				"lockfile",
			],
			[
				"a range alone",
				{ "package.json": pinned({ [ROAM]: "^1.12.1" }, { [ROAM]: ">=1.12.0" }) },
				"1.12.1",
				"package.json",
			],
			["a peer range alone", { "package.json": pinned({}, { [ROAM]: ">=1.12.2 <2" }) }, "1.12.2", "package.json"],
			["an older pin", { "package.json": pinned({ [ROAM]: "1.11.0" }) }, "1.12.0", "package.json", "1.11.0"],
			["any", { "package.json": pinned({}, { [ROAM]: "*" }) }, "1.12.0", "package.json"],
			["a range of nothing", { "package.json": pinned({ [ROAM]: ">=1.13.0 <1.12.0" }) }, "1.12.0", "none"],
			["none", { "package.json": pinned({ typescript: "5.0.0" }) }, "1.12.0", "none"],
			["no package.json", { "plugin.json": "{}" }, "1.12.0", "none"],
		];
		for (const [what, files, version, by, names = null] of cases) {
			const root = await temp();
			await write(root, files);
			assert.deepEqual(await writtenFor(root, root), { version, by, names }, what);
		}
	});

	it("is each package's own, else that of what it is installed for; what npm put there stands, from 1.12.0 on", async () => {
		const root = join(await temp(), "mine");
		await write(root, {
			"package.json": pinned({ [ROAM]: "1.12.1" }),
			"plugins/a/package.json": pinned({}, { [ROAM]: "^1.12.0" }),
			"plugins/a/src/server.ts":
				'import "../../../shared/plugins.ts";\nimport other from "@acme/other";\nimport "plain";\nimport "npms";\nimport early from "early/x";',
			"shared/plugins.ts": 'export {\n\tControlPlugins,\n} from "@earendil-works/pi-roam/v1/control";',
			"plugins/b/package.json": pinned({ [ROAM]: "1.12.5" }),
			"plugins/b/web.tsx":
				'import {\n\tButton,\n} from "@earendil-works/pi-roam/v1/web/kit";\nimport "@earendil-works/pi-roam/v1/web";',
			"node_modules/@acme/other/package.json": pinned({ [ROAM]: "1.12.6" }),
			"node_modules/@acme/other/dist/contract.js": 'export * from "@earendil-works/pi-roam/v1/web/chrome";',
			"node_modules/plain/lib/index.js": "",
			"node_modules/plain/package.json": "{}",
			"node_modules/npms/package.json": pinned({ [ROAM]: "1.12.7" }),
			[`node_modules/npms/node_modules/${ROAM}/package.json`]: JSON.stringify({ version: "1.12.7" }),
			"node_modules/npms/index.js": 'import "@earendil-works/pi-roam/v1/mcp";',
			"node_modules/early/package.json": pinned({ [ROAM]: "1.11.0" }),
			"node_modules/early/index.js": 'import "@earendil-works/pi-roam/v1/mcp";',
			[`node_modules/early/node_modules/${ROAM}/package.json`]: JSON.stringify({ version: "1.11.0" }),
		});
		const version = async (at: string) => (await writtenFor(join(root, at), root)).version;
		assert.equal(await version("plugins/a/src"), "1.12.1");
		assert.equal(await version("plugins/b"), "1.12.5");
		assert.equal(await version("node_modules/@acme/other"), "1.12.6");
		assert.equal(await version("node_modules/plain/lib"), "1.12.1");
		const packages = new ContractPackages({ running: RUNNING, store: await temp(), npm: undefined });
		// Another plugin of the same root, which a contract of this one is made from.
		const beside = join(dirname(root), "beside");
		await write(beside, {
			"package.json": pinned({ [ROAM]: "1.12.8" }),
			"contract.ts": 'export { Files } from "@earendil-works/pi-roam/v1/files";',
		});
		await write(root, { "plugins/a/src/more.ts": `import "../../../../beside/contract.js";` });
		const plugins: PluginAt[] = [
			{ facets: { server: join(root, "plugins/a/src/server.ts") }, repo: root, root: dirname(root) },
			{ facets: { web: join(root, "plugins/b/web.tsx") }, repo: root, root: dirname(root) },
			{ facets: { worker: join(root, "plugins/a/src/more.ts") }, repo: root, root: dirname(root) },
		];
		// Of what its files reach that imports a contract: `plugins/b` needs the running Pi's own modules alone, and the
		// file shared by the repository has what the repository names.
		assert.deepEqual([...(await packages.neededBy(plugins))].sort(), ["1.12.0", "1.12.1", "1.12.6", "1.12.8"]);
	});
});

describe("the packages", () => {
	it("never one above the running Pi Roam, whose own package serves for its version", async () => {
		const packages = new ContractPackages({ running: RUNNING, store: await temp(), npm: undefined });
		const checkout = new ContractPackages({
			running: { ...RUNNING, shipped: false },
			store: await temp(),
			npm: undefined,
		});
		const written = async (version: string, installed?: string) => {
			const repo = await temp();
			await write(repo, {
				"package.json": pinned({ [ROAM]: version }, { [ROAM]: "^1.12.0" }),
				"server.ts": 'import "@earendil-works/pi-roam/v1/control";',
				...(installed === undefined
					? {}
					: { [`node_modules/${ROAM}/package.json`]: JSON.stringify({ version: installed }) }),
			});
			const asked = {
				from: repo,
				repository: repo,
				installed:
					installed === undefined ? undefined : { dir: join(repo, "node_modules", ROAM), version: installed },
			};
			const plugins = [{ facets: { server: join(repo, "server.ts") }, repo, root: dirname(repo) }];
			return {
				answer: await packages.packageFor(asked),
				needed: [...(await packages.neededBy(plugins))],
				shown: await packages.shown(repo, repo),
				checkout: [...(await checkout.neededBy(plugins))],
			};
		};
		const running = { kind: "found", dir: RUNNING.dir };
		const newer = { version: "1.13.0", by: "running", names: "1.14.0" };
		assert.deepEqual(await written("1.14.0"), { answer: running, needed: [], shown: newer, checkout: [] });
		assert.deepEqual(await written("1.14.0", "1.14.0"), { answer: running, needed: [], shown: newer, checkout: [] });
		const same = { version: "1.13.0", by: "package.json", names: null };
		// A checkout's files have moved on since the version it says: npm's are what the plugin was written for.
		assert.deepEqual(await written("1.13.0"), { answer: running, needed: [], shown: same, checkout: ["1.13.0"] });
		const older = await written("1.12.3");
		assert.equal(older.answer.kind, "missing");
		assert.deepEqual([older.needed, older.checkout], [["1.12.3"], ["1.12.3"]]);
	});

	it("a version a build lacked is fetched once it can be, and the repository that lacked it is told", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		registry.down();
		const store = await temp();
		const packages = new ContractPackages({ running: RUNNING, store, npm: nodeNpm(), againMs: 50 });
		const repository = await temp();
		const question = { from: repository, repository, installed: undefined };
		const here = Promise.withResolvers<ReadonlySet<string>>();
		const ended = new AbortController();
		const keeping = packages.keepFetching(
			async (repositories) => here.resolve(repositories),
			withAbortSignal(ended.signal, context),
		);
		assert.equal((await packages.packageFor(question)).kind, "missing");
		registry.up();
		assert.deepEqual([...(await here.promise)], [repository]);
		assert.deepEqual(await packages.packageFor(question), { kind: "found", dir: join(store, "1.12.0") });
		ended.abort();
		await assert.rejects(keeping);
	});

	it("builds lacking one version at once share its fetch and its failure, and each repository is told", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		registry.down();
		const store = await temp();
		const packages = new ContractPackages({ running: RUNNING, store, npm: nodeNpm(), againMs: 50 });
		const repositories = [await temp(), await temp(), await temp()];
		const ask = (repository: string) => packages.packageFor({ from: repository, repository, installed: undefined });
		const answers = await Promise.all(repositories.map(ask));
		const [first] = answers;
		assert.ok(first?.kind === "missing");
		for (const answer of answers) assert.deepEqual(answer, first);
		registry.up();
		assert.deepEqual(await ask(repositories[0]!), first, "no build waits for the network again by itself");
		packages.askAgain();
		assert.equal((await ask(repositories[0]!)).kind, "found", "a person asked");
		const told = Promise.withResolvers<ReadonlySet<string>>();
		const ended = new AbortController();
		const keeping = packages.keepFetching(async (each) => told.resolve(each), withAbortSignal(ended.signal, context));
		assert.deepEqual([...(await told.promise)].sort(), [...repositories].sort());
		ended.abort();
		await assert.rejects(keeping);
	});

	it("a folder it can't write is a reason as any other, no failed build of everything", async () => {
		registry = await npmRegistry(["1.12.0"], temp);
		const dir = await temp();
		// A file where the folder should be: what a full or read-only disk does, on every system.
		await write(dir, { packages: "" });
		const packages = new ContractPackages({ running: RUNNING, store: join(dir, "packages"), npm: nodeNpm() });
		const answer = await packages.packageFor({ from: dir, repository: dir, installed: undefined });
		assert.ok(answer.kind === "missing");
		assert.match(answer.why, /^Pi Roam 1\.12\.0, which it was written for, can't be had from npm \(E\w+: /);
	});

	it("npm runs on a copy without Pi Roam in it, and leaves the author's files as they were", async () => {
		const root = await temp();
		const files = {
			"package.json": JSON.stringify({ name: "a", devDependencies: { [ROAM]: "1.10.0", typescript: "5.0.0" } }),
			"plugins/b/package.json": JSON.stringify({ name: "b", devDependencies: { [ROAM]: "1.10.0" } }),
		};
		await write(root, files);
		const seen = await withoutPiRoam(root, async () => {
			await write(root, { "package-lock.json": "{}" });
			return Promise.all(
				Object.keys(files).map(async (file) => JSON.parse(await readFile(join(root, file), "utf8"))),
			);
		});
		assert.deepEqual(
			seen.map(({ devDependencies }) => devDependencies),
			[{ typescript: "5.0.0" }, {}],
		);
		assert.deepEqual((await readdir(root)).sort(), ["package.json", "plugins"]);
		for (const [file, text] of Object.entries(files)) assert.equal(await readFile(join(root, file), "utf8"), text);
	});
});
