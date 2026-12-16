// Plugin sources on a real server (`src/plugin-sources/plugin-sources.ts`, `ServerRuntime.plugins.sources`): a staged
// source submitted takes its turn in the plugins' change queue, where it is checked again, committed in one transaction
// and linked; its plugins are discovered and rolled out. Removal unlinks (a folder source's folder untouched); a
// stale or doubled change is refused with nothing written; an update keeps the old copy until the next start, whose
// sweep removes it; the start links from the records (a link lost meanwhile comes back, a folder gone is missing); a
// `pi.json` entry is listed from the file; a startup commit the server's close cancels ends quietly. Git through
// `file://` bare repositories (git's `insteadOf`); no network.
// Each case its own server: every case changes the sources, which the others would see.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FollowAttach, type PluginSourceKey } from "@earendil-works/p4/v1";
import {
	type PluginSources,
	ServerRuntime,
	type SourcesListing,
	type Staged,
	type StageResult,
} from "@earendil-works/p4/v1/server";
import { type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { symlinkName } from "../../src/plugin-sources/source.ts";
import { onlyBuiltIns } from "../support.ts";

/** Folders made by this file, removed after. */
const made: string[] = [];
after(async () => {
	for (const dir of made) await rm(dir, { recursive: true, force: true });
});

/** A new temporary folder (its real path). */
async function temp(): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-sources-")));
	made.push(dir);
	return dir;
}

/** Writes `files` under `dir`. */
async function write(dir: string, files: Readonly<Record<string, string>>): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(dir, path)), { recursive: true });
		await writeFile(join(dir, path), text);
	}
}

/** A one-plugin repository's files: `plugin.json` naming `name` at `version`, and a server facet; no dependencies. */
function plugin(name: string, version = "1.0.0"): Record<string, string> {
	return {
		"plugin.json": JSON.stringify({ name, version, title: name, description: `The ${name} plugin.` }),
		"server.ts": 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n',
	};
}

let t: TestServer | undefined;
afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

/** A server with no built-in plugin; its plugin sources. */
async function serve(dataDir?: string): Promise<{ readonly server: TestServer; readonly sources: PluginSources }> {
	const server = await testServer(
		{ leaveOut: onlyBuiltIns(), bases: "installed", ...(dataDir === undefined ? {} : { dataDir }) },
		context,
	);
	t = server;
	const sources = (await server.host.registry(ServerRuntime, context)).value.plugins.sources;
	return { server, sources };
}

/** The first value of `attach` that `holds`: followed until then. */
function followed<T>(attach: FollowAttach<T>, holds: (value: T) => boolean): Promise<T> {
	return new Promise((resolve, reject) => {
		let detach: (() => void) | undefined;
		let done = false;
		const check = (value: T) => {
			if (done || !holds(value)) return;
			done = true;
			detach?.();
			resolve(value);
		};
		attach(
			{
				advance: (call) => {
					// A followed value of `attach`'s type.
					if (call.kind === "value") check(call.value as T);
				},
				end: () => reject(new Error("the followed value ended")),
			},
			context,
		).then((attached) => {
			detach = attached?.detach;
			if (done) detach?.();
			else if (attached !== undefined) check(attached.value);
		}, reject);
	});
}

/** The sources' list once it is ready and `holds` (every ready list when not given). */
async function listing(
	sources: PluginSources,
	holds: (list: ReadyListing) => boolean = () => true,
): Promise<ReadyListing> {
	return (await followed(sources.listed, (list) => list.kind === "ready" && holds(list))) as ReadyListing;
}

/** A ready list of the sources. */
type ReadyListing = Extract<SourcesListing, { kind: "ready" }>;

/** `result` as staged, failing the test otherwise. */
function staged(result: StageResult): Staged {
	assert.equal(result.kind, "staged", result.kind === "staged" ? "" : result.why);
	return result as Staged;
}

