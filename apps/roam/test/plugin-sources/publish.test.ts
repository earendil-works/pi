// Plugin sources on a real server (`src/plugin-sources/plugin-sources.ts`, `ServerRuntime.plugins.sources`): a staged
// source submitted takes its turn in the plugins' change queue, where it is checked again, committed in one transaction
// and linked; its plugins are discovered and rolled out. Removal unlinks (a folder source's folder untouched); a
// stale or doubled change is refused with nothing written; an update keeps the old copy until the next start, whose
// sweep removes it; the start links from the records (a link lost meanwhile comes back, a folder gone is missing); a
// `pi.json` entry is listed from the file; a startup commit the server's close cancels ends quietly. Git through
// `file://` bare repositories (git's `insteadOf`); no network. A failure is remembered only for a source that needs
// work: one running what its list asks stays ready after a failed staging.
// Each case its own server: every case changes the sources, which the others would see.

import assert from "node:assert/strict";
import fs, { readdir, readFile, readlink, rm, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { after, afterEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type PluginSourceKey, withCancel } from "@earendil-works/pi-roam/v1";
import {
	type ListedState,
	type PluginSources,
	ServerRuntime,
	type SourcesListing,
} from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { symlinkName } from "../../src/plugin-sources/source.ts";
import {
	folders,
	followed,
	gitRepository,
	listing,
	plugin,
	serveSources,
	sourcesOf,
	staged,
	write,
} from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

/** A server with no built-in plugin (closed after the case); its plugin sources. */
async function serve(dataDir?: string): Promise<{ readonly server: TestServer; readonly sources: PluginSources }> {
	const served = await serveSources(dataDir);
	t = served.server;
	return served;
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
		// Both previewed while neither runs (a preview refuses a name a running plugin holds already).
		const one = staged(await sources.stage(`dir:${first}`, undefined, context));
		const other = staged(await sources.stage(`dir:${second}`, undefined, context));
		await sources.submit([{ kind: "add", staged: one, turnOn: [] }], context);
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		const link = symlinkName(`dir:${first}` as PluginSourceKey);
		await followed(runtime.plugins.discovery, (rows) => rows.plugins.some(({ plugin }) => plugin === link));
		const clash = await sources.submit([{ kind: "add", staged: other, turnOn: [] }], context);
		assert.deepEqual(clash.rollout, { kind: "none" });
		assert.match(
			clash.changes[0]?.outcome.kind === "refused" ? clash.changes[0].outcome.why : "",
			/"ana.mine" is also claimed by/,
		);
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), [link]);
		// Previewed now, the same clash is refused before any confirm.
		const late = await sources.stage(`dir:${second}`, undefined, context);
		assert.match(late.kind === "refused" ? late.why : late.kind, /"ana.mine" is also claimed by/);
	});
});

describe("a git source", () => {
	it("is installed from a copy, updated to a new copy (the old one kept until the next start, then swept)", async () => {
		const repository = await gitRepository("polls", plugin("acme.polls"), temp);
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

describe("the turn owns what it publishes", () => {
	it("a caller that stops waiting once the commit is listed keeps the committed copy and its link", async () => {
		const repository = await gitRepository("cancel", plugin("ana.cancel"), temp);
		const { server, sources } = await serve();
		await listing(sources);
		const first = staged(await sources.stage(repository.source, undefined, context));
		const caller = withCancel(context);
		// The commit is listed inside the turn, before its rollout: the caller leaves then.
		const watch = await sources.listed(
			{
				advance: (call) => {
					// The sources' list, as `listed` follows it.
					const list = call.kind === "value" ? (call.value as SourcesListing) : undefined;
					if (list?.kind === "ready" && list.sources.length > 0) caller.cancel(new Error("the caller left"));
				},
				end: () => {},
			},
			context,
		);
		try {
			await assert.rejects(sources.submit([{ kind: "add", staged: first, turnOn: [] }], caller.context), /left/);
			const link = join(server.dataDir, "plugin-sources", first.link);
			assert.equal(await readlink(link), join(server.dataDir, "plugin-copies", first.copy ?? "", "package"));
			assert.ok((await stat(link).catch(() => undefined))?.isDirectory() === true, "the committed copy is there");
		} finally {
			watch?.detach();
		}
	});
});

describe("a record's revision", () => {
	it("a stale removal never removes a new install of the same source", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const { server, sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		const stale = { kind: "remove", source: first.source, revision: 1 } as const;
		await sources.submit([stale], context);
		const again = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "add", staged: again, turnOn: [] }], context);
		assert.equal((await sources.submit([stale], context)).changes[0]?.outcome.kind, "refused");
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), [first.link]);
	});
});

