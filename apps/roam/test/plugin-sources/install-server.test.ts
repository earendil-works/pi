// An install with what it brings along on a real server (`PluginSources.stageInstall` and `install`, over
// `src/plugin-sources/install.ts`, whose own test walks the cases): the source asked for and a missing required plugin
// installed in one publication and running, one too old updated with it; what doesn't go through (a source's
// dependencies, its link, a plugin of its name come meanwhile, a requirement gone) leaves the list, the links and the
// copies as they were; the device policy holds for a source brought along. Git through `file://` repositories; no
// network. Each case its own server: every case changes the sources, which the others would see.

import assert from "node:assert/strict";
import fs, { mkdir, readdir, readlink, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { after, afterEach, describe, it, mock } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PluginName,
	type PluginSourceKey,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { type PluginSources, ServerRuntime, type StagedInstall } from "@earendil-works/pi-roam/v1/server";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { noGit } from "../../src/plugin-sources/git-tool.ts";
import { onlyBuiltIns } from "../support.ts";
import { folders, gitRepository, listing, plugin, serveSources, sourcesOf, staged, write } from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

/** A server with no built-in plugin (closed after the case); its plugin sources. */
async function serve(): Promise<{ readonly server: TestServer; readonly sources: PluginSources }> {
	const served = await serveSources();
	t = served.server;
	return served;
}

/** Plugin `name`'s files at `version`, its required plugins each with where it comes from. */
function requiring(
	name: string,
	from: Readonly<Record<string, { readonly source: string; readonly atLeast?: string }>>,
	version = "1.0.0",
): Record<string, string> {
	const files = plugin(name, version);
	const manifest = JSON.parse(files["plugin.json"] ?? "{}") as Record<string, unknown>;
	return {
		...files,
		"plugin.json": JSON.stringify({ ...manifest, requires: Object.keys(from), requiresFrom: from }),
	};
}

/** How many repositories the file made. */
let repositories = 0;

/** A git repository of its own address holding `files`: a case never meets another's of the same name. */
function repository(name: string, files: Readonly<Record<string, string>>) {
	repositories += 1;
	return gitRepository(`${name}-${repositories}`, files, temp);
}

/** `source` staged as an install, failing the test when it isn't. */
async function installOf(sources: PluginSources, source: string): Promise<StagedInstall> {
	const install = await sources.stageInstall(source, context);
	assert.ok(install.kind === "install", JSON.stringify(install));
	return install;
}

/** What `server` holds of its sources: each listed one's version, its links' targets, its copies. */
async function kept(server: TestServer, sources: PluginSources) {
	const root = join(server.dataDir, "plugin-sources");
	const links = (await readdir(root)).sort();
	return {
		listed: (await listing(sources)).sources.map(({ source, running, pending }) => ({ source, running, pending })),
		links: await Promise.all(links.map(async (link) => [link, await readlink(join(root, link))])),
		copies: (await readdir(join(server.dataDir, "plugin-copies"))).sort(),
	};
}

/** The plugin named `name` as it runs on the server host now: its version. */
async function versionOf(server: TestServer, name: string): Promise<string | undefined> {
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	return runtime.plugins.rows().byName(name as PluginName)?.manifest?.version;
}

describe("an install with what it brings along", () => {
	it("installs a missing one and updates one too old in one rollout, each its own source afterwards", async () => {
		const votes = await repository("votes", plugin("acme.votes"));
		const marks = await repository("marks", requiring("acme.marks", {}));
		const { server, sources } = await serve();
		assert.equal(
			(await sources.install(await installOf(sources, votes.source), [], context)).rollout.kind,
			"applied",
		);
		await votes.commit(requiring("acme.votes", { "acme.marks": { source: marks.source } }, "2.0.0"));
		const polls = await temp();
		await write(polls, requiring("acme.polls", { "acme.votes": { source: "npm:never-asked", atLeast: "2.0.0" } }));
		const install = await installOf(sources, `dir:${polls}`);
		assert.deepEqual(
			install.required.map(({ kind, staged: { source } }) => [kind, source]),
			[
				["update", votes.source],
				["add", marks.source],
			],
		);
		// Looking is inert: nothing listed, no link made.
		assert.deepEqual((await listing(sources)).sources.length, 1);
		const submitted = await sources.install(install, [], context);
		assert.deepEqual(
			submitted.changes.map(({ source, outcome }) => [source, outcome.kind]),
			[
				[`dir:${polls}`, "installed"],
				[votes.source, "updated"],
				[marks.source, "installed"],
			],
		);
		assert.ok(
			submitted.rollout.kind === "applied" && submitted.rollout.record !== null,
			"one rollout took all three",
		);
		assert.deepEqual(
			await Promise.all(["acme.polls", "acme.votes", "acme.marks"].map((name) => versionOf(server, name))),
			["1.0.0", "2.0.0", "1.0.0"],
		);
		// Removing the plugin that asked for them leaves the others.
		const listed = (await listing(sources)).sources.find(({ source }) => source === `dir:${polls}`);
		await sources.submit(
			[{ kind: "remove", source: install.asked.source, revision: listed?.revision ?? 0 }],
			context,
		);
		assert.deepEqual(
			(await listing(sources)).sources.map(({ source }) => source).sort(),
			[marks.source, votes.source].sort(),
		);
	});
});

describe("an update with what its new version requires", () => {
	it("brings it along in one rollout, the source updated; one that needs no more brings nothing; the same is current", async () => {
		const votes = await repository("votes", plugin("acme.votes"));
		const polls = await repository("polls", plugin("acme.polls"));
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, polls.source), [], context);
		const update = () => sources.stageUpdate(polls.source as PluginSourceKey, undefined, context);
		assert.deepEqual(await update(), { kind: "current" });
		await polls.commit(plugin("acme.polls", "1.1.0"));
		const plain = await update();
		assert.ok(plain.kind === "install");
		assert.deepEqual([plain.required, plain.gone], [[], []]);
		await sources.install(plain, [], context);
		assert.equal(await versionOf(server, "acme.polls"), "1.1.0");
		await polls.commit(requiring("acme.polls", { "acme.votes": { source: votes.source } }, "2.0.0"));
		const brings = await update();
		assert.ok(brings.kind === "install", JSON.stringify(brings));
		const { changes, rollout } = await sources.install(brings, [], context);
		assert.deepEqual(
			changes.map(({ source, outcome }) => [source, outcome.kind]),
			[
				[polls.source, "updated"],
				[votes.source, "installed"],
			],
		);
		assert.equal(rollout.kind, "applied");
		assert.deepEqual(await Promise.all(["acme.polls", "acme.votes"].map((name) => versionOf(server, name))), [
			"2.0.0",
			"1.0.0",
		]);
	});

	// Opus 1 and Astra 7, ERNDL-2015 second part: an update kept each plugin's old position and stored it as a switch.
	it("follows its plugins' own new defaults, storing no switch; one a person switched stays", async () => {
		const suite = (version: string, a: "on" | "off") => {
			const at = (name: string, on: "on" | "off") => (on === "on" ? plugin(name, version) : off(name, version));
			return together({ a: at("acme.a", a), b: at("acme.b", a === "on" ? "off" : "on"), c: at("acme.c", a) });
		};
		const repo = await repository("suite", suite("1.0.0", "off"));
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, repo.source), [], context);
		await turn(server, "acme.c", false);
		await repo.commit(suite("2.0.0", "on"));
		const update = await sources.stageUpdate(repo.source as PluginSourceKey, undefined, context);
		assert.ok(update.kind === "install");
		assert.deepEqual(update.switches, []);
		await sources.install(update, [], context);
		assert.deepEqual(await Promise.all(["acme.a", "acme.b", "acme.c"].map((name) => switchOf(server, name))), [
			{ on: true, from: "default" },
			{ on: false, from: "default" },
			{ on: false, from: "app" },
		]);
	});

	// Astra 3, ERNDL-2015 second part: an update that brought nothing was published without a look at its requirements.
	it("is looked at again at its turn, also one that brings nothing: what it counted on is gone", async () => {
		const votes = await repository("votes", plugin("acme.votes"));
		const polls = await repository("polls", plugin("acme.polls"));
		const { server, sources } = await serve();
		for (const { source } of [votes, polls]) await sources.install(await installOf(sources, source), [], context);
		await polls.commit(requiring("acme.polls", { "acme.votes": { source: votes.source } }, "2.0.0"));
		const update = await sources.stageUpdate(polls.source as PluginSourceKey, undefined, context);
		assert.ok(update.kind === "install" && update.required.length === 0);
		const listed = (await listing(sources)).sources.find(({ source }) => source === votes.source);
		const remove = { kind: "remove", source: listed!.source, revision: listed!.revision } as const;
		await sources.submit([remove], context);
		const [change] = (await sources.install(update, [], context)).changes;
		assert.match(change?.outcome.kind === "refused" ? change.outcome.why : "", /changed since you looked/);
		assert.equal(await versionOf(server, "acme.polls"), "1.0.0");
	});

	// Astra 2 and 5, ERNDL-2015 second part: a plugin moving between two repositories that are here.
	it("moves a plugin with the update of the repository that gives it up; its new home alone is refused, saying so", async () => {
		const suite = await repository("suite", together({ polls: plugin("acme.polls"), marks: plugin("acme.marks") }));
		const votes = await repository("votes", together({ votes: plugin("acme.votes") }));
		const { server, sources } = await serve();
		for (const { source } of [suite, votes]) await sources.install(await installOf(sources, source), [], context);
		await turn(server, "acme.marks", false);
		await votes.commit(together({ votes: plugin("acme.votes", "2.0.0"), marks: plugin("acme.marks", "2.0.0") }));
		const update = (source: string) => sources.stageUpdate(source as PluginSourceKey, undefined, context);
		const taking = await update(votes.source);
		assert.equal(
			taking.kind === "refused" && taking.why,
			`${votes.source} holds acme.marks, which is here from ${suite.source}: update or remove that one first`,
		);
		// The way out: its old home's update, which names the new one.
		await suite.commit(
			together({ polls: requiring("acme.polls", { "acme.marks": { source: votes.source } }, "2.0.0") }),
		);
		const moving = await update(suite.source);
		assert.ok(moving.kind === "install", JSON.stringify(moving));
		assert.deepEqual([moving.gone, moving.required.map(({ kind }) => kind)], [[], ["update"]]);
		const { changes } = await sources.install(moving, [], context);
		assert.deepEqual(
			changes.map(({ outcome }) => outcome.kind),
			["updated", "updated"],
		);
		assert.equal(await versionOf(server, "acme.marks"), "2.0.0");
		assert.equal((await switchOf(server, "acme.marks"))?.on, false, "off as the person left it");
	});

	// Astra 1, ERNDL-2015's last round: the preview said it stays off, and it came on by its new default.
	it("leaves a moving plugin off as it was, whatever its new default, as it says; on when the person says so", async () => {
		for (const turnOn of [[], ["acme.marks" as PluginName]]) {
			const suite = await repository("suite", together({ polls: plugin("acme.polls"), marks: off("acme.marks") }));
			const votes = await repository("votes", together({ votes: plugin("acme.votes") }));
			const { server, sources } = await serve();
			for (const { source } of [suite, votes]) await sources.install(await installOf(sources, source), [], context);
			await votes.commit(together({ votes: plugin("acme.votes"), marks: plugin("acme.marks", "2.0.0") }));
			const requires = { "acme.marks": { source: votes.source } };
			await suite.commit(together({ polls: requiring("acme.polls", requires, "2.0.0") }));
			const moving = await sources.stageUpdate(suite.source as PluginSourceKey, undefined, context);
			assert.ok(moving.kind === "install");
			assert.deepEqual(moving.offered, ["acme.marks"], "off after it, unless turned on");
			await sources.install(moving, turnOn, context);
			assert.equal(await versionOf(server, "acme.marks"), "2.0.0");
			// `turnOn` is the control plugin's switch after the rollout: the install itself leaves it off.
			assert.deepEqual(await switchOf(server, "acme.marks"), { on: false, from: "app" });
			await server.close(context);
		}
	});

	it("moves one its old home only drops with two updates, the old home's first", async () => {
		const suite = await repository("suite", together({ polls: plugin("acme.polls"), marks: plugin("acme.marks") }));
		const votes = await repository("votes", together({ votes: plugin("acme.votes") }));
		const { server, sources } = await serve();
		for (const { source } of [suite, votes]) await sources.install(await installOf(sources, source), [], context);
		await votes.commit(together({ votes: plugin("acme.votes", "2.0.0"), marks: plugin("acme.marks", "2.0.0") }));
		await suite.commit(together({ polls: plugin("acme.polls", "2.0.0") }));
		for (const { source } of [suite, votes]) {
			const update = await sources.stageUpdate(source as PluginSourceKey, undefined, context);
			assert.ok(update.kind === "install", JSON.stringify(update));
			await sources.install(update, [], context);
		}
		assert.equal(await versionOf(server, "acme.marks"), "2.0.0");
	});

	it("leaves the version that runs when what it requires can't be had", async () => {
		const other = await repository("other", plugin("acme.other"));
		const polls = await repository("polls", plugin("acme.polls"));
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, polls.source), [], context);
		const before = await kept(server, sources);
		await polls.commit(requiring("acme.polls", { "acme.votes": { source: other.source } }, "2.0.0"));
		const refused = await sources.stageUpdate(polls.source as PluginSourceKey, undefined, context);
		assert.match(refused.kind === "refused" ? refused.why : refused.kind, /doesn't hold acme\.votes/);
		assert.deepEqual(await kept(server, sources), before);
	});
});