describe("a folder source", () => {
	it("is added: committed, linked, rolled out; listed as the app's", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const { server, sources } = await serve();
		const submitted = await sources.submit(
			[{ kind: "add", staged: staged(await sources.stage(`dir:${folder}`, undefined, context)), turnOn: [] }],
			context,
		);
		assert.deepEqual(submitted.changes, [
			{
				source: `dir:${folder}`,
				label: folder,
				outcome: { kind: "installed", artifact: { kind: "dir", path: folder } },
			},
		]);
		assert.equal(submitted.rollout.kind, "applied");
		const link = symlinkName(`dir:${folder}` as PluginSourceKey);
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		await followed(runtime.plugins.discovery, (rows) => rows.plugins.some(({ plugin }) => plugin === link));
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), [link]);
		const list = await listing(sources);
		assert.deepEqual(
			list.sources.map(({ source, layer, case: kind, repository, revision }) => ({
				source,
				layer,
				kind,
				repository,
				revision,
			})),
			[{ source: `dir:${folder}`, layer: "app", kind: "current", repository: link, revision: 1 }],
		);
	});

	it("is removed: unlinked, its folder untouched; a stale revision or a second add is refused, nothing written", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const { server, sources } = await serve();
		const first = staged(await sources.stage(`dir:${folder}`, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		const again = staged(await sources.stage(`dir:${folder}`, undefined, context));
		const doubled = await sources.submit([{ kind: "add", staged: again, turnOn: [] }], context);
		assert.deepEqual(doubled.rollout, { kind: "none" });
		assert.match(
			doubled.changes[0]?.outcome.kind === "refused" ? doubled.changes[0].outcome.why : "",
			/listed already/,
		);
		const key = `dir:${folder}` as PluginSourceKey;
		const stale = await sources.submit([{ kind: "remove", source: key, revision: 7 }], context);
		assert.equal(stale.changes[0]?.outcome.kind, "refused");
		const removed = await sources.submit([{ kind: "remove", source: key, revision: 1 }], context);
		assert.deepEqual(removed.changes[0]?.outcome, { kind: "removed" });
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), []);
		assert.deepEqual((await readdir(folder)).sort(), ["plugin.json", "server.ts"]);
		assert.deepEqual((await listing(sources)).sources, []);
	});

	it("is linked again at a start when its link was lost, and listed missing when its folder is gone", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const first = await serve();
		await first.sources.submit(
			[{ kind: "add", staged: staged(await first.sources.stage(`dir:${folder}`, undefined, context)), turnOn: [] }],
			context,
		);
		const link = symlinkName(`dir:${folder}` as PluginSourceKey);
		const restarted = await first.server.restart(context);
		t = restarted;
		await unlink(join(restarted.dataDir, "plugin-sources", link));
		const again = await restarted.restart(context);
		t = again;
		assert.deepEqual(await readdir(join(again.dataDir, "plugin-sources")), [link]);
		await rm(folder, { recursive: true });
		const gone = await again.restart(context);
		t = gone;
		const sources = (await gone.host.registry(ServerRuntime, context)).value.plugins.sources;
		const list = await listing(sources);
		assert.deepEqual(
			list.sources.map(({ state }) => state),
			[{ kind: "missing" }],
		);
		assert.deepEqual(await readdir(join(gone.dataDir, "plugin-sources")), []);
	});

	it("is refused when one of its plugins claims a name a running plugin holds: the candidate check, nothing written", async () => {
		const first = await temp();
		const second = await temp();
		await write(first, plugin("ana.mine"));
		await write(second, plugin("ana.mine"));
		const { server, sources } = await serve();
		await sources.submit(
			[{ kind: "add", staged: staged(await sources.stage(`dir:${first}`, undefined, context)), turnOn: [] }],
			context,
		);
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const link = symlinkName(`dir:${first}` as PluginSourceKey);
		await followed(runtime.plugins.discovery, (rows) => rows.plugins.some(({ plugin }) => plugin === link));
		const clash = await sources.submit(
			[{ kind: "add", staged: staged(await sources.stage(`dir:${second}`, undefined, context)), turnOn: [] }],
			context,
		);
		assert.deepEqual(clash.rollout, { kind: "none" });
		assert.match(
			clash.changes[0]?.outcome.kind === "refused" ? clash.changes[0].outcome.why : "",
			/"ana.mine" is also claimed by/,
		);
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), [link]);
	});
});