describe("a submission stopped before its turn", () => {
	it("discards every copy of its batch, also those it didn't reach yet", async () => {
		const { server, sources } = await serve();
		const updates = [];
		for (const name of ["uno", "dos"]) {
			const repository = await gitRepository(name, plugin(`ana.${name}`), temp);
			const first = staged(await sources.stage(repository.source, undefined, context));
			await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
			await repository.commit(plugin(`ana.${name}`, "2.0.0"));
			updates.push({
				kind: "update",
				staged: staged(await sources.stage(repository.source, undefined, context)),
			} as const);
		}
		const caller = withCancel(context);
		const submission = sources.submit(updates, caller.context);
		caller.cancel(new Error("the caller left"));
		await assert.rejects(submission, /left/);
		const copies = await readdir(join(server.dataDir, "plugin-copies"));
		assert.deepEqual(
			updates.filter(({ staged: each }) => copies.includes(each.copy ?? "")).map(({ staged: each }) => each.label),
			[],
			"no copy of the batch left",
		);
	});
});

describe("failure memory", () => {
	it("a dependency install's failure counts for the inputs it was staged with, never replacing a current one", async () => {
		const repository = await gitRepository("late", plugin("ana.late"), temp);
		const { server, sources } = await serve();
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		await writeFile(file, JSON.stringify({ plugins: { sources: [repository.source] } }));
		await config.reconcile(context);
		const first = staged(await sources.stage(repository.source, undefined, context));
		let current: ListedState | undefined;
		// The install's last write fails, once pi.json moved on and a staging for it failed (the newer failure).
		const real = fs.rename;
		mock.method(fs, "rename", async (from: string, to: string) => {
			if (to !== join(server.dataDir, "plugin-copies", first.copy ?? "", "copy.json")) return real(from, to);
			await writeFile(file, JSON.stringify({ plugins: { sources: [repository.source], updateChecks: false } }));
			await config.reconcile(context);
			repository.unreachable();
			await sources.stage(repository.source, undefined, context);
			current = (await listing(sources)).sources[0]?.state;
			throw new Error("the install's record could not be written");
		});
		syncBuiltinESMExports();
		try {
			await sources.submit([{ kind: "follow", source: first.source, revision: 0, staged: first }], context);
		} finally {
			mock.restoreAll();
			syncBuiltinESMExports();
		}
		assert.equal(current?.kind, "failed");
		assert.deepEqual((await listing(sources)).sources[0]?.state, current, "the newer failure stays");
	});

	it("a failed look at another request of the same source never replaces the listed request's failure", async () => {
		const repository = await gitRepository("moved", plugin("ana.moved"), temp);
		const { server, sources } = await serve();
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const listedRequest = `${repository.source}@current`;
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { sources: [listedRequest] } }));
		await config.reconcile(context);
		assert.equal((await sources.stage(listedRequest, undefined, context)).kind, "refused");
		const before = (await listing(sources)).sources[0]?.state;
		assert.equal(before?.kind, "failed");
		assert.equal((await sources.stage(`${repository.source}@other`, undefined, context)).kind, "refused");
		assert.deepEqual((await listing(sources)).sources[0]?.state, before, "the listed request's failure stays");
	});

	// Opus, ERNDL-1737 5a/5b review (M1): a failed update marked a running source "couldn't install", for good.
	it("a failed staging of a source that runs what its list asks leaves it ready: no work, no failure to remember", async () => {
		const repository = await gitRepository("probe", plugin("acme.probe"), temp);
		const { sources } = await serve();
		const first = staged(await sources.stage(`${repository.source}@main`, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		const before = (await listing(sources, (list) => list.sources[0]?.case === "current")).sources[0];
		// An update's staging of a commit the remote can't give (force-pushed away).
		const to = first.artifact.kind === "git" ? { ...first.artifact, commit: "0".repeat(40) } : first.artifact;
		assert.equal((await sources.stage(before?.request ?? "", to, context)).kind, "failed");
		assert.deepEqual((await listing(sources)).sources[0]?.state, { kind: "ready" });
	});

	// Final review (Astra 7): an update whose dependencies failed to install marked the running source failed.
	it("a failed dependency install of an update leaves the source that runs what its list asks ready", async () => {
		const repository = await gitRepository("deps", plugin("acme.deps"), temp);
		const { sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		const before = (await listing(sources, (list) => list.sources[0]?.case === "current")).sources[0];
		await repository.commit({
			...plugin("acme.deps", "2.0.0"),
			"package.json": JSON.stringify({ name: "deps", version: "2.0.0", dependencies: { gone: "file:gone.tgz" } }),
		});
		const next = staged(await sources.stage(before?.request ?? "", undefined, context));
		const result = await sources.submit([{ kind: "update", staged: next }], context);
		assert.deepEqual(
			result.changes.map(({ outcome }) => outcome.kind),
			["failed"],
		);
		const after = (await listing(sources)).sources[0];
		assert.deepEqual([after?.case, after?.state], ["current", { kind: "ready" }]);
	});
});

describe("one batch, one snapshot", () => {
	it("one source twice in one change: the second is refused, the first installed", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.once"));
		const { sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		const second = staged(await sources.stage(folder, undefined, context));
		const result = await sources.submit(
			[
				{ kind: "add", staged: first, turnOn: [] },
				{ kind: "add", staged: second, turnOn: [] },
			],
			context,
		);
		assert.deepEqual(
			result.changes.map(({ outcome }) => outcome.kind),
			["refused", "installed"],
		);
	});

	it("pi.json changing while another change of the batch is refused fences the whole batch: nothing written", async () => {
		const { server, sources } = await serve();
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		const listed = await temp();
		await write(listed, plugin("ana.file"));
		const other = await temp();
		await write(other, plugin("ana.other"));
		await sources.submit(
			[{ kind: "add", staged: staged(await sources.stage(other, undefined, context)), turnOn: [] }],
			context,
		);
		await writeFile(file, JSON.stringify({ plugins: { sources: [listed] } }));
		await config.reconcile(context);
		const first = staged(await sources.stage(listed, undefined, context));
		const again = staged(await sources.stage(other, undefined, context));
		// The second change is refused (listed already); while its copy is discarded, pi.json drops the first's entry.
		const discard = sources.discard.bind(sources);
		let moved = false;
		sources.discard = async (each, ctx) => {
			if (each.source === again.source && !moved) {
				moved = true;
				await unlink(file);
				await config.reconcile(context);
			}
			await discard(each, ctx);
		};
		const result = await sources.submit(
			[
				{ kind: "follow", source: first.source, revision: 0, staged: first },
				{ kind: "add", staged: again, turnOn: [] },
			],
			context,
		);
		assert.equal(result.changes.find((row) => row.source === first.source)?.outcome.kind, "refused");
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), [symlinkName(again.source)]);
	});

	it("a follow staged against an older revision of the record is refused", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.listed"));
		const { server, sources } = await serve();
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { sources: [folder] } }));
		await (await server.host.registry(ServerRuntime, context)).value.config.reconcile(context);
		const old = staged(await sources.stage(folder, undefined, context));
		const now = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "follow", source: now.source, revision: 0, staged: now }], context);
		const result = await sources.submit([{ kind: "follow", source: old.source, revision: 1, staged: old }], context);
		assert.equal(result.changes[0]?.outcome.kind, "refused");
	});
});