describe("an install that doesn't go through leaves everything as it was", () => {
	/** acme.polls, requiring acme.votes 2 (here at 1, its source at 2) and acme.marks (not here), staged. */
	async function stagedWhole(marksFiles: Readonly<Record<string, string>> = plugin("acme.marks")) {
		const votes = await repository("votes", plugin("acme.votes"));
		const marks = await repository("marks", marksFiles);
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, votes.source), [], context);
		const before = await kept(server, sources);
		await votes.commit(plugin("acme.votes", "2.0.0"));
		const polls = await repository(
			"polls",
			requiring("acme.polls", {
				"acme.votes": { source: votes.source, atLeast: "2.0.0" },
				"acme.marks": { source: marks.source },
			}),
		);
		return { server, sources, votes, marks, before, install: await installOf(sources, polls.source) };
	}

	/** `install` submitted: nothing is rolled out and every source has the same outcome, which this answers. */
	async function outcomeOf(sources: PluginSources, install: StagedInstall) {
		const submitted = await sources.install(install, [], context);
		const { rollout } = submitted;
		assert.ok(rollout.kind === "none" || rollout.record === null, JSON.stringify(rollout));
		const [first, ...others] = submitted.changes.map(({ outcome }) => outcome);
		assert.equal(others.length, 2);
		for (const other of others) assert.deepEqual(other, first);
		assert.ok(first?.kind === "refused" || first?.kind === "failed", JSON.stringify(first));
		return first;
	}

	it("the dependencies of one it brings along can't be installed", async () => {
		const { server, sources, before, install } = await stagedWhole({
			...plugin("acme.marks"),
			"package.json": JSON.stringify({ name: "marks", version: "1.0.0", dependencies: { gone: "file:./gone.tgz" } }),
		});
		const { kind, why } = await outcomeOf(sources, install);
		assert.equal(kind, "failed");
		assert.match(
			why,
			/git\.test\/acme\/marks-\d+: installing the dependencies of acme\.marks failed: ENOENT: no such file or directory, open .*gone\.tgz'; nothing was installed$/,
		);
		assert.deepEqual(await kept(server, sources), before);
	});

	it("a dependency of one it brings along comes from a git repository, and git isn't there", async (t) => {
		const { server, sources, before, install } = await stagedWhole({
			...plugin("acme.marks"),
			"package.json": JSON.stringify({
				name: "marks",
				version: "1.0.0",
				dependencies: { polls: "git+https://git.test/acme/polls.git" },
			}),
		});
		const { PATH } = process.env;
		t.after(() => {
			process.env.PATH = PATH;
		});
		// Looked up with git, then without it, as an npm source is from the start.
		process.env.PATH = server.dataDir;
		const { kind, why } = await outcomeOf(sources, install);
		process.env.PATH = PATH;
		assert.equal(kind, "failed");
		const needed = `installing the dependencies of acme.marks failed: ${noGit(process.platform, "a dependency")}`;
		assert.ok(why.includes(needed), why);
		assert.deepEqual(await kept(server, sources), before);
	});

	it("a link of one of them can't be made, after the commit: what was linked is put back", async () => {
		const { server, sources, before, install, marks } = await stagedWhole();
		// Something that is no link where the last one's goes: Pi Roam never replaces it.
		const link = join(server.dataDir, "plugin-sources", install.required.at(-1)?.staged.link ?? "");
		assert.equal(install.required.at(-1)?.staged.source, marks.source);
		await writeFile(link, "not a link");
		const { kind, why } = await outcomeOf(sources, install);
		assert.equal(kind, "failed");
		assert.match(why, /its link could not change: .*nothing was installed$/);
		await rm(link);
		assert.deepEqual(await kept(server, sources), before);
		assert.equal(await versionOf(server, "acme.votes"), "1.0.0");
		// The next start agrees: nothing of it is recorded.
		const restarted = await server.restart(context);
		t = restarted;
		assert.deepEqual(await kept(restarted, await sourcesOf(restarted)), before);
	});

	it("but one that brings nothing along stays, as ever: its link a pending change Retry makes", async () => {
		const { server, sources } = await serve();
		const votes = await repository("votes", plugin("acme.votes"));
		const install = await installOf(sources, votes.source);
		const link = join(server.dataDir, "plugin-sources", install.asked.link);
		await writeFile(link, "not a link");
		const [change] = (await sources.install(install, [], context)).changes;
		assert.equal(change?.outcome.kind, "pending");
		await rm(link);
		const revision = (await listing(sources)).sources[0]?.revision ?? 0;
		await sources.submit(
			[{ kind: "follow", source: votes.source as PluginSourceKey, staged: undefined, revision }],
			context,
		);
		assert.equal(await versionOf(server, "acme.votes"), "1.0.0");
	});

	it("a plugin of a name it brings along came from elsewhere since it was looked at", async () => {
		const { server, sources, install } = await stagedWhole();
		const mine = await temp();
		await write(mine, plugin("acme.marks"));
		await sources.install(await installOf(sources, `dir:${mine}`), [], context);
		const before = await kept(server, sources);
		const staging = new Set(
			[install.asked, ...install.required.map(({ staged: each }) => each)].map(({ copy }) => copy),
		);
		const { kind, why } = await outcomeOf(sources, install);
		assert.equal(kind, "refused");
		assert.match(why, /"acme\.marks" is also claimed by/);
		assert.deepEqual(await kept(server, sources), {
			...before,
			copies: before.copies.filter((copy) => !staging.has(copy)),
		});
	});

	it("a required plugin that was here when it was looked at is gone since", async () => {
		const { sources } = await serve();
		const votes = await repository("votes", plugin("acme.votes"));
		const here = await installOf(sources, votes.source);
		await sources.install(here, [], context);
		const polls = await temp();
		await write(polls, requiring("acme.polls", { "acme.votes": { source: votes.source } }));
		const install = await installOf(sources, `dir:${polls}`);
		assert.deepEqual(install.required, []);
		await sources.submit([{ kind: "remove", source: here.asked.source, revision: 1 }], context);
		const submitted = await sources.install(install, [], context);
		assert.deepEqual(
			submitted.changes.map(({ outcome }) => outcome),
			[{ kind: "refused", why: `${polls}: the plugins it requires changed since you looked: look it up again` }],
		);
		assert.deepEqual((await listing(sources)).sources, []);
	});

	it("the folder asked for says other sources now than were shown", async () => {
		const { sources } = await serve();
		const votes = await repository("votes", plugin("acme.votes"));
		const polls = await temp();
		await write(polls, requiring("acme.polls", { "acme.votes": { source: votes.source } }));
		const install = await installOf(sources, `dir:${polls}`);
		await write(polls, requiring("acme.polls", { "acme.votes": { source: `${votes.source}@main` } }));
		const submitted = await sources.install(install, [], context);
		for (const { outcome } of submitted.changes)
			assert.match(outcome.kind === "refused" ? outcome.why : outcome.kind, /the source changed since you looked/);
		assert.deepEqual((await listing(sources)).sources, []);
	});
});

