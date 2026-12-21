// An app source unshadowed on a real server (`src/plugin-sources/publication.ts` `followWithout`, `flipFailedRecord`;
// `start.ts` `startupRecord`): the app approved a git source's first commit, pi.json listed the same source and ran
// its own copy, then dropped it. A follow without a stage accepts the approval already on disk as the app's; the file's
// copy stopped while the approval can't be fetched (or its dependencies installed) keeps the failure remembered; a
// failed unlink of the file's copy keeps the exact approval across a restart; a failed replacement never makes the
// file's copy the app's fallback.
// Link failures are made by mocking `fs/promises` for one path. Git through `file://` bare repositories; no network.
// Each case its own server: every case changes the sources and most restart.

import assert from "node:assert/strict";
import fs, { readlink, rm, unlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { after, afterEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { folders, gitRepository, listing, plugin, serveSources, sourcesOf, staged, write } from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
afterEach(async () => {
	mock.restoreAll();
	syncBuiltinESMExports();
	await t?.close(context);
	t = undefined;
});

/**
 * An app source approved at its first commit, shadowed by pi.json at the same commit (`same`) or a second one
 * (`next`), the file's copy linked, then pi.json dropped: the source is unshadowed. Answers the unstaged follow of it.
 */
async function unshadowed(name: string, version: "same" | "next") {
	const { server, sources } = await serveSources();
	t = server;
	const repository = await gitRepository(name, plugin("ana.mine"), temp);
	const app = staged(await sources.stage(repository.source, undefined, context));
	await sources.submit([{ kind: "add", staged: app, turnOn: [] }], context);
	if (version === "next") await repository.commit(plugin("ana.mine", "2.0.0"));
	const config = (await server.host.registry(ServerRuntime, context)).value.config;
	const file = join(server.dataDir, "pi.json");
	await writeFile(file, JSON.stringify({ plugins: { sources: [repository.source] } }));
	await config.reconcile(context);
	const fileCopy = staged(await sources.stage(repository.source, undefined, context));
	await sources.submit([{ kind: "follow", source: app.source, revision: 1, staged: fileCopy }], context);
	await unlink(file);
	await config.reconcile(context);
	const [row] = (await listing(sources, (list) => list.sources[0]?.case === "unshadowed")).sources;
	assert.ok(row !== undefined);
	const follow = { kind: "follow", source: app.source, revision: row.revision, staged: undefined } as const;
	return { server, sources, repository, app, follow, link: join(server.dataDir, "plugin-sources", app.link) };
}

/** Makes `fs/promises`' `name` fail for `path` (its second path for a rename) until the case ends. */
function failing(name: "unlink" | "rename", path: string): void {
	const real = fs[name] as (...args: string[]) => Promise<void>;
	mock.method(fs, name, async (...args: string[]) => {
		if (args[args.length - 1] === path) throw new Error(`${name} failed for this test`);
		return real(...args);
	});
	syncBuiltinESMExports();
}

/** Undoes `failing`. */
function restored(): void {
	mock.restoreAll();
	syncBuiltinESMExports();
}

describe("an unshadowed app source", () => {
	it("whose approval is on disk already becomes the app's again on an unstaged follow: current, no link change", async () => {
		const { sources, follow } = await unshadowed("same", "same");
		assert.equal((await sources.submit([follow], context)).changes[0]?.outcome.kind, "retried");
		const [row] = (await listing(sources)).sources;
		assert.deepEqual([row?.case, row?.layer], ["current", "app"], "the app's own record again");
	});

	it("keeps the failure of its approval's fetch when the file's copy stops", async () => {
		const { sources, app, repository, follow } = await unshadowed("noretry", "next");
		repository.unreachable();
		assert.equal((await sources.stage(repository.source, app.artifact, context)).kind, "failed");
		await sources.submit([follow], context);
		const [row] = (await listing(sources)).sources;
		assert.deepEqual([row?.case, row?.state.kind], ["exact_recovery", "failed"], "the failure kept");
	});

	// Final review (Astra 6): the approval fetched, its dependencies failing, left the file's copy running.
	it("stops the file's copy when its approval's dependencies fail to install, the failure kept", async () => {
		const { server, sources, app, repository, follow, link } = await unshadowed("deps", "next");
		const back = staged(await sources.stage(repository.source, app.artifact, context));
		// Its dependencies can't be installed: one of them is a file that isn't there.
		const pkg = { name: "mine", version: "1.0.0", dependencies: { gone: "file:gone.tgz" } };
		await writeFile(
			join(server.dataDir, "plugin-copies", back.copy ?? "", "package", "package.json"),
			JSON.stringify(pkg),
		);
		await sources.submit([{ ...follow, staged: back }], context);
		const [row] = (await listing(sources)).sources;
		assert.deepEqual([row?.case, row?.state.kind, row?.wanted], ["exact_recovery", "failed", app.artifact]);
		assert.equal(await readlink(link).catch(() => undefined), undefined, "the file's copy stopped");
	});

	// Final review, round 2 (Astra 3): the approval refused by the candidate check left the file's copy running.
	it("stops the file's copy when the candidate check refuses its approval, the refusal kept", async () => {
		const { server, sources } = await serveSources();
		t = server;
		const repository = await gitRepository("clash", plugin("ana.mine"), temp);
		const app = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "add", staged: app, turnOn: [] }], context);
		// pi.json runs a commit whose plugin is named otherwise; another source then takes the approval's name.
		await repository.commit(plugin("ana.replacement", "2.0.0"));
		const config = (await server.host.registry(ServerRuntime, context)).value.config;
		const file = join(server.dataDir, "pi.json");
		await writeFile(file, JSON.stringify({ plugins: { sources: [repository.source] } }));
		await config.reconcile(context);
		const fileCopy = staged(await sources.stage(repository.source, undefined, context));
		await sources.submit([{ kind: "follow", source: app.source, revision: 1, staged: fileCopy }], context);
		const folder = await temp();
		await write(folder, plugin("ana.mine"));
		const other = staged(await sources.stage(folder, undefined, context));
		assert.equal(
			(await sources.submit([{ kind: "add", staged: other, turnOn: [] }], context)).changes[0]?.outcome.kind,
			"installed",
		);
		await unlink(file);
		await config.reconcile(context);
		const listed = await listing(sources, (list) => list.sources.some(({ case: kind }) => kind === "unshadowed"));
		const row = listed.sources.find(({ source }) => source === app.source)!;
		const back = staged(await sources.stage(repository.source, app.artifact, context));
		await sources.submit([{ kind: "follow", source: app.source, revision: row.revision, staged: back }], context);
		const after = (await listing(sources)).sources.find(({ source }) => source === app.source);
		assert.deepEqual([after?.case, after?.state.kind, after?.wanted], ["exact_recovery", "failed", app.artifact]);
		const link = join(server.dataDir, "plugin-sources", app.link);
		assert.equal(await readlink(link).catch(() => undefined), undefined, "the file's copy stopped");
	});

	it("keeps its exact approval across a restart when unlinking the file's copy failed", async () => {
		const { sources, server, app, repository, follow, link } = await unshadowed("unlink", "next");
		repository.unreachable();
		assert.equal((await sources.stage(repository.source, app.artifact, context)).kind, "failed");
		failing("unlink", link);
		try {
			await sources.submit([follow], context);
			const [row] = (await listing(sources)).sources;
			assert.deepEqual([row?.pending?.kind, row?.wanted], ["remove", app.artifact]);
		} finally {
			restored();
		}
		t = await server.restart(context);
		const [row] = (await listing(await sourcesOf(t))).sources;
		assert.deepEqual([row?.case, row?.wanted], ["exact_recovery", app.artifact], "the approval survives the start");
	});

	it("never takes the file's copy as its fallback when replacing the link failed, also once its own copy is lost", async () => {
		const { sources, server, app, repository, follow, link } = await unshadowed("lost", "next");
		const back = staged(await sources.stage(repository.source, app.artifact, context));
		failing("rename", link);
		try {
			await sources.submit([{ ...follow, staged: back }], context);
			assert.equal((await listing(sources)).sources[0]?.pending?.kind, "install");
		} finally {
			restored();
		}
		await rm(join(server.dataDir, "plugin-copies", back.copy ?? ""), { recursive: true });
		t = await server.restart(context);
		const [row] = (await listing(await sourcesOf(t))).sources;
		assert.deepEqual(
			[row?.running, await readlink(link).catch(() => undefined)],
			[null, undefined],
			"the file's copy is no fallback of the app's",
		);
	});
});
