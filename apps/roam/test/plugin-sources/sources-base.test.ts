// The base's plugin sources (`src/plugin-sources/plugin-sources.ts`, `SourcesBase`) on a stand-in binding over a real
// server's store and `pi.json`: what a test can't reach through a running server's own sources, such as a staging that
// waits inside its fetch while the startup commit and its sweep run, or `pi.json` changing at a chosen step: a staging
// is judged against the list as it began, every commit (an app's only, the startup commit's too) is fenced by the
// generation it was judged on, a startup plan `pi.json` overtook is made again, and an install the store won't let take
// back stands. Each case its own server and folders.

import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import fs, { readdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join } from "node:path";
import { after, afterEach, describe, it, mock } from "node:test";
import { type ChangeAnswer, type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PublishChange, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { KINDS } from "../../src/app.ts";
import { PluginChanges } from "../../src/plugin-changes.ts";
import { pluginRows } from "../../src/plugin-rows.ts";
import { nodeNpm } from "../../src/plugin-sources/commands.ts";
import { ContractPackages } from "../../src/plugin-sources/contract-package.ts";
import { SourcesBase, type SourcesOptions, type SourcesStore } from "../../src/plugin-sources/plugin-sources.ts";
import { PluginStateStore, type SelectionStoreRead } from "../../src/selection-store.ts";
import { npmRegistry } from "./npm-registry.ts";
import { folders, gitRepository, listing, plugin, serveSources, staged, write } from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

/** What a stand-in is made with: its options, the records and the app's sources its start reads, and its store as the test wraps it. */
type StandInOptions = {
	readonly options?: Partial<SourcesOptions>;
	readonly records?: SelectionStoreRead["records"];
	readonly app?: SelectionStoreRead["sources"];
	readonly store?: (store: SourcesStore) => SourcesStore;
	/** Runs each time the stand-in reads the plugins found (a staging begins: its context lists their folders). */
	readonly onStaging?: () => void;
	/** Runs between the start's steps before discovery and the binding (the startup commit's wait). */
	readonly beforeBind?: (sources: SourcesBase) => Promise<void>;
	/** The change queue the stand-in's changes take (none: each publishes at once, no rollout). */
	readonly changes?: PluginChanges;
};

/**
 * A `SourcesBase` of its own (its root and copies in a new folder) over `server`'s store and `pi.json` (a new server
 * when none is given), prepared and bound: its changes publish at once (no queue, no rollout).
 */
async function standIn(made: StandInOptions = {}, given?: TestServer) {
	const server = given ?? (await serveSources()).server;
	t = server;
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	const config = runtime.config;
	const served = await server.host.get(PluginStateStore, {}, context);
	const store = made.store?.(served) ?? served;
	const base = await temp();
	const sources = new SourcesBase({
		config,
		home: base,
		root: join(base, "links"),
		copies: join(base, "copies"),
		version: "1.0.0",
		kinds: Object.keys(KINDS),
		hostPackages: new Set(),
		npm: undefined,
		contracts: new ContractPackages(join(base, "pi-roam-packages"), "1.0.0", undefined),
		policy: { admin: [], admits: () => true },
		roots: [],
		piFile: join(server.dataDir, "pi.json"),
		log: () => {},
		step: () => {},
		...made.options,
	});
	// No device policy source here: nothing linked provisionally, nothing for the candidate check to judge.
	const check = async () => ({ refused: new Map<string, string>(), required: [] });
	await sources.prepare(
		{ switches: new Map(), sources: made.app ?? [], records: made.records ?? [] },
		config.piConfig,
		check,
		context,
	);
	await made.beforeBind?.(sources);
	await sources.bind(
		{
			store,
			change: async (change, ctx) => {
				if (made.changes !== undefined) return made.changes.change(change, ctx);
				const { outcomes } = await change.publish(ctx);
				return { kind: "delivered", sources: [...outcomes], switched: [], record: null };
			},
			rows: () => runtime.plugins.rows(),
			discovered: async () => ({ rows: runtime.plugins.rows().all, candidates: [] }),
			switches: () => (_name, byDefault) => ({ kind: "free", on: byDefault === "on", from: "default" }),
			plugins: () => {
				made.onStaging?.();
				return [];
			},
			candidates: () => [],
			required: () => [],
			marks: async () => undefined,
		},
		context,
	);
	return { server, sources, base, config, store: served };
}

/** Writes `pi.json` of `server` listing `sources` and waits until the config read it. */
async function listInFile(server: TestServer, sources: readonly string[], more: Record<string, unknown> = {}) {
	const config = (await server.host.registry(ServerRuntime, context)).value.config;
	await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { sources, ...more } }));
	await config.reconcile(context);
}