describe("an install judged as the Pi will be after it", () => {
	/** A repository's files holding plugins acme.`name`, each at its version in a folder of its own. */
	const suite = (plugins: Readonly<Record<string, string>>) => ({
		"package.json": JSON.stringify({ name: "suite", version: "1.0.0", chord: { plugins: Object.keys(plugins) } }),
		...Object.fromEntries(
			Object.entries(plugins).flatMap(([name, version]) =>
				Object.entries(plugin(`acme.${name}`, version)).map(([path, text]) => [`${name}/${path}`, text]),
			),
		),
	});

	/** acme.votes and acme.marks 1 here from one repository, whose newest holds acme.votes 2 alone. */
	async function movedOut() {
		const both = await repository("both", suite({ votes: "1.0.0", marks: "1.0.0" }));
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, both.source), [], context);
		await both.commit(suite({ votes: "2.0.0" }));
		return { server, sources, both };
	}

	// Astra 1, ERNDL-2015: the install went through and took acme.marks away.
	it("refuses an update that takes away another plugin it requires, when nothing else gives it", async () => {
		const { server, sources, both } = await movedOut();
		const polls = await repository(
			"polls",
			requiring("acme.polls", {
				"acme.marks": { source: both.source },
				"acme.votes": { source: both.source, atLeast: "2.0.0" },
			}),
		);
		const result = await sources.stageInstall(polls.source, context);
		assert.equal(
			result.kind === "refused" ? result.why : result.kind,
			`${both.source} doesn't hold acme.marks, which acme.polls requires`,
		);
		assert.equal(await versionOf(server, "acme.marks"), "1.0.0");
	});

	// Opus 1, ERNDL-2015.
	it("brings a plugin that moved out of the repository it updates from its own source", async () => {
		const { server, sources, both } = await movedOut();
		const marks = await repository("marks", plugin("acme.marks", "2.0.0"));
		const polls = await repository(
			"polls",
			requiring("acme.polls", {
				"acme.marks": { source: marks.source },
				"acme.votes": { source: both.source, atLeast: "2.0.0" },
			}),
		);
		const install = await installOf(sources, polls.source);
		await sources.install(install, [], context);
		assert.deepEqual(
			await Promise.all(["acme.polls", "acme.votes", "acme.marks"].map((name) => versionOf(server, name))),
			["1.0.0", "2.0.0", "2.0.0"],
		);
	});

	// Astra 3, ERNDL-2015: the plugin found meanwhile excused the wrong fetch, which was installed.
	it("refuses a source without the plugin asked of it, also when the plugin turns up elsewhere during the fetch", async () => {
		const { server, sources } = await serve();
		const other = await repository("other", plugin("acme.other"));
		const polls = await repository("polls", requiring("acme.polls", { "acme.votes": { source: other.source } }));
		const real = fs.mkdir;
		let copies = 0;
		// The second copy's folder is made: the wrong source's fetch begins.
		mock.method(fs, "mkdir", async (path: string, options: object) => {
			if (dirname(path) === join(server.dataDir, "plugin-copies") && ++copies === 2) {
				await write(join(server.userRoot, "votes"), plugin("acme.votes"));
				await server.apply(context);
			}
			return real(path, options);
		});
		syncBuiltinESMExports();
		const result = await sources.stageInstall(polls.source, context);
		mock.restoreAll();
		syncBuiltinESMExports();
		assert.equal(await versionOf(server, "acme.votes"), "1.0.0", "it turned up during the fetch");
		assert.equal(
			result.kind === "refused" ? result.why : result.kind,
			`${other.source} doesn't hold acme.votes, which acme.polls requires`,
		);
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-copies")), []);
	});

	// Astra 8, ERNDL-2015: every source left was still fetched, with nobody waiting.
	it("ends the fetch under way once its caller leaves, and keeps no copy", async () => {
		const { server, sources } = await serve();
		const asked = Promise.withResolvers<void>();
		// A remote that takes the request and never answers.
		const silent = createServer(() => asked.resolve());
		await new Promise<void>((listening) => silent.listen(0, "127.0.0.1", listening));
		try {
			const votes = await repository("votes", plugin("acme.votes"));
			votes.servedAt(`http://127.0.0.1:${(silent.address() as AddressInfo).port}/votes`);
			const polls = await repository("polls", requiring("acme.polls", { "acme.votes": { source: votes.source } }));
			const caller = withCancel(context);
			const looked = sources.stageInstall(polls.source, caller.context);
			await asked.promise;
			caller.cancel(new Error("the caller left"));
			await assert.rejects(looked, /the caller left/);
			assert.deepEqual(await readdir(join(server.dataDir, "plugin-copies")), []);
		} finally {
			silent.closeAllConnections();
			await new Promise((closed) => silent.close(closed));
		}
	});

	// Astra 7, ERNDL-2015: judged by the last discovery, not by what is on disk.
	it("refuses a required plugin whose folder is gone since the last Apply, as it is looked at and at its turn", async () => {
		const { server, sources } = await serve();
		const folder = join(server.userRoot, "votes");
		await write(folder, plugin("acme.votes"));
		await server.apply(context);
		const votes = await repository("votes", plugin("acme.votes"));
		const polls = await repository("polls", requiring("acme.polls", { "acme.votes": { source: votes.source } }));
		const install = await installOf(sources, polls.source);
		assert.deepEqual(install.required, []);
		await rm(folder, { recursive: true });
		const why =
			"acme.votes, which acme.polls requires, changed on disk since the last Apply: apply it, then look again";
		const [change] = (await sources.install(install, [], context)).changes;
		assert.deepEqual(change?.outcome, { kind: "refused", why });
		const again = await sources.stageInstall(polls.source, context);
		assert.equal(again.kind === "refused" ? again.why : again.kind, why);
		// Applied, the plugin is missing, and comes from its source.
		await server.apply(context);
		assert.equal((await installOf(sources, polls.source)).required.length, 1);
	});

	// Astra, ERNDL-2015 round 2: its plugin.json was still there.
	it("refuses a required plugin that discovery would no longer choose, whatever its plugin.json says", async () => {
		const { server, sources } = await serve();
		const folder = join(server.userRoot, "votes");
		const polls = await repository("polls", requiring("acme.polls", { "acme.votes": { source: "npm:never-asked" } }));
		const other = 'import { plugin } from "@earendil-works/pi-roam/v1";\nexport const p = plugin("acme.other");\n';
		for (const breaks of [
			() => rm(join(folder, "server.ts")),
			() => write(folder, { "plugin.ts": other }),
			() => write(join(server.userRoot, "second"), plugin("acme.votes")),
		]) {
			await rm(server.userRoot, { recursive: true, force: true });
			await write(folder, plugin("acme.votes"));
			await server.apply(context);
			const install = await installOf(sources, polls.source);
			await breaks();
			const [change] = (await sources.install(install, [], context)).changes;
			assert.match(
				change?.outcome.kind === "refused" ? change.outcome.why : (change?.outcome.kind ?? ""),
				/changed on disk since the last Apply: apply it, then look again/,
			);
		}
	});

	// Astra, ERNDL-2015 round 3: judged with the plugins of the last Apply, both copies were refused once installed.
	it("refuses a plugin it brings that a folder claims too since the last Apply, as it is looked at and at its turn", async () => {
		const { server, sources } = await serve();
		const votes = await repository("votes", plugin("acme.votes"));
		const polls = await repository("polls", requiring("acme.polls", { "acme.votes": { source: votes.source } }));
		const install = await installOf(sources, polls.source);
		await write(join(server.userRoot, "mine"), plugin("acme.votes"));
		const claimed = /"acme\.votes" is also claimed by .*mine/;
		const [change] = (await sources.install(install, [], context)).changes;
		assert.match(change?.outcome.kind === "refused" ? change.outcome.why : "", claimed);
		assert.deepEqual((await listing(sources)).sources, []);
		const looked = await sources.stageInstall(polls.source, context);
		assert.match(looked.kind === "refused" ? looked.why : looked.kind, claimed);
	});

	// Astra 7, ERNDL-2015; round 2: the copy was deleted twice.
	it("refuses a fetched copy that no longer reads as it was shown, and deletes each copy once", async () => {
		const { server, sources } = await serve();
		const votes = await repository("votes", plugin("acme.votes"));
		const polls = await repository("polls", requiring("acme.polls", { "acme.votes": { source: votes.source } }));
		const install = await installOf(sources, polls.source);
		const copy = install.required[0]?.staged.copy ?? "";
		await rm(join(server.dataDir, "plugin-copies", copy, "package", "plugin.json"));
		const real = fs.rm;
		const removed: string[] = [];
		mock.method(fs, "rm", async (path: string, options: object) => {
			if (dirname(path) === join(server.dataDir, "plugin-copies")) removed.push(path);
			return real(path, options);
		});
		syncBuiltinESMExports();
		const [change] = (await sources.install(install, [], context)).changes;
		mock.restoreAll();
		syncBuiltinESMExports();
		const copies = install.sources.map((each) => join(server.dataDir, "plugin-copies", each.copy ?? ""));
		assert.deepEqual(removed.sort(), copies.sort());
		assert.match(change?.outcome.kind === "refused" ? change.outcome.why : "", /its copy changed since you looked/);
		assert.deepEqual((await listing(sources)).sources, []);
	});
});