/** A folder source listed in `pi.json` and followed (committed, linked); the file, the config and the stage. */
async function listedInFile() {
	const folder = await temp();
	await write(folder, plugin("ana.mine"));
	const { server, sources } = await serve();
	const config = (await server.host.registry(ServerRuntime, context)).value.config;
	const file = join(server.dataDir, "pi.json");
	await writeFile(file, JSON.stringify({ plugins: { sources: [folder] } }));
	await config.reconcile(context);
	const first = staged(await sources.stage(folder, undefined, context));
	await sources.submit([{ kind: "follow", source: first.source, revision: 0, staged: first }], context);
	return { folder, server, sources, first, file, config };
}

describe("a dropped source", () => {
	it("a record the file drops is listed dropped, under its link and revision", async () => {
		const { sources, config, file, first } = await listedInFile();
		await unlink(file);
		await config.reconcile(context);
		const list = await listing(sources, (each) => each.sources.some((row) => row.case === "dropped"));
		assert.deepEqual(
			list.sources.map((row) => [row.source, row.case, row.repository, row.revision]),
			[[first.source, "dropped", first.link, 1]],
		);
	});

	it("a follow of the dropped record unlinks it and deletes the record; its folder untouched", async () => {
		const { server, sources, config, file, first, folder } = await listedInFile();
		await unlink(file);
		await config.reconcile(context);
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: 1, staged: undefined }],
			context,
		);
		assert.deepEqual(result.changes[0]?.outcome, { kind: "removed" });
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), []);
		assert.deepEqual((await listing(sources)).sources, []);
		assert.deepEqual(await readdir(folder), ["plugin.json", "server.ts"]);
	});

	it("a drop against another revision of the record is refused: the link stays", async () => {
		const { server, sources, config, file, first } = await listedInFile();
		await unlink(file);
		await config.reconcile(context);
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: 0, staged: undefined }],
			context,
		);
		assert.equal(result.changes[0]?.outcome.kind, "refused", "a drop against another revision is refused");
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), [first.link]);
	});

	it("a staged install whose entry was removed meanwhile is refused and its copy discarded", async () => {
		const repository = await gitRepository("stale", plugin("ana.stale"), temp);
		const { server, sources } = await serve();
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		await writeFile(file, JSON.stringify({ plugins: { sources: [repository.source] } }));
		await config.reconcile(context);
		const first = staged(await sources.stage(repository.source, undefined, context));
		await unlink(file);
		await config.reconcile(context);
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: 0, staged: first }],
			context,
		);
		assert.equal(result.changes[0]?.outcome.kind, "refused");
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-copies")), []);
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), []);
	});
});