describe("a Pi Roam package a plugin was written for", () => {
	it("is fetched after a start that couldn't have it, and its plugin rolled out then", async () => {
		const registry = await npmRegistry(["1.12.0"], temp);
		after(() => registry.close());
		const pinned = { devDependencies: { "@earendil-works/pi-roam": "1.12.0" } };
		const files = { ...plugin("acme.pinned"), "package.json": JSON.stringify(pinned) };
		const { source } = await gitRepository("pinned", files, temp);
		const base = await temp();
		const packages = join(base, "pi-roam-packages");
		const options = (): Partial<SourcesOptions> => ({
			version: "1.12.0",
			root: join(base, "links"),
			copies: join(base, "copies"),
			npm: nodeNpm(),
			contracts: new ContractPackages(packages, "1.12.0", nodeNpm()),
			contractsAgainMs: 100,
		});
		const first = await standIn({ options: options() });
		await first.sources.startupChange().publish(context);
		const added = staged(await first.sources.stage(source, undefined, context));
		await first.sources.submit([{ kind: "add", staged: added, turnOn: [] }], context);
		const { app, records } = await first.store.readSources({}, context);
		await rm(packages, { recursive: true });
		registry.down();
		const rolledOut = Promise.withResolvers<readonly string[]>();
		const changes = {
			change: async (change: PublishChange, ctx: Context) =>
				rolledOut.resolve((await change.publish(ctx)).published),
		};
		const second = await standIn(
			{ options: options(), app, records, changes: changes as unknown as PluginChanges },
			first.server,
		);
		await second.sources.startupChange().publish(context);
		const [lacking] = (await listing(second.sources)).sources;
		assert.ok(lacking?.state.kind === "failed" && lacking.state.why.includes("Pi tries again by itself"));
		registry.up();
		assert.deepEqual(await rolledOut.promise, [added.link]);
		assert.equal((await listing(second.sources)).sources[0]?.state.kind, "ready");
		assert.ok(existsSync(join(packages, "1.12.0", "package.json")));
	});
});

describe("the sweep and staging", () => {
	it("a copy is kept from the start's sweep from the moment its folder is made", async () => {
		const scripts = await temp();
		const fetching = join(scripts, "fetching");
		const resume = join(scripts, "resume");
		// A stand-in npm whose pack says it began, then fails once the test lets it.
		const packer = join(scripts, "npm.mjs");
		await writeFile(
			packer,
			[
				'import { existsSync, writeFileSync } from "node:fs";',
				`writeFileSync(${JSON.stringify(fetching)}, "");`,
				`const wait = setInterval(() => { if (existsSync(${JSON.stringify(resume)})) { clearInterval(wait); process.exit(1); } }, 10);`,
			].join("\n"),
		);
		const { sources, base } = await standIn({ options: { npm: [process.execPath, packer] } });
		const work = sources.stage("npm:acme@1.2.3", undefined, context);
		try {
			while ((await readFile(fetching).catch(() => undefined)) === undefined)
				await new Promise((resolve) => setImmediate(resolve));
			const copies = await readdir(join(base, "copies"));
			assert.equal(copies.length, 1);
			await sources.startupChange().publish(context);
			assert.deepEqual(await readdir(join(base, "copies")), copies, "the staging's copy survives the sweep");
		} finally {
			await writeFile(resume, "");
			await work;
		}
		assert.deepEqual(await readdir(join(base, "copies")), [], "the failed staging removed its copy");
	});
});