/**
 * A git repository holding `files` on branch `main`, served as `https://git.test/acme/<name>`: git's `insteadOf`
 * (through `GIT_CONFIG_*` in this process's environment, which the server's commands inherit) maps it to a local bare
 * repository.
 */
async function gitRepository(name: string, files: Readonly<Record<string, string>>) {
	const work = await temp();
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
			cwd: work,
			encoding: "utf8",
		}).trim();
	git("init", "--quiet", "--initial-branch=main");
	await write(work, files);
	git("add", "--all");
	git("commit", "--quiet", "--message", "one");
	const served = await temp();
	execFileSync("git", ["clone", "--quiet", "--bare", work, join(served, name)]);
	const index = Number(process.env.GIT_CONFIG_COUNT ?? "0");
	process.env[`GIT_CONFIG_KEY_${index}`] = `url.file://${join(served, name)}.insteadOf`;
	process.env[`GIT_CONFIG_VALUE_${index}`] = `https://git.test/acme/${name}`;
	process.env.GIT_CONFIG_COUNT = String(index + 1);
	const commit = async (more: Readonly<Record<string, string>>) => {
		await write(work, more);
		git("add", "--all");
		git("commit", "--quiet", "--message", "more");
		git("push", "--quiet", "--force", join(served, name), "refs/heads/main");
	};
	return { source: `git:git.test/acme/${name}`, commit, head: () => git("rev-parse", "HEAD") };
}

describe("a git source", () => {
	it("is installed from a copy, updated to a new copy (the old one kept until the next start, then swept)", async () => {
		const repository = await gitRepository("polls", plugin("acme.polls"));
		const { server, sources } = await serve();
		const first = staged(await sources.stage(`${repository.source}@main`, undefined, context));
		const added = await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		assert.equal(added.changes[0]?.outcome.kind, "installed");
		const copies = join(server.dataDir, "plugin-copies");
		assert.deepEqual(await readdir(copies), [first.copy]);
		await repository.commit(plugin("acme.polls", "1.1.0"));
		const next = staged(await sources.stage(`${repository.source}@main`, undefined, context));
		const updated = await sources.submit([{ kind: "update", staged: next }], context);
		assert.deepEqual(updated.changes[0]?.outcome, {
			kind: "updated",
			from: first.artifact,
			to: next.artifact,
		});
		assert.deepEqual((await readdir(copies)).sort(), [first.copy, next.copy].sort());
		const list = await listing(sources);
		assert.deepEqual(list.sources[0]?.boundary, [{ plugin: "acme.polls", version: "1.0.0" }]);
		const restarted = await server.restart(context);
		t = restarted;
		await listing((await restarted.host.registry(ServerRuntime, context)).value.plugins.sources);
		assert.deepEqual(await readdir(copies), [next.copy]);
		const record = JSON.parse(await readFile(join(copies, next.copy ?? "", "copy.json"), "utf8"));
		assert.equal(record.artifact.commit, repository.head());
	});
});

describe("a pi.json source", () => {
	it("is listed from the file as a request to resolve, and is current once followed", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.listed"));
		const { server, sources } = await serve();
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { sources: [folder] } }));
		const key = `dir:${folder}` as PluginSourceKey;
		const listed = await listing(sources, (list) => list.sources.some((source) => source.source === key));
		const entry = listed.sources.find((source) => source.source === key);
		assert.deepEqual([entry?.layer, entry?.case, entry?.revision], ["file", "changed", 0]);
		const followed = await sources.submit(
			[
				{
					kind: "follow",
					source: key,
					staged: staged(await sources.stage(entry?.request ?? "", undefined, context)),
					revision: 0,
				},
			],
			context,
		);
		assert.equal(followed.changes[0]?.outcome.kind, "installed");
		await listing(sources, (list) =>
			list.sources.some((source) => source.source === key && source.case === "current"),
		);
	});
});

describe("the startup commit", () => {
	it("cancelled by the server's close, ends quietly: no error", async () => {
		const { server } = await serve();
		// Closed at once: the commit (the queue's first turn, once the plugins loaded) is still under way.
		await server.close(context);
		assert.deepEqual(server.errors, []);
	});
});