describe("a follow without a stage", () => {
	it("never links a folder that is gone; the refusal is remembered for those inputs", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.gone"));
		const { server, sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await rm(folder, { recursive: true });
		await unlink(join(server.dataDir, "plugin-sources", first.link));
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: 1, staged: undefined }],
			context,
		);
		assert.equal(result.changes[0]?.outcome.kind, "refused");
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), []);
		const [row] = (await listing(sources, (list) => list.sources[0]?.state.kind === "failed")).sources;
		assert.equal(row?.state.kind, "failed");
	});
});

describe("a failed flip", () => {
	/** A git source added at its first commit, then a second commit staged for an update. */
	async function updateStaged(name: string) {
		const repository = await gitRepository(name, plugin(`ana.${name}`), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin(`ana.${name}`, "2.0.0"));
		const second = staged(await sources.stage(repository.source, undefined, context));
		const root = join(server.dataDir, "plugin-sources");
		const link = join(root, first.link);
		const running = await readlink(link);
		return {
			repository,
			server,
			sources,
			first,
			second,
			root,
			// Something that is no link at the link's name: Pi Roam won't replace it, so the flip fails.
			block: async () => {
				await unlink(link);
				await writeFile(link, "not a link");
			},
			// The old link back.
			unblock: async () => {
				await unlink(link);
				await symlink(running, link);
			},
		};
	}

	it("a link replacement that fails keeps the old artifact running and the new one as the committed target", async () => {
		const { sources, first, second, block } = await updateStaged("flip");
		await block();
		const result = await sources.submit([{ kind: "update", staged: second }], context);
		assert.equal(result.changes[0]?.outcome.kind, "pending");
		assert.equal(result.rollout.kind, "applied");
		const [row] = (await listing(sources, (list) => list.sources[0]?.pending !== null)).sources;
		assert.deepEqual(
			[row?.running, row?.wanted, row?.pending?.kind, row?.case],
			[first.artifact, second.artifact, "install", "exact_recovery"],
			"what ran before still runs, the committed one its target",
		);
	});

	it("a retry without a stage links the committed target", async () => {
		const { sources, first, second, root, server, block, unblock } = await updateStaged("retry");
		await block();
		await sources.submit([{ kind: "update", staged: second }], context);
		await unblock();
		const [row] = (await listing(sources)).sources;
		assert.equal(
			await readlink(join(root, first.link)),
			join(server.dataDir, "plugin-copies", first.copy ?? "", "package"),
		);
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: row?.revision ?? 0, staged: undefined }],
			context,
		);
		assert.deepEqual(result.changes[0]?.outcome, { kind: "retried", artifact: second.artifact });
		assert.equal(
			await readlink(join(root, first.link)),
			join(server.dataDir, "plugin-copies", second.copy ?? "", "package"),
		);
		const [after] = (await listing(sources)).sources;
		assert.deepEqual([after?.running, after?.pending, after?.case], [second.artifact, null, "current"]);
	});

	it("a retry of a pending install that no longer stands is refused: the request changed meanwhile", async () => {
		const { sources, second, server, repository, block, unblock } = await updateStaged("stands");
		await block();
		await sources.submit([{ kind: "update", staged: second }], context);
		await unblock();
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		await writeFile(
			join(server.dataDir, "pi.json"),
			JSON.stringify({ plugins: { sources: [`${repository.source}@main`] } }),
		);
		await config.reconcile(context);
		const [row] = (await listing(sources, (list) => list.sources[0]?.layer === "file")).sources;
		const result = await sources.submit(
			[{ kind: "follow", source: second.source, revision: row?.revision ?? 0, staged: undefined }],
			context,
		);
		assert.equal(result.changes[0]?.outcome.kind, "refused");
	});

	it("a publication that changes no link is no change: nothing owed", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.same"));
		const { sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: 1, staged: undefined }],
			context,
		);
		assert.deepEqual(result.changes[0]?.outcome, { kind: "retried", artifact: null });
		assert.deepEqual(result.rollout, { kind: "applied", record: null });
	});
});

