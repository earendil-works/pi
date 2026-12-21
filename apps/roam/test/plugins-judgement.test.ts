// The plugins' judgement on a real server (`src/observed-plugins.ts`, `src/server.ts`): a first judgement that fails
// fails the start with what failed; an apply whose discovery could not be judged ships nothing (the selection's hook
// refuses it before Chord installs it: its code would be recorded under names read from other files), Chord keeps it
// changed, and the next apply judges and ships it, the applied record then naming what it serves; the first worker set
// made between such an apply and its retry is named by what it runs, and a first worker set whose requester went before
// it was recorded is recorded by the next take; the folders' last claims are the installed discovery's judgement's,
// never a cancelled apply's that finished late. Each case its own server: each changes the plugins' state.

import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, testServer } from "@earendil-works/pi-roam/v1/testing";
import { ObservedPlugins } from "../src/observed-plugins.ts";
import { PluginSelection } from "../src/plugin-selection.ts";
import { onlyBuiltIns } from "./support.ts";
import { eventually } from "./until.ts";

/** A worker-only plugin `example` in `dir` naming `name` in its manifest and its code. */
async function workerPlugin(dir: string, name: string): Promise<void> {
	await writeFile(join(dir, "plugin.json"), JSON.stringify({ name, title: "X", description: "X", version: "1.0.0" }));
	await writeFile(
		join(dir, "worker.ts"),
		`import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { plugin("${name}"); });\n`,
	);
}

/** A server-only plugin in `root`'s folder `folder` naming `name`; its folder. */
async function serverPlugin(root: string, folder: string, name: string): Promise<string> {
	const dir = join(root, folder);
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, "plugin.json"), JSON.stringify({ name, version: "1.0.0", title: name, description: "x" }));
	await writeFile(
		join(dir, "server.ts"),
		`import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { plugin("${name}"); });\n`,
	);
	return dir;
}