/** Plugin `name`'s files at `version`, off by its manifest's default. */
function off(name: string, version = "1.0.0"): Record<string, string> {
	const files = plugin(name, version);
	return {
		...files,
		"plugin.json": JSON.stringify({ ...(JSON.parse(files["plugin.json"] ?? "{}") as object), default: "off" }),
	};
}

/** Files `plugins`, each in a folder of its own of one repository. */
function together(plugins: Readonly<Record<string, Readonly<Record<string, string>>>>): Record<string, string> {
	const folders = Object.keys(plugins);
	return {
		"package.json": JSON.stringify({ name: "suite", version: "1.0.0", chord: { plugins: folders } }),
		...Object.fromEntries(
			Object.entries(plugins).flatMap(([folder, files]) =>
				Object.entries(files).map(([path, text]) => [`${folder}/${path}`, text]),
			),
		),
	};
}

/** Plugin `name`'s switch as `server`'s installed discovery has it. */
async function switchOf(server: TestServer, name: string) {
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	const current = runtime.plugins.rows().byName(name as PluginName)?.switch;
	return current?.kind === "free" ? { on: current.on, from: current.from } : undefined;
}

/** Turns plugin `name` on or off as its owner does. */
async function turn(server: TestServer, name: string, on: boolean): Promise<void> {
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	const request = { plugins: [name], on, others: "leave" as const };
	assert.equal((await runtime.plugins.change({ kind: "switch", request }, context)).kind, "delivered");
}