describe("the pi.json fence", () => {
	it("a staging is judged against the list as it began, not as its fetch ended", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.race"));
		const { server } = await serveSources();
		t = server;
		await listInFile(server, [folder]);
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const original = config.piConfig.generation;
		let reread: Promise<void> | undefined;
		const { sources } = await standIn(
			{
				// pi.json changes as the staging reads the running Pi, once it began.
				onStaging: () => {
					writeFileSync(
						join(server.dataDir, "pi.json"),
						JSON.stringify({ plugins: { sources: [folder], updateChecks: false } }),
					);
					reread = config.reconcile(context);
				},
			},
			server,
		);
		const first = staged(await sources.stage(folder, undefined, context));
		await reread;
		assert.notEqual(config.piConfig.generation, original);
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: 0, staged: first }],
			context,
		);
		assert.deepEqual([first.against.generation, result.changes[0]?.outcome.kind], [original, "refused"]);
	});

	it("an app's own change is fenced too: pi.json listing the source before the commit refuses it", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.race"));
		const { server } = await serveSources();
		const { sources, store } = await standIn(
			{
				// pi.json lists the source between the checks and the commit.
				store: (store) => ({
					readSources: (args, ctx) => store.readSources(args, ctx),
					publishSources: async (publication, ctx) => {
						await listInFile(server, [folder]);
						return store.publishSources(publication, ctx);
					},
				}),
			},
			server,
		);
		const first = staged(await sources.stage(folder, undefined, context));
		const result = await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		assert.deepEqual(
			[result.changes[0]?.outcome.kind, (await store.readSources({}, context)).app.length],
			["refused", 0],
			"the app's change is refused, nothing written",
		);
	});

	it("a startup plan pi.json overtook is made again: a source the file lists again keeps its record", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const { server, sources: real } = await serveSources();
		t = server;
		await listInFile(server, [folder]);
		const first = staged(await real.stage(folder, undefined, context));
		await real.submit([{ kind: "follow", source: first.source, revision: 0, staged: first }], context);
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const store = await server.host.get(PluginStateStore, {}, context);
		const { records } = await store.readSources({}, context);
		assert.equal(records.length, 1);
		// The stand-in's start reads pi.json without the entry (its plan deletes the record), then the file lists it again.
		await unlink(join(server.dataDir, "pi.json"));
		await config.reconcile(context);
		const { sources } = await standIn({ records, beforeBind: () => listInFile(server, [folder]) }, server);
		const published = await sources.startupChange().publish(context);
		assert.deepEqual(
			(await store.readSources({}, context)).records.map((record) => record.source),
			[first.source],
		);
		assert.deepEqual(published.published, [first.link], "its link made again, owed");
	});
});

describe("the startup change", () => {
	it("a plan made again at its turn owes each changed link under its source", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const { server, sources: real } = await serveSources();
		t = server;
		await listInFile(server, [folder]);
		const first = staged(await real.stage(folder, undefined, context));
		await real.submit([{ kind: "follow", source: first.source, revision: 0, staged: first }], context);
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const store = await server.host.get(PluginStateStore, {}, context);
		const { records } = await store.readSources({}, context);
		// The stand-in's start reads pi.json without the entry; the file lists it again before the startup turn.
		await unlink(join(server.dataDir, "pi.json"));
		await config.reconcile(context);
		const changes = new PluginChanges(context);
		let pending: Promise<ChangeAnswer> | undefined;
		await standIn(
			{
				records,
				changes,
				beforeBind: async (sources) => {
					pending = changes.change(sources.startupChange(), context);
					await listInFile(server, [folder]);
				},
			},
			server,
		);
		// A rollout that delivers nothing: what the turn published stays owed.
		changes.bind({
			applying: {
				apply: async () => {
					throw new Error("not delivered");
				},
				applyOnly: async () => {
					throw new Error("not delivered");
				},
			},
			applied: { value: { kinds: {} } },
			// No plugin is listed, and nothing switches: a source change reads neither.
			rows: () =>
				pluginRows(
					{ discovery: { plugins: [], shadowed: [], problems: [] }, verdicts: [], rows: [], locations: new Map() },
					{ kinds: {} },
				),
			selection: {
				inputs: { denied: new Map(), file: { off: new Map(), on: new Map() }, switches: new Map() },
				switched: () => {},
				filed: () => {},
			},
			write: async () => {},
		});
		assert.equal((await pending)?.kind, "owed");
		assert.deepEqual(
			changes.owed.value.repositories,
			[{ repository: first.link, source: first.source }],
			"owed under its source",
		);
	});
});

