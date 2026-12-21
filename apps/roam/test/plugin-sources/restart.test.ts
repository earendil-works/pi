// Plugin sources across a restart on a real server (`src/plugin-sources/start.ts`, `effective.ts`, the startup commit in
// `plugin-sources.ts`): a copy counts only whole (its repository there), a `pi.json` that can't be read at the start
// changes none of its sources, an unshadowed app source brings back exactly its approved artifact (the file's copy
// stops), a restored pending update keeps its committed target wanted, and a follow takes exactly the artifact its case
// names; a copy asking for another Pi Roam is listed needs_pi_roam with the Pi Roam that runs; a pending update linked
// at the start whose plugins the selection would refuse goes back to the copy that ran; the sources' folders are
// private. Git through `file://` bare repositories; no network. Each case its own server: every case changes the
// sources and restarts.

import assert from "node:assert/strict";
import { chmod, readdir, readlink, rm, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { targetColumns } from "../../src/plugin-sources/records.ts";
import { PluginStateStore, SourceRevisions } from "../../src/selection-store.ts";
import { folders, gitRepository, listing, plugin, serveSources, sourcesOf, staged, write } from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

/** A server with no built-in plugin, closed after the case. */
async function serve() {
	const served = await serveSources();
	t = served.server;
	return served;
}

/** `t` restarted (the case's server from now); its sources once ready. */
async function restarted(server: TestServer) {
	t = await server.restart(context);
	const sources = await sourcesOf(t);
	return { server: t, sources, list: await listing(sources) };
}

describe("a copy counts only whole", () => {
	it("a copy whose repository is gone is exact recovery of its artifact, nothing listed as running", async () => {
		const repository = await gitRepository("incomplete", plugin("ana.incomplete"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await rm(join(server.dataDir, "plugin-copies", first.copy ?? "", "package"), { recursive: true });
		const { list } = await restarted(server);
		const [row] = list.sources;
		assert.deepEqual([row?.case, row?.wanted, row?.running], ["exact_recovery", first.artifact, null]);
	});
});

describe("a copy asking for another Pi Roam", () => {
	// Design §3.7: `needs_pi_roam` says the Pi Roam that runs beside the range (`runs`).
	it("is listed needs_pi_roam with its range and the Pi Roam that runs, still linked", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.peer"));
		const { server, sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		// A Pi Roam upgrade later, or here its package asking for one far ahead.
		await writeFile(
			join(folder, "package.json"),
			JSON.stringify({
				name: "peer",
				version: "1.0.0",
				peerDependencies: { "@earendil-works/pi-roam": ">=99.0.0" },
			}),
		);
		const { list } = await restarted(server);
		const [row] = list.sources;
		assert.equal(row?.state.kind, "needs_pi_roam");
		assert.ok(row?.state.kind === "needs_pi_roam");
		assert.equal(row.state.range, ">=99.0.0");
		assert.match(row.state.runs, /^\d+\.\d+\.\d+/);
		assert.notEqual(row.running, null, "its plugins still load");
	});
});

describe("pi.json at the start", () => {
	it("a pi.json never read whole at the start keeps its sources linked", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const { server, sources } = await serve();
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		await writeFile(file, JSON.stringify({ plugins: { sources: [folder] } }));
		await config.reconcile(context);
		const first = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "follow", source: first.source, revision: 0, staged: first }], context);
		await writeFile(file, "{");
		const again = await restarted(server);
		const runtime = (await again.server.host.registry(ServerRuntime, context)).value;
		assert.equal(runtime.config.piConfig.layers.pi.kind, "unreadable");
		assert.deepEqual(await readdir(join(again.server.dataDir, "plugin-sources")), [first.link]);
		assert.deepEqual(
			again.list.sources.map((row) => [row.source, row.case]),
			[[first.source, "current"]],
		);
	});
});