describe("what an install turns on", () => {
	// Opus A and Astra, ERNDL-2015 round 2: it came from a repository of its own now, and counted as new.
	it("never a plugin that is here and off, moved to another repository, unless asked: offered", async () => {
		const suite = await repository("suite", together({ votes: plugin("acme.votes"), marks: plugin("acme.marks") }));
		const marks = await repository("marks", plugin("acme.marks", "2.0.0"));
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, suite.source), [], context);
		await turn(server, "acme.marks", false);
		await suite.commit(together({ votes: plugin("acme.votes", "2.0.0") }));
		const polls = await repository(
			"polls",
			requiring("acme.polls", {
				"acme.votes": { source: suite.source, atLeast: "2.0.0" },
				"acme.marks": { source: marks.source },
			}),
		);
		const install = await installOf(sources, polls.source);
		assert.deepEqual([install.offered, install.switches, install.notes], [["acme.marks"], [], []]);
		await sources.install(install, [], context);
		assert.equal(await versionOf(server, "acme.marks"), "2.0.0");
		assert.deepEqual(await switchOf(server, "acme.marks"), { on: false, from: "app" });
	});

	// Astra, ERNDL-2015 round 2: the new version's default decided.
	it("leaves a plugin here on or off as it is when its update has another default", async () => {
		for (const [before, after, on] of [
			[off("acme.votes"), plugin("acme.votes", "2.0.0"), false],
			[plugin("acme.votes"), off("acme.votes", "2.0.0"), true],
		] as const) {
			const votes = await repository("votes", before);
			const { server, sources } = await serve();
			await sources.install(await installOf(sources, votes.source), [], context);
			await votes.commit(after);
			const from = { "acme.votes": { source: votes.source, atLeast: "2.0.0" } };
			const polls = await repository("polls", requiring("acme.polls", from));
			await sources.install(await installOf(sources, polls.source), [], context);
			assert.equal(await versionOf(server, "acme.votes"), "2.0.0");
			assert.equal((await switchOf(server, "acme.votes"))?.on, on);
			await server.close(context);
		}
	});

	// Opus C and Astra, ERNDL-2015 round 2: only those of an added repository came on.
	it("a new one named in requiresFrom, also from the repository asked for or updated, saying so", async () => {
		const votes = await repository("votes", together({ votes: plugin("acme.votes") }));
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, votes.source), [], context);
		await votes.commit(
			together({ votes: plugin("acme.votes", "2.0.0"), fresh: off("acme.fresh"), idle: off("acme.idle") }),
		);
		const from = { "acme.votes": { source: votes.source, atLeast: "2.0.0" }, "acme.fresh": { source: votes.source } };
		const polls = await repository(
			"polls",
			together({
				polls: requiring("acme.polls", { ...from, "acme.beside": { source: "npm:never-asked" } }),
				beside: off("acme.beside"),
			}),
		);
		const install = await installOf(sources, polls.source);
		assert.deepEqual(install.notes, [
			"acme.beside is off by default: turned on with this install",
			"acme.fresh is off by default: turned on with this install",
		]);
		await sources.install(install, [], context);
		const states = await Promise.all(["beside", "fresh", "idle"].map((name) => switchOf(server, `acme.${name}`)));
		assert.deepEqual(
			states.map((state) => state?.on),
			[true, true, false],
		);
	});

	it("nothing for a manifest that names what it requires without a source: as the plain add always did, and said", async () => {
		const old = JSON.parse(plugin("acme.polls")["plugin.json"] ?? "{}") as object;
		const polls = {
			...plugin("acme.polls"),
			"plugin.json": JSON.stringify({ ...old, requires: ["acme.beside", "acme.nowhere"] }),
		};
		const suite = await repository("suite", together({ polls, beside: off("acme.beside") }));
		const after = [];
		for (const way of ["install", "add"] as const) {
			const { server, sources } = await serve();
			if (way === "install") {
				const install = await installOf(sources, suite.source);
				assert.deepEqual([install.required, install.offered, install.switches], [[], [], []]);
				assert.deepEqual(install.notes, ["acme.beside is off by default: it stays off"]);
				await sources.install(install, [], context);
			} else {
				// How every install went before any brought something along.
				const one = staged(await sources.stage(suite.source, undefined, context));
				await sources.submit([{ kind: "add", staged: one, turnOn: [] }], context);
			}
			const states = await Promise.all(["polls", "beside"].map((name) => switchOf(server, `acme.${name}`)));
			after.push(
				states,
				(await listing(sources)).sources.map(({ source, running }) => ({ source, running })),
			);
			await server.close(context);
		}
		const [installed, installedList, added, addedList] = after;
		assert.deepEqual(installed, [
			{ on: true, from: "default" },
			{ on: false, from: "default" },
		]);
		assert.deepEqual([installed, installedList], [added, addedList]);
	});

	// Astra, ERNDL-2015 round 3: only the switches written were compared, not what was said.
	it("nothing said to be off that would come on: its default changed on disk, or pi.json turned it on", async () => {
		const again = /were switched since you looked: look it up again/;
		const { server, sources } = await serve();
		// Here, off by its default, offered; then its folder says on.
		const folder = join(server.userRoot, "votes");
		await write(folder, off("acme.votes"));
		await server.apply(context);
		const polls = await repository("polls", requiring("acme.polls", { "acme.votes": { source: "npm:never-asked" } }));
		const offers = await installOf(sources, polls.source);
		assert.deepEqual(offers.offered, ["acme.votes"]);
		await write(folder, plugin("acme.votes"));
		const [first] = (await sources.install(offers, [], context)).changes;
		assert.match(first?.outcome.kind === "refused" ? first.outcome.why : "", again);
		// Beside the one asked for, said to stay off; then pi.json turns it on.
		const old = JSON.parse(plugin("acme.old")["plugin.json"] ?? "{}") as object;
		const files = { ...plugin("acme.old"), "plugin.json": JSON.stringify({ ...old, requires: ["acme.beside"] }) };
		const suite = await repository("suite", together({ old: files, beside: off("acme.beside") }));
		const says = await installOf(sources, suite.source);
		assert.deepEqual(says.notes, ["acme.beside is off by default: it stays off"]);
		const config = (await server.host.registry(ServerRuntime, context)).value;
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { on: ["acme.beside"] } }));
		await config.config.reconcile(context);
		// The queue's turn that takes the file comes before a change asked for now.
		const [second] = (await sources.install(says, [], context)).changes;
		assert.match(second?.outcome.kind === "refused" ? second.outcome.why : "", again);
		assert.deepEqual((await listing(sources)).sources, []);
	});

	// Astra, ERNDL-2015 round 2: the switch made after the lookup was reversed without a word.
	it("nothing a switch made since the lookup decides otherwise: look again, and it is said", async () => {
		const marks = await repository("marks", plugin("acme.marks"));
		const polls = await repository("polls", requiring("acme.polls", { "acme.marks": { source: marks.source } }));
		const { server, sources } = await serve();
		const old = await installOf(sources, polls.source);
		assert.deepEqual(old.notes, []);
		await sources.install(await installOf(sources, marks.source), [], context);
		await turn(server, "acme.marks", false);
		const [listed] = (await listing(sources)).sources;
		await sources.submit([{ kind: "remove", source: listed!.source, revision: listed!.revision }], context);
		const [change] = (await sources.install(old, [], context)).changes;
		assert.match(change?.outcome.kind === "refused" ? change.outcome.why : "", /were switched since you looked/);
		const again = await installOf(sources, polls.source);
		assert.deepEqual(again.notes, ["acme.marks was turned off here before: turned on with this install"]);
		await sources.install(again, [], context);
		assert.deepEqual(await switchOf(server, "acme.marks"), { on: true, from: "app" });
	});

	// Astra 6, ERNDL-2015: turned on by a change of its own, which a stop in between lost.
	it("is on from the install's own commit: over a restart too; one taken back leaves no switch", async () => {
		const marks = await repository("marks", off("acme.marks"));
		const { server, sources } = await serve();
		const polls = await repository("polls", requiring("acme.polls", { "acme.marks": { source: marks.source } }));
		const blocked = await installOf(sources, polls.source);
		const blocker = join(server.dataDir, "plugin-sources", blocked.required[0]?.staged.link ?? "");
		await writeFile(blocker, "not a link");
		await sources.install(blocked, [], context);
		await rm(blocker);
		// Installed by itself, it is off: what was taken back left no switch behind.
		await sources.install(await installOf(sources, marks.source), [], context);
		assert.deepEqual(await switchOf(server, "acme.marks"), { on: false, from: "default" });
		const listed = (await listing(sources)).sources[0];
		await sources.submit(
			[{ kind: "remove", source: blocked.required[0]!.staged.source, revision: listed?.revision ?? 0 }],
			context,
		);
		await sources.install(await installOf(sources, polls.source), [], context);
		assert.deepEqual(await switchOf(server, "acme.marks"), { on: true, from: "app" });
		const restarted = await server.restart(context);
		t = restarted;
		await listing(await sourcesOf(restarted));
		assert.deepEqual(await switchOf(restarted, "acme.marks"), { on: true, from: "app" });
	});
});