describe("a copy that can't be deleted", () => {
	// Astra 9, ERNDL-2015: its error went to a caller nobody waits for, or replaced why the copy goes.
	it("is told to the log and left to the next start: a discard doesn't reject, a refusal keeps its words", async () => {
		const good = await gitRepository("busy-good", plugin("ana.busy"), temp);
		const empty = await gitRepository("busy-empty", { "README.md": "# Nothing\n" }, temp);
		const lines: string[] = [];
		const { sources, base } = await standIn({ options: { log: (line) => void lines.push(line) } });
		const first = staged(await sources.stage(good.source, undefined, context));
		const real = fs.rm;
		mock.method(fs, "rm", async (path: string, options: object) => {
			// Every copy's folder; what a staging removes inside it goes.
			if (dirname(path) === join(base, "copies")) throw new Error("EBUSY");
			return real(path, options);
		});
		syncBuiltinESMExports();
		try {
			await sources.discard(first, context);
			const refused = await sources.stage(empty.source, undefined, context);
			assert.match(refused.kind === "refused" ? refused.why : refused.kind, /no plugin found/);
		} finally {
			mock.restoreAll();
			syncBuiltinESMExports();
		}
		assert.equal(lines.filter((line) => /left for the next start: EBUSY/.test(line)).length, 2);
		await sources.startupChange().publish(context);
		assert.deepEqual(await readdir(join(base, "copies")), []);
	});
});

describe("an install that can't be taken back", () => {
	/** ana.polls bringing `votes`, whose link can't be made, installed over a store refusing publication `refused`. */
	async function installed(name: string, refuses: (publication: number) => boolean) {
		const votes = await gitRepository(name, plugin("ana.votes"), temp);
		const folder = await temp();
		const manifest = {
			...(JSON.parse(plugin("ana.polls")["plugin.json"] ?? "{}") as object),
			requires: ["ana.votes"],
		};
		await write(folder, {
			...plugin("ana.polls"),
			"plugin.json": JSON.stringify({ ...manifest, requiresFrom: { "ana.votes": { source: votes.source } } }),
		});
		let publications = 0;
		const { sources, base, store } = await standIn({
			store: (store) => ({
				readSources: (args, ctx) => store.readSources(args, ctx),
				publishSources: (publication, ctx) =>
					refuses(++publications)
						? Promise.reject(new Error("the disk is full"))
						: store.publishSources(publication, ctx),
			}),
		});
		await sources.startupChange().publish(context);
		const install = await sources.stageInstall(folder, context);
		assert.ok(install.kind === "install", JSON.stringify(install));
		await writeFile(join(base, "links", install.required[0]?.staged.link ?? ""), "not a link");
		const submitted = await sources.install(install, [], context);
		const [asked, brought] = submitted.changes.map(({ outcome }) => outcome);
		assert.deepEqual([asked?.kind, brought?.kind], ["installed", "pending"]);
		const { records } = await store.readSources({}, context);
		return {
			why: brought?.kind === "pending" ? brought.why : "",
			restartNeeded: submitted.restartNeeded,
			pending: records.find(({ source }) => source === votes.source)?.pending,
			listed: records.length,
		};
	}

	it("stands as committed when the store refuses the way back: the link that failed is a pending change", async () => {
		// The commit, then the way back, then the pending mark.
		const { why, ...rest } = await installed("kept-votes", (publication) => publication === 2);
		assert.match(why, /; the rest is installed, as it could not be taken back: retry this one, or restart Pi$/);
		assert.deepEqual(rest, { restartNeeded: false, pending: "install", listed: 2 });
	});

	// Astra, ERNDL-2015 round 2: said to be pending, with the record saying it runs.
	it("says that only a restart makes the link when that can't be recorded either", async () => {
		const { why, ...rest } = await installed("lost-votes", (publication) => publication >= 2);
		assert.match(why, /; the rest is installed, as it could not be taken back: restart Pi, which makes this one$/);
		assert.deepEqual(rest, { restartNeeded: true, pending: "none", listed: 2 });
	});
});

describe("the start's sweep", () => {
	it("keeps a staging begun while it reads its inventory", async () => {
		const repository = await gitRepository("inventory", plugin("ana.mine"), temp);
		const { sources, base } = await standIn();
		const copies = join(base, "copies");
		const real = fs.readdir;
		let copy: string | undefined;
		// The staging begins as the sweep lists the copies folder.
		mock.method(fs, "readdir", async (path: string, options: object) => {
			if (path === copies && copy === undefined)
				copy = staged(await sources.stage(repository.source, undefined, context)).copy;
			return real(path, options);
		});
		syncBuiltinESMExports();
		try {
			await sources.startupChange().publish(context);
		} finally {
			mock.restoreAll();
			syncBuiltinESMExports();
		}
		assert.ok(copy !== undefined);
		assert.deepEqual(await readdir(copies), [copy], "the staging's copy survives the sweep");
	});
});