describe("a folder source's identity", () => {
	it("a folder reached through a symlinked path is requested, keyed, listed and linked by its real path", async () => {
		const real = await temp();
		await write(real, plugin("ana.mine"));
		const alias = join(await temp(), "alias");
		await symlink(real, alias);
		const { server, sources } = await serve();
		const key = `dir:${real}` as PluginSourceKey;
		assert.deepEqual(
			sources.request(alias, undefined),
			{ kind: "request", source: key, label: real, request: key },
			"the alias's key is its real path",
		);
		const first = staged(await sources.stage(`dir:${alias}`, undefined, context));
		assert.deepEqual([first.source, first.request], [key, key]);
		const result = await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		assert.equal(result.changes[0]?.outcome.kind, "installed");
		const list = await listing(sources);
		assert.deepEqual(
			list.sources.map((row) => [row.source, row.case, row.revision]),
			[[key, "current", 1]],
		);
		t = await server.restart(context);
		const [row] = (await listing(await sourcesOf(t))).sources;
		assert.deepEqual([row?.source, row?.case], [key, "current"]);
		assert.equal(await readlink(join(t.dataDir, "plugin-sources", first.link)), real);
	});

	it("a pi.json entry written through a symlinked path is keyed by the real path", async () => {
		const real = await temp();
		await write(real, plugin("ana.mine"));
		const alias = join(await temp(), "alias");
		await symlink(real, alias);
		const { server, sources } = await serve();
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { sources: [alias] } }));
		const key = `dir:${real}` as PluginSourceKey;
		const list = await listing(sources, (each) => each.sources.length > 0);
		assert.deepEqual(
			list.sources.map((row) => [row.source, row.request, row.layer]),
			[[key, key, "file"]],
		);
	});

	it("a folder changed after its preview is refused at the turn: look it up again", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const { server, sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		await write(folder, plugin("ana.other"));
		const result = await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		assert.match(
			result.changes[0]?.outcome.kind === "refused" ? result.changes[0].outcome.why : "",
			/source changed since you looked/,
			"a changed folder is refused",
		);
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), []);
	});
});