describe("an install whose way back fails too", () => {
	afterEach(() => {
		mock.restoreAll();
		syncBuiltinESMExports();
	});

	/** acme.polls bringing acme.votes 2 (here at 1) and acme.marks, whose link can't be made. */
	async function blocked() {
		const votes = await repository("votes", plugin("acme.votes"));
		const marks = await repository("marks", plugin("acme.marks"));
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, votes.source), [], context);
		await votes.commit(plugin("acme.votes", "2.0.0"));
		const polls = await repository(
			"polls",
			requiring("acme.polls", {
				"acme.votes": { source: votes.source, atLeast: "2.0.0" },
				"acme.marks": { source: marks.source },
			}),
		);
		const install = await installOf(sources, polls.source);
		const [update, add] = install.required;
		const root = join(server.dataDir, "plugin-sources");
		await writeFile(join(root, add?.staged.link ?? ""), "not a link");
		return {
			server,
			sources,
			install,
			votes,
			link: join(root, update?.staged.link ?? ""),
			blocker: join(root, add?.staged.link ?? ""),
		};
	}

	/** acme.votes's version as listed, after an Apply, and after a restart. */
	async function versions(server: TestServer, blocker: string) {
		await rm(blocker);
		await server.apply(context);
		const applied = await versionOf(server, "acme.votes");
		const restarted = await server.restart(context);
		t = restarted;
		await listing(await sourcesOf(restarted));
		return [applied, await versionOf(restarted, "acme.votes")];
	}

	// Astra 2, ERNDL-2015: the loop stopped at the copy, before the next link was put back.
	it("puts every link back before it deletes a copy, one that can't be deleted holding back nothing", async () => {
		const { server, sources, install, blocker } = await blocked();
		const real = fs.rm;
		const first = join(server.dataDir, "plugin-copies", install.asked.copy ?? "");
		mock.method(fs, "rm", async (path: string, options: object) => {
			if (path === first) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
			return real(path, options);
		});
		syncBuiltinESMExports();
		const submitted = await sources.install(install, [], context);
		mock.restoreAll();
		syncBuiltinESMExports();
		for (const { outcome } of submitted.changes) assert.equal(outcome.kind, "failed");
		assert.deepEqual(await versions(server, blocker), ["1.0.0", "1.0.0"]);
	});

	// Astra, ERNDL-2015 round 2: one update stayed without what it requires, the switches of the rest undone.
	it("stands whole when a link can't be put back: what failed is pending, and made by the next start", async () => {
		const votes = await repository("votes", plugin("acme.votes"));
		const marks = await repository("marks", off("acme.marks"));
		const { server, sources } = await serve();
		await sources.install(await installOf(sources, votes.source), [], context);
		await votes.commit(requiring("acme.votes", { "acme.marks": { source: marks.source } }, "2.0.0"));
		const polls = await repository(
			"polls",
			requiring("acme.polls", { "acme.votes": { source: votes.source, atLeast: "2.0.0" } }),
		);
		const install = await installOf(sources, polls.source);
		const [update, add] = install.required;
		const root = join(server.dataDir, "plugin-sources");
		const blocker = join(root, add?.staged.link ?? "");
		await writeFile(blocker, "not a link");
		const real = fs.rename;
		let flips = 0;
		mock.method(fs, "rename", async (from: string, to: string) => {
			if (to === join(root, update?.staged.link ?? "") && ++flips === 2) throw new Error("EBUSY");
			return real(from, to);
		});
		syncBuiltinESMExports();
		const submitted = await sources.install(install, [], context);
		mock.restoreAll();
		syncBuiltinESMExports();
		assert.deepEqual(
			submitted.changes.map(({ outcome }) => outcome.kind),
			["installed", "updated", "pending"],
		);
		const pending = submitted.changes[2]?.outcome;
		assert.match(
			pending?.kind === "pending" ? pending.why : "",
			/its link could not change: .*; the rest is installed, as it could not be taken back: retry this one, or restart Pi$/,
		);
		const versions = async (now: TestServer) =>
			Promise.all(["acme.polls", "acme.votes", "acme.marks"].map((name) => versionOf(now, name)));
		assert.deepEqual(await versions(server), ["1.0.0", "2.0.0", undefined]);
		await rm(blocker);
		await server.apply(context);
		assert.deepEqual(await versions(server), ["1.0.0", "2.0.0", undefined], "an Apply finds what is listed");
		const restarted = await server.restart(context);
		t = restarted;
		await listing(await sourcesOf(restarted));
		assert.deepEqual(await versions(restarted), ["1.0.0", "2.0.0", "1.0.0"]);
		assert.equal((await switchOf(restarted, "acme.marks"))?.on, true, "turned on, as it was shown");
	});

	// Astra, ERNDL-2015 round 2: the old copy couldn't be read for a moment, and its link was removed.
	it("puts a link back where it pointed without reading the copy there", async () => {
		const { server, sources, install, blocker } = await blocked();
		const earlier = (await listing(sources)).sources[0];
		const old = await readlink(join(server.dataDir, "plugin-sources", earlier?.repository ?? ""));
		const real = fs.stat;
		mock.method(fs, "stat", async (path: string, ...rest: []) => {
			if (path.startsWith(dirname(old))) throw Object.assign(new Error("EIO"), { code: "EIO" });
			return real(path, ...rest);
		});
		syncBuiltinESMExports();
		const submitted = await sources.install(install, [], context);
		mock.restoreAll();
		syncBuiltinESMExports();
		for (const { outcome } of submitted.changes) assert.equal(outcome.kind, "failed");
		assert.deepEqual(await versions(server, blocker), ["1.0.0", "1.0.0"]);
	});
});