describe("the plugins' judgement on a server", () => {
	it("fails the start when the first judgement fails, saying the plugins could not be read and why", async (t) => {
		t.mock.method(PluginSelection.prototype, "judge", async () => {
			throw Object.assign(new Error("EMFILE: too many open files"), { code: "EMFILE" });
		});
		await assert.rejects(
			testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context),
			/pi-roam: the plugins could not be read: EMFILE: too many open files/,
			"the start says the plugins could not be read, and why",
		);
	});

	it("ships nothing of an apply whose discovery could not be judged; the next apply ships it under its read name", async (t) => {
		const server = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		try {
			const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
			const dir = join(server.userRoot, "example");
			await mkdir(dir);
			const save = async (name: string) => {
				await writeFile(
					join(dir, "plugin.json"),
					JSON.stringify({ name, title: "X", description: "X", version: "1.0.0" }),
				);
				await writeFile(
					join(dir, "server.ts"),
					`import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { plugin("${name}"); });\n`,
				);
			};
			const applied = () =>
				view
					.rows()
					.applied()
					.kinds.server?.find(({ plugin }) => plugin === "example")?.name;
			await save("acme.x");
			await server.apply(context);
			assert.equal(applied(), "acme.x");
			await save("acme.y");
			t.mock.method(
				PluginSelection.prototype,
				"judge",
				async () => {
					throw new Error("EMFILE");
				},
				{ times: 1 },
			);
			// The selection's hook refuses the discovery: Chord installs nothing and the apply ships nothing.
			await assert.rejects(
				server.apply(context),
				/pi-roam: the plugins could not be read: EMFILE/,
				"nothing ships of an unjudged discovery",
			);
			assert.equal(applied(), "acme.x", "nothing recorded under another name");
			const retry = await server.apply(context);
			assert.equal(retry.record.stopped, null);
			assert.equal(view.rows().byName(ids.plugin("acme.y"))?.plugin, "example");
			assert.equal(applied(), "acme.y", "the applied record names what the delivered code serves");
		} finally {
			await server.close(context);
		}
	});

	it("names the first worker set made after an unjudged apply by what it runs, for good", async (t) => {
		const dir = join(await mkdtemp(join(tmpdir(), "worker-rename-")), "example");
		await mkdir(dir);
		await workerPlugin(dir, "acme.x");
		// No worker yet: the plugin's worker set is made by the first worker's request.
		const server = await testServer({ plugins: [dir], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		try {
			const runtime = (await server.host.registry(ServerRuntime, context)).value;
			await workerPlugin(dir, "acme.y");
			t.mock.method(
				PluginSelection.prototype,
				"judge",
				async () => {
					throw Object.assign(new Error("EMFILE: too many open files"), { code: "EMFILE" });
				},
				{ times: 1 },
			);
			await assert.rejects(server.apply(context), /pi-roam: the plugins could not be read: EMFILE/);
			const scripts = await runtime.workerScripts(context);
			assert.equal(scripts.find((s) => s.plugin.name === "example")?.built.kind, "script");
			assert.equal((await server.apply(context)).record.stopped, null);
			const name = ids.plugin("acme.y");
			const worker = runtime.plugins
				.rows()
				.applied()
				.kinds.worker?.find((p) => p.plugin === "example");
			assert.equal(worker?.name, name, "the worker's code named by the files it was built from");
			assert.equal(runtime.plugins.rows().scopeOf(name).kind, "scope");
		} finally {
			await server.close(context);
			await rm(dirname(dir), { recursive: true, force: true });
		}
	});

	it("records the first worker set whose requester went before it was recorded at the next take", async (t) => {
		const dir = join(await mkdtemp(join(tmpdir(), "first-worker-")), "example");
		await mkdir(dir);
		await workerPlugin(dir, "acme.y");
		const server = await testServer({ plugins: [dir], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		try {
			const runtime = (await server.host.registry(ServerRuntime, context)).value;
			const scripts = t.mock.method(ObservedPlugins.prototype, "scripts");
			const caller = withCancel(context);
			const first = runtime.workerScripts(caller.context);
			caller.cancel(new Error("requester gone"));
			await assert.rejects(first, /requester gone/);
			// Chord finishes the set in its own context.
			const observed = scripts.mock.calls[0]!.this as ObservedPlugins;
			await eventually(
				() => observed.current("worker"),
				(set) => set !== undefined,
			);
			await runtime.workerScripts(context);
			const worker = runtime.plugins
				.rows()
				.applied()
				.kinds.worker?.find((p) => p.plugin === "example");
			assert.equal(worker?.name, ids.plugin("acme.y"), "recorded by the next take");
		} finally {
			await server.close(context);
			await rm(dirname(dir), { recursive: true, force: true });
		}
	});

	it("keeps the folders' last claims of the installed discovery's judgement, never a cancelled apply's finished late", async (t) => {
		const server = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		const view = (await server.host.registry(ServerRuntime, context)).value.plugins;
		const dir = await serverPlugin(server.userRoot, "first", "acme.old");
		// The cancelled apply's read held on its last file, released once a later apply installed its own judgement.
		const inRead = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const late = Promise.withResolvers<void>();
		const judge = PluginSelection.prototype.judge;
		t.mock.method(
			PluginSelection.prototype,
			"judge",
			async function (this: PluginSelection, ...args: Parameters<typeof judge>) {
				try {
					return await judge.apply(this, args);
				} finally {
					if (args[1].abortSignal?.aborted) late.resolve();
				}
			},
		);
		const real = fs.realpath;
		let stall = true;
		const held = t.mock.method(fs, "realpath", async (...args: Parameters<typeof real>) => {
			if (stall && args[0] === join(dir, "CHANGELOG.md")) {
				stall = false;
				inRead.resolve();
				await finish.promise;
			}
			return real(...args);
		});
		syncBuiltinESMExports();
		try {
			const cancelled = withCancel(context);
			const first = server.apply(cancelled.context);
			await inRead.promise;
			cancelled.cancel(new Error("discard this discovery"));
			await assert.rejects(first, /discard this discovery/);
			await serverPlugin(server.userRoot, "first", "acme.new");
			await server.apply(context);
			assert.equal(view.rows().byName(ids.plugin("acme.new"))?.plugin, "first");
			finish.resolve();
			await late.promise;
			await writeFile(join(dir, "plugin.json"), "{");
			await serverPlugin(server.userRoot, "second", "acme.new");
			await server.apply(context);
			assert.equal(
				view.rows().byPath(ids.pluginPath("second"))?.verdict.kind,
				"refused",
				"the half save keeps the installed judgement's claim",
			);
		} finally {
			finish.resolve();
			held.mock.restore();
			syncBuiltinESMExports();
		}
	});
});