describe("reports and marks", () => {
	/** `server`'s report of pi.json now (every declared reporter heard, or the wait's bound). */
	async function piReport(server: TestServer) {
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const report = (await config.reports(context)).find((each) => each.name === "pi.json");
		assert.ok(report !== undefined, "pi.json is reported");
		return report;
	}

	it("a followed pi.json entry is reported applied by the plugin sources, a reporter pi.json declares", async () => {
		const { server } = await listedInFile();
		const report = await piReport(server);
		assert.deepEqual(report.pending, []);
		// The report shows the entry where pi.json's display shows its part (`/plugins/sources`).
		const entry = report.entries.find((each) => each.reporter === "pi.plugin-sources");
		assert.deepEqual([entry?.at, entry?.status], ["/plugins/sources", "applied"]);
	});

	it("an entry whose staging failed is reported not applied, under the generation then", async () => {
		const empty = await temp();
		const { server, sources } = await serve();
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { sources: [empty] } }));
		await (await server.host.registry(ServerRuntime, context)).value.config.reconcile(context);
		assert.equal((await sources.stage(empty, undefined, context)).kind, "refused");
		const entry = (await piReport(server)).entries.find((each) => each.reporter === "pi.plugin-sources");
		assert.deepEqual(
			[entry?.status, entry?.text],
			["not-applied", `${empty}: holds no plugin (no package.json or facet file at its top or in src/)`],
		);
	});

	it("a folder source whose dependencies changed is listed so once Chord marks it, and an Apply accepts the author's install", async () => {
		const folder = await temp();
		const ran = join(await temp(), "ran");
		/** The package `left-pad` at `version` as npm would install it, its function answering that version. */
		const leftPad = (version: string) => ({
			"node_modules/left-pad/package.json": JSON.stringify({ name: "left-pad", version, main: "index.js" }),
			"node_modules/left-pad/index.js": `module.exports = () => ${JSON.stringify(version)};\n`,
		});
		await write(folder, {
			...plugin("ana.deps"),
			"package.json": JSON.stringify({ dependencies: { "left-pad": "1.0.0" } }),
			...leftPad("1.0.0"),
			// The facet writes what its dependency answers where the test reads it (outside the folder: no edit of it).
			"server.ts": [
				'import { writeFileSync } from "node:fs";',
				'import { defineFacet } from "@earendil-works/pi-roam/v1";',
				'import leftPad from "left-pad";',
				`export default defineFacet(() => writeFileSync(${JSON.stringify(ran)}, leftPad()));`,
			].join("\n"),
		});
		const { server, sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		// Restarted: Chord counts the folder's package as installed as found.
		t = await server.restart(context);
		const restarted = await sourcesOf(t);
		await listing(restarted);
		assert.equal(await readFile(ran, "utf8"), "1.0.0");
		await writeFile(join(folder, "package.json"), JSON.stringify({ dependencies: { "left-pad": "1.3.0" } }));
		const [row] = (await listing(restarted, (list) => list.sources[0]?.state.kind === "deps_changed")).sources;
		assert.deepEqual(row?.state, { kind: "deps_changed", next: "apply" });
		// The author's own `npm install`, which nothing watches: the Apply takes it as done and builds from it.
		await write(folder, leftPad("1.3.0"));
		await t.apply(context);
		assert.equal(await readFile(ran, "utf8"), "1.3.0");
		const [applied] = (await listing(restarted, (list) => list.sources[0]?.state.kind === "ready")).sources;
		assert.deepEqual(applied?.state, { kind: "ready" });
	});
});