describe("the device policy and a source brought along", () => {
	// Astra 4, ERNDL-2015: only a missing one was checked.
	it("refuses a required plugin it denies that is here, or in the repository asked for itself", async (test) => {
		const admin = await temp();
		await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins: { deny: ["acme.votes"] } }));
		const server = await testServer(
			{ admin: { folder: admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
			context,
		);
		test.after(() => server.close(context));
		const sources = await sourcesOf(server);
		await listing(sources);
		const denied = "acme.votes, which acme.polls requires, is denied by the device policy";
		const from = { "acme.votes": { source: "npm:never-asked" } };
		const both = await temp();
		await write(both, {
			"package.json": JSON.stringify({ name: "both", version: "1.0.0", chord: { plugins: ["*"] } }),
			...Object.fromEntries(
				Object.entries(requiring("acme.polls", from)).map(([path, text]) => [`polls/${path}`, text]),
			),
			...Object.fromEntries(Object.entries(plugin("acme.votes")).map(([path, text]) => [`votes/${path}`, text])),
		});
		const together = await sources.stageInstall(both, context);
		assert.equal(together.kind === "refused" ? together.why : together.kind, denied);
		await mkdir(server.userRoot, { recursive: true });
		await write(join(server.userRoot, "votes"), plugin("acme.votes"));
		await server.apply(context);
		const polls = await temp();
		await write(polls, requiring("acme.polls", from));
		const here = await sources.stageInstall(polls, context);
		assert.equal(here.kind === "refused" ? here.why : here.kind, denied);
	});

	it("refuses one its allowSources leaves out, and one whose plugin it denies; nothing is kept", async (test) => {
		const admin = await temp();
		const plugins = {
			allowSources: [{ git: "git.test/acme/polls-*" }, { git: "git.test/acme/marks-*" }],
			deny: ["acme.marks"],
		};
		await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins }));
		const server = await testServer(
			{ admin: { folder: admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
			context,
		);
		test.after(() => server.close(context));
		const sources = await sourcesOf(server);
		await listing(sources);
		const said = async (required: string) => {
			const { source } = await repository(required, plugin(`acme.${required}`));
			const polls = await repository("polls", requiring("acme.polls", { [`acme.${required}`]: { source } }));
			// Alone it is admitted: only what it brings along is not.
			await sources.discard(staged(await sources.stage(polls.source, undefined, context)), context);
			const result = await sources.stageInstall(polls.source, context);
			assert.deepEqual(await readdir(join(server.dataDir, "plugin-copies")), []);
			return result.kind === "refused" ? result.why : result.kind;
		};
		assert.match(
			await said("votes"),
			/^acme\.votes, which acme\.polls requires: git:git\.test\/acme\/votes-\d+: not allowed by device policy$/,
		);
		assert.equal(await said("marks"), "acme.marks, which acme.polls requires, is denied by the device policy");
	});
});