describe("unshadowing", () => {
	it("the app's approved artifact is wanted again once the file drops the key; the file's copy isn't linked", async () => {
		const repository = await gitRepository("shadow", plugin("ana.shadow"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin("ana.shadow", "2.0.0"));
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		await writeFile(file, JSON.stringify({ plugins: { sources: [`${repository.source}@main`] } }));
		await config.reconcile(context);
		const second = staged(await sources.stage(`${repository.source}@main`, undefined, context));
		await sources.submit([{ kind: "follow", source: first.source, revision: 1, staged: second }], context);
		await unlink(file);
		await config.reconcile(context);
		const again = await restarted(server);
		const [row] = again.list.sources;
		assert.deepEqual([row?.case, row?.wanted, row?.running], ["unshadowed", first.artifact, null]);
		const link = await readlink(join(again.server.dataDir, "plugin-sources", first.link)).catch(() => undefined);
		assert.notEqual(link, join(again.server.dataDir, "plugin-copies", second.copy ?? "", "package"));
	});
});

describe("a restored pending update", () => {
	it("whose copy is gone wants its committed target after the start, the old artifact serving meanwhile", async () => {
		const repository = await gitRepository("pending", plugin("ana.pending"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin("ana.pending", "2.0.0"));
		const next = staged(await sources.stage(repository.source, undefined, context));
		assert.equal(next.artifact.kind, "git");
		// What a restore of a Pi whose Windows update to `next` waited for a restart leaves: the pending target committed,
		// its copy not restored.
		const store = await server.host.get(PluginStateStore, {}, context);
		const before = await store.readSources({}, context);
		const [app] = before.app;
		const [stored] = before.records;
		assert.ok(app !== undefined && stored !== undefined && next.artifact.kind === "git");
		const { revision: _revision, ...record } = stored;
		await store.publishSources(
			{
				app: [{ ...app, commit: next.artifact.commit }],
				appRemoved: [],
				records: [
					{
						...record,
						...targetColumns(next.artifact),
						targetCopy: next.copy,
						pending: "install",
						pendingWhy: "restart",
					},
				],
				recordsRemoved: [],
			},
			context,
		);
		await sources.discard(next, context);
		const { list } = await restarted(server);
		const [row] = list.sources;
		assert.deepEqual([row?.case, row?.wanted, row?.running], ["exact_recovery", next.artifact, first.artifact]);
	});

	it("an unstaged follow never relinks the fallback as the committed target", async () => {
		const repository = await gitRepository("named", plugin("ana.named"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin("ana.named", "2.0.0"));
		const next = staged(await sources.stage(repository.source, undefined, context));
		assert.ok(next.artifact.kind === "git");
		const store = await server.host.get(PluginStateStore, {}, context);
		const before = await store.readSources({}, context);
		const [stored] = before.records;
		assert.ok(stored !== undefined);
		const { revision: _revision, ...record } = stored;
		await store.publishSources(
			{
				app: [],
				appRemoved: [],
				records: [
					{
						...record,
						...targetColumns(next.artifact),
						targetCopy: next.copy,
						pending: "install",
						pendingWhy: "restart",
					},
				],
				recordsRemoved: [],
			},
			context,
		);
		await sources.discard(next, context);
		const again = await restarted(server);
		const [row] = again.list.sources;
		// The committed target wanted, the first commit serving as its fallback: a relink of that is no follow.
		const result = await again.sources.submit(
			[{ kind: "follow", source: first.source, revision: row?.revision ?? 0, staged: undefined }],
			context,
		);
		assert.equal(result.changes[0]?.outcome.kind, "refused", "the fallback is not the target");
	});
});

describe("a pending update linked at the start", () => {
	// Opus, ERNDL-1737 final review (should): the start's candidate check judged only the device policy's installs.
	it("whose plugin another source took since goes back to the copy that ran, its row failed; the start goes on", async () => {
		const repository = await gitRepository("taken", plugin("ana.mine"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin("ana.taken", "2.0.0"));
		const second = staged(await sources.stage(repository.source, undefined, context));
		const link = join(server.dataDir, "plugin-sources", first.link);
		await unlink(link);
		await writeFile(link, "occupied");
		assert.equal(
			(await sources.submit([{ kind: "update", staged: second }], context)).changes[0]?.outcome.kind,
			"pending",
		);
		await unlink(link);
		// Another source takes the name the pending update's plugin claims.
		const folder = await temp();
		await write(folder, plugin("ana.taken"));
		const other = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "add", staged: other, turnOn: [] }], context);
		const again = await restarted(server);
		const row = again.list.sources.find((each) => each.source === first.source);
		assert.deepEqual([row?.running, row?.wanted, row?.state.kind], [first.artifact, second.artifact, "failed"]);
		assert.equal(await readlink(link), join(again.server.dataDir, "plugin-copies", first.copy ?? "", "package"));
	});
});

describe("a follow takes the artifact its case names", () => {
	it("exact recovery of a copy whose repository is gone refuses a newer artifact", async () => {
		const repository = await gitRepository("exact", plugin("ana.exact"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await rm(join(server.dataDir, "plugin-copies", first.copy ?? "", "package"), { recursive: true });
		await repository.commit(plugin("ana.exact", "2.0.0"));
		const again = await restarted(server);
		const newer = staged(await again.sources.stage(repository.source, undefined, context));
		const result = await again.sources.submit(
			[{ kind: "follow", source: first.source, revision: 1, staged: newer }],
			context,
		);
		assert.equal(result.changes[0]?.outcome.kind, "refused");
		const exact = staged(await again.sources.stage(repository.source, first.artifact, context));
		const recovered = await again.sources.submit(
			[{ kind: "follow", source: first.source, revision: 1, staged: exact }],
			context,
		);
		assert.deepEqual(recovered.changes[0]?.outcome, { kind: "retried", artifact: first.artifact });
	});
});

describe("the sources' folders", () => {
	it("are private, also when they were there with a wider mode", async () => {
		const { server } = await serve();
		const folders = [join(server.dataDir, "plugin-sources"), join(server.dataDir, "plugin-copies")];
		for (const folder of folders) await chmod(folder, 0o755);
		const again = await restarted(server);
		for (const folder of folders) assert.equal((await stat(folder)).mode & 0o777, 0o700, folder);
		assert.equal(again.list.kind, "ready");
	});
});

describe("a store from before the revision counter", () => {
	it("a stale removal never removes a new install made after the legacy record was removed", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const { server, sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await server.stop(context);
		// What a store written before the counter holds: the record at revision 1, no counter table.
		const database = new DatabaseSync(join(server.dataDir, "server", "store.sqlite"));
		try {
			const table = `${PluginStateStore.name}:${SourceRevisions.name}`;
			database.exec(`DROP TABLE "${table}"`);
			database.prepare("DELETE FROM chord_tables WHERE name = ?").run(table);
		} finally {
			database.close();
		}
		const again = await restarted(server);
		const stale = { kind: "remove", source: first.source, revision: 1 } as const;
		await again.sources.submit([stale], context);
		const next = staged(await again.sources.stage(folder, undefined, context));
		await again.sources.submit([{ kind: "add", staged: next, turnOn: [] }], context);
		assert.equal((await again.sources.submit([stale], context)).changes[0]?.outcome.kind, "refused");
	});
});

describe("a link something else occupies", () => {
	it("at a restart promotes no pending target and credits nothing; the target's copy is kept for the retry", async () => {
		const repository = await gitRepository("occupy", plugin("ana.occupy"), temp);
		const { server, sources } = await serve();
		const first = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
		await repository.commit(plugin("ana.occupy", "2.0.0"));
		const second = staged(await sources.stage(repository.source, undefined, context));
		const link = join(server.dataDir, "plugin-sources", first.link);
		await unlink(link);
		await writeFile(link, "occupied");
		assert.equal(
			(await sources.submit([{ kind: "update", staged: second }], context)).changes[0]?.outcome.kind,
			"pending",
		);
		const again = await restarted(server);
		const [row] = again.list.sources;
		assert.deepEqual(
			[row?.case, row?.wanted, row?.running],
			[`exact_recovery`, second.artifact, null],
			"nothing runs behind an occupied link",
		);
		assert.ok(
			(await readdir(join(again.server.dataDir, "plugin-copies"))).includes(second.copy ?? ""),
			"the target's copy is kept",
		);
	});

	it("a folder add whose link was occupied is linked at the restart once it is free", async () => {
		const folder = await temp();
		await write(folder, plugin("ana.folder"));
		const { server, sources } = await serve();
		const first = staged(await sources.stage(folder, undefined, context));
		const link = join(server.dataDir, "plugin-sources", first.link);
		await writeFile(link, "occupied");
		assert.equal(
			(await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context)).changes[0]?.outcome.kind,
			"pending",
		);
		await unlink(link);
		const again = await restarted(server);
		const [row] = again.list.sources;
		assert.deepEqual(
			[row?.case, row?.state.kind, await readlink(link).catch(() => undefined)],
			["current", "ready", folder],
		);
	});
});