describe("a folder path that can't be looked at", () => {
	/** A path through a regular file (ENOTDIR), a symlink loop (ELOOP) and a regular file. */
	async function badPaths(): Promise<{ readonly notDir: string; readonly loop: string; readonly file: string }> {
		const dir = await temp();
		await writeFile(join(dir, "file"), "x");
		await symlink(join(dir, "loop"), join(dir, "loop"));
		return { notDir: join(dir, "file", "x"), loop: join(dir, "loop"), file: join(dir, "file") };
	}

	it("is answered a request at its written path, never thrown", async () => {
		const { notDir, loop } = await badPaths();
		const { sources } = await serve();
		for (const path of [notDir, loop]) {
			assert.deepEqual(sources.request(path, undefined), {
				kind: "request",
				source: `dir:${path}`,
				label: path,
				request: `dir:${path}`,
			});
		}
	});

	it("is refused by the staging with its reason, and so is a file", async () => {
		const { notDir, file } = await badPaths();
		const { sources } = await serve();
		const refusal = async (path: string) => {
			const result = await sources.stage(`dir:${path}`, undefined, context);
			return result.kind === "refused" ? result.why : result.kind;
		};
		assert.match(await refusal(notDir), /can't be looked at \(ENOTDIR\)/);
		assert.match(await refusal(file), /is no folder/);
	});

	it("as a pi.json entry leaves the file followed: a later entry is listed", async () => {
		const { notDir } = await badPaths();
		const good = await temp();
		await write(good, plugin("ana.good"));
		const { server, sources } = await serve();
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		await writeFile(file, JSON.stringify({ plugins: { sources: [notDir] } }));
		await config.reconcile(context);
		await writeFile(file, JSON.stringify({ plugins: { sources: [notDir, good] } }));
		await config.reconcile(context);
		const list = await listing(sources, (each) => each.sources.some((row) => row.source === `dir:${good}`));
		assert.deepEqual(list.sources.map((row) => row.source).sort(), [`dir:${good}`, `dir:${notDir}`].sort());
		assert.deepEqual(server.errors, []);
	});

	it("as a pi.json entry doesn't fail the start", async () => {
		const { notDir } = await badPaths();
		const { server } = await serve();
		await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ plugins: { sources: [notDir] } }));
		t = await server.restart(context);
		const list = await listing(await sourcesOf(t));
		assert.deepEqual(
			list.sources.map((row) => [row.source, row.case]),
			[[`dir:${notDir}`, "changed"]],
		);
	});
});

describe("one staging given twice", () => {
	it("the second change is refused and the first keeps its copy: published whole", async () => {
		const repository = await gitRepository("twice", plugin("ana.twice"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin("ana.twice", "2.0.0"));
		const next = staged(await sources.stage(repository.source, undefined, context));
		const update = { kind: "update", staged: next } as const;
		const result = await sources.submit([update, update], context);
		assert.deepEqual(
			result.changes.map(({ outcome }) => outcome.kind),
			["refused", "updated"],
		);
		const link = join(server.dataDir, "plugin-sources", first.link);
		assert.ok((await stat(link).catch(() => undefined))?.isDirectory() === true, "the published copy is whole");
	});

	it("a copy gone before the turn is refused, never linked", async () => {
		const repository = await gitRepository("gone", plugin("ana.gone"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await rm(join(server.dataDir, "plugin-copies", first.copy ?? "", "package"), { recursive: true });
		const result = await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		assert.match(result.changes[0]?.outcome.kind === "refused" ? result.changes[0].outcome.why : "", /copy is gone/);
		assert.deepEqual(await readdir(join(server.dataDir, "plugin-sources")), []);
	});
});

describe("a follow staged for a file's entry", () => {
	/** A git source the app installed at its first commit, a second commit made, and pi.json listing it or not. */
	async function installed(name: string) {
		const repository = await gitRepository(name, plugin(`ana.${name}`), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin(`ana.${name}`, "2.0.0"));
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		const listed = async (on: boolean) => {
			if (on) await writeFile(file, JSON.stringify({ plugins: { sources: [repository.source] } }));
			else await unlink(file);
			await config.reconcile(context);
		};
		return { server, sources, repository, first, listed };
	}

	it("is refused once the file dropped the entry: the app's approved artifact stays", async () => {
		const { sources, repository, first, listed } = await installed("layer");
		await listed(true);
		const second = staged(await sources.stage(repository.source, undefined, context));
		assert.notEqual(second.against.generation, undefined);
		await listed(false);
		// An update, which no "current already" refuses: only the generation's check stands between it and the app.
		const result = await sources.submit([{ kind: "update", staged: second }], context);
		const outcome = result.changes[0]?.outcome;
		assert.match(outcome?.kind === "refused" ? outcome.why : "", /pi\.json changed/, "a stale file stage is refused");
		assert.deepEqual((await listing(sources)).sources[0]?.running, first.artifact);
	});

	it("never updates a source that is current already", async () => {
		const { sources, repository, first } = await installed("current");
		const second = staged(await sources.stage(repository.source, undefined, context));
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: 1, staged: second }],
			context,
		);
		assert.equal(result.changes[0]?.outcome.kind, "refused");
		assert.deepEqual((await listing(sources)).sources[0]?.running, first.artifact);
	});
});

describe("a follow without a stage links only what may run, whole", () => {
	/** A git source the app installed at its first commit, a second commit made; pi.json listing it or not. */
	async function installed(name: string) {
		const repository = await gitRepository(name, plugin(`ana.${name}`), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin(`ana.${name}`, "2.0.0"));
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		const listed = async (on: boolean) => {
			if (on) await writeFile(file, JSON.stringify({ plugins: { sources: [repository.source] } }));
			else await unlink(file);
			await config.reconcile(context);
		};
		const link = join(server.dataDir, "plugin-sources", first.link);
		return { server, sources, repository, first, listed, link, copies: join(server.dataDir, "plugin-copies") };
	}

	it("an unshadowed source whose approved artifact can't be fetched stops the file's copy, the approved one its target", async () => {
		const { sources, repository, first, listed, link } = await installed("unshadow");
		await listed(true);
		const second = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "follow", source: first.source, revision: 1, staged: second }], context);
		await listed(false);
		const [row] = (await listing(sources, (list) => list.sources[0]?.case === "unshadowed")).sources;
		assert.deepEqual([row?.wanted, row?.running], [first.artifact, null]);
		// The remote unreachable: the approved artifact can't be fetched.
		repository.unreachable();
		assert.equal((await sources.stage(repository.source, first.artifact, context)).kind, "failed");
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, revision: row?.revision ?? 0, staged: undefined }],
			context,
		);
		assert.equal(
			result.changes[0]?.outcome.kind,
			"pending",
			"the file's copy stops though the approved one isn't fetched",
		);
		assert.equal(await readlink(link).catch(() => undefined), undefined);
		const [after] = (await listing(sources)).sources;
		assert.deepEqual([after?.case, after?.wanted, after?.running], ["exact_recovery", first.artifact, null]);
	});

	it("a pending target whose copy is gone is refused: the working link stays", async () => {
		const { sources, repository, first, link, copies } = await installed("missingtarget");
		const second = staged(await sources.stage(repository.source, undefined, context));
		const working = await readlink(link);
		await unlink(link);
		await writeFile(link, "not a link");
		assert.equal(
			(await sources.submit([{ kind: "update", staged: second }], context)).changes[0]?.outcome.kind,
			"pending",
		);
		await unlink(link);
		await symlink(working, link);
		await rm(join(copies, second.copy ?? ""), { recursive: true });
		const [row] = (await listing(sources)).sources;
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, staged: undefined, revision: row?.revision ?? 0 }],
			context,
		);
		assert.deepEqual(
			[result.changes[0]?.outcome.kind, await readlink(link), (await listing(sources)).sources[0]?.running],
			["refused", working, first.artifact],
		);
	});

	it("exact recovery of a copy that is gone stays exact recovery: nothing to link", async () => {
		const { server, copies, first } = await installed("missingcopy");
		await rm(join(copies, first.copy ?? ""), { recursive: true });
		t = await server.restart(context);
		const sources = await sourcesOf(t);
		assert.equal((await listing(sources)).sources[0]?.case, "exact_recovery");
		const result = await sources.submit(
			[{ kind: "follow", source: first.source, staged: undefined, revision: 1 }],
			context,
		);
		assert.deepEqual(
			[result.changes[0]?.outcome.kind, (await listing(sources)).sources[0]?.case],
			["refused", "exact_recovery"],
		);
	});
});
