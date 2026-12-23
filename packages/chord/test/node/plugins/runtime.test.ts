// Tests of the plugin runtime (slice 10 §3, D11): loading and reloading hosts with complete sets of shipped scripts
// (unchanged digests from the same plugin directory kept as the same facet, the same digest from another directory
// evaluated anew, removed = loaded minus shipped, failed builds and evaluations kept old),
// what a loaded host runs (`runs`), a required root's failed plugin rejecting `load`, and that importing it loads no
// esbuild.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { local, str } from "../../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../../src/host/index.ts";
import type { ChordHost } from "../../../src/host/internal.ts";
import {
	buildFacet,
	buildFailure,
	createPluginRuntime,
	discoverPlugins,
	PluginError,
	type PluginScript,
} from "../../../src/node/plugins/index.ts";
import { defineRegistry } from "../../../src/registries/index.ts";
import type { LoadedScript } from "../../../src/surfaces/index.ts";
import { rejection } from "../../support.ts";
import { HOST_PACKAGES, tempRoot, writePlugin } from "./support.ts";

/** Writes plugin `<dir>` serving `test.<dir>` labelled `label` from its worker facet (or `source` as it is). */
async function plugin(root: string, dir: string, label: string, source?: string): Promise<void> {
	await writePlugin(root, dir, {
		"worker.ts":
			source ??
			[
				'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
				`const Item = local("test.${dir}", { version: 1, params: {}, members: { label: str() } });`,
				`export default defineFacet((host) => host.serve(Item, () => ({ label: constant(${JSON.stringify(label)}) })));`,
			].join("\n"),
	});
}

/** The worker scripts of every plugin under `root`, built now: what the server would ship. */
async function shipped(root: string): Promise<PluginScript[]> {
	const { plugins } = await discoverPlugins([root], { kinds: ["worker"] }, context);
	const options = { hostPackages: Object.keys(HOST_PACKAGES), platform: "node", plugins } as const;
	return Promise.all(
		plugins.map(async (each) => ({ plugin: each, built: await buildFacet(each, "worker", options, context) })),
	);
}

/** The label `test.<dir>` shows on `host`. */
async function label(host: ReturnType<typeof createHost>, dir: string): Promise<string> {
	const Item = local(`test.${dir}`, { version: 1, params: {}, members: { label: str() } });
	return (await host.get(Item, {}, context)).label.value;
}

describe("loading and reloading with complete sets", () => {
	it("loads a set and leaves out a plugin whose build or evaluation failed, reported with the host's report", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		await plugin(root, "broken", "", "export const = ;");
		await plugin(root, "throws", "", 'throw new Error("at import");');
		const runtime = createPluginRuntime();
		const host = createHost({ onError: () => {} });
		const scripts = await shipped(root);
		const report = await runtime.load(host, { kind: "worker", core: [], scripts, modules: HOST_PACKAGES }, context);
		expect(report.failed.map(({ plugin }) => plugin).sort()).toEqual(["broken", "throws"]);
		// A failed build is reported with `buildFailure`'s message, which an app that never loads it shows too.
		const broken = scripts.find(({ plugin }) => plugin.name === "broken")!.built;
		expect(broken.kind === "failed" && buildFailure(broken).message).toBe(
			(report.failed.find(({ plugin }) => plugin === "broken")?.error as Error).message,
		);
		expect(await label(host, "a")).toBe("a1");
		await host.close(context);
	});

	it("reloads a complete set: same digests unchanged, a changed one applied, a loaded one not shipped removed", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		await plugin(root, "b", "b1");
		await plugin(root, "c", "c1");
		const runtime = createPluginRuntime();
		const host = createHost({ onError: () => {} });
		await runtime.load(
			host,
			{ kind: "worker", core: [], scripts: await shipped(root), modules: HOST_PACKAGES },
			context,
		);
		await plugin(root, "b", "b2");
		const next = (await shipped(root)).filter(({ plugin }) => plugin.name !== "c");
		const report = await runtime.reload(host, next, context);
		expect(report.plugins).toEqual({ added: [], changed: ["b"], removed: ["c"] });
		expect([await label(host, "a"), await label(host, "b")]).toEqual(["a1", "b2"]);
		await host.close(context);
	});

	it("keeps the loaded facet of a plugin whose new build or evaluation failed; an added failing one is left out", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		const runtime = createPluginRuntime();
		const host = createHost({ onError: () => {} });
		await runtime.load(
			host,
			{ kind: "worker", core: [], scripts: await shipped(root), modules: HOST_PACKAGES },
			context,
		);
		await plugin(root, "a", "", "export const = ;");
		await plugin(root, "new", "", 'throw new Error("at import");');
		const report = await runtime.reload(host, await shipped(root), context);
		expect(report.failed.map(({ plugin }) => plugin).sort()).toEqual(["a", "new"]);
		expect(report.plugins).toEqual({ added: [], changed: [], removed: [] });
		expect(await label(host, "a")).toBe("a1");
		await host.close(context);
	});

	// ERNDL-1548 (ERNDL-1542 round 1, Astra 6): the same script shipped from another root binds another `pluginFile`.
	it("evaluates the same script anew when shipped from another plugin directory, so pluginFile names the new one; the same directory keeps the facet", async () => {
		const source = [
			'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
			'import { pluginFile } from "@earendil-works/chord/plugins";',
			'const Item = local("test.reader", { version: 1, params: {}, members: { label: str() } });',
			'export default defineFacet((host) => host.serve(Item, () => ({ label: constant(pluginFile("notes.txt")) })));',
		].join("\n");
		const [first, second] = [await tempRoot(), await tempRoot()];
		await plugin(first, "reader", "", source);
		await plugin(second, "reader", "", source);
		const [fromFirst, fromSecond] = [await shipped(first), await shipped(second)];
		// One content digest: only the directory tells them apart.
		expect(runsOf(fromSecond).get("reader")?.digest).toBe(runsOf(fromFirst).get("reader")?.digest);
		const runtime = createPluginRuntime();
		const host = createHost({ onError: () => {} });
		await runtime.load(host, { kind: "worker", core: [], scripts: fromFirst, modules: HOST_PACKAGES }, context);
		expect(await label(host, "reader")).toBe(join(fromFirst[0]!.plugin.dir, "notes.txt"));
		const again = await runtime.reload(host, await shipped(first), context);
		expect(again.plugins).toEqual({ added: [], changed: [], removed: [] });
		const moved = await runtime.reload(host, fromSecond, context);
		expect(moved.plugins).toEqual({ added: [], changed: ["reader"], removed: [] });
		expect(await label(host, "reader")).toBe(join(fromSecond[0]!.plugin.dir, "notes.txt"));
		expect(runtime.runs(host)).toEqual(runsOf(fromSecond));
		await host.close(context);
	});
});

/** What a host running `scripts` runs, by plugin: each script's digest and directory (none for a failed build). */
function runsOf(scripts: readonly PluginScript[]): Map<string, LoadedScript | undefined> {
	return new Map(
		scripts.map(({ plugin, built }) => [
			plugin.name,
			built.kind === "script" ? { digest: built.digest, dir: plugin.dir } : undefined,
		]),
	);
}

// ERNDL-1296 (ERNDL-1196): what a loaded host runs, which a worker sends with `ready`, `reloaded` and `reload_failed`.
describe("runs", () => {
	it("is each loaded plugin's script digest and directory: none for one left out at load, the new one after a reload, the loaded one kept when the new code fails", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		await plugin(root, "b", "b1");
		await plugin(root, "throws", "", 'throw new Error("at import");');
		const runtime = createPluginRuntime();
		const host = createHost({ onError: () => {} });
		const first = await shipped(root);
		await runtime.load(host, { kind: "worker", core: [], scripts: first, modules: HOST_PACKAGES }, context);
		const at = runsOf(first);
		expect(runtime.runs(host)).toEqual(
			new Map([
				["a", at.get("a")],
				["b", at.get("b")],
			]),
		);
		await plugin(root, "a", "a2");
		await plugin(root, "b", "", "export const = ;");
		const second = await shipped(root);
		await runtime.reload(host, second, context);
		expect(runtime.runs(host)).toEqual(
			new Map([
				["a", runsOf(second).get("a")],
				["b", at.get("b")],
			]),
		);
		await host.close(context);
	});

	it("after a reload aborted past its commit, is what the commit applied; after one that threw before it, what ran before", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		const runtime = createPluginRuntime();
		const host = createHost({ onError: () => {} });
		const first = await shipped(root);
		await runtime.load(host, { kind: "worker", core: [], scripts: first, modules: HOST_PACKAGES }, context);
		await plugin(root, "a", "a2");
		const second = await shipped(root);
		// The abort lands right after the reload's commit (its publication batch), while it waits for its report.
		const { batch } = host as ChordHost;
		const commit = batch.commit.bind(batch);
		const controller = new AbortController();
		const aborting = withAbortSignal(controller.signal, context);
		const hook = vi.spyOn(batch, "commit").mockImplementation((adopt, ctx) => {
			commit(adopt, ctx);
			if (ctx === aborting) controller.abort();
		});
		expect(await rejection(runtime.reload(host, second, aborting))).toMatchObject({ code: "aborted" });
		hook.mockRestore();
		expect(runtime.runs(host)).toEqual(new Map([["a", runsOf(second).get("a")]]));
		await plugin(root, "a", "a3");
		const reload = vi.spyOn(host, "reload").mockRejectedValueOnce(new Error("reload rejected"));
		expect(await rejection(runtime.reload(host, await shipped(root), context))).toMatchObject({
			message: "reload rejected",
		});
		reload.mockRestore();
		expect(runtime.runs(host)).toEqual(new Map([["a", runsOf(second).get("a")]]));
		await host.close(context);
	});

	// ERNDL-1296 round 1 (Astra 4; D145): `runs` describes the last settled load or reload, which is when a worker reads it.
	it("is the last settled set: a registry listener of a reload's published value still reads the earlier script, the settled reload the new one", async () => {
		const root = await tempRoot();
		const Revision = defineRegistry<string, string>("test.revision", { version: 1 });
		const core = [
			{
				name: "core",
				facet: defineFacet((host) => host.serve(Revision, { compose: (table) => table[0]?.value ?? "" })),
			},
		];
		const contributing = (value: string) =>
			[
				'import { defineFacet, defineRegistry } from "@earendil-works/chord";',
				'const Revision = defineRegistry("test.revision", { version: 1 });',
				`export default defineFacet((host, self) => self.contribute(Revision, ${JSON.stringify(value)}));`,
			].join("\n");
		await plugin(root, "a", "", contributing("old"));
		const runtime = createPluginRuntime();
		const host = createHost({ onError: () => {} });
		const first = await shipped(root);
		await runtime.load(host, { kind: "worker", core, scripts: first, modules: HOST_PACKAGES }, context);
		const revision = await host.registry(Revision, context);
		const watch = await revision.watch(context);
		let seen: LoadedScript | undefined;
		watch.start(async (call) => {
			if (call.kind === "value" && call.value === "new") seen = runtime.runs(host).get("a");
		});
		await plugin(root, "a", "", contributing("new"));
		const second = await shipped(root);
		await runtime.reload(host, second, context);
		expect(revision.value).toBe("new");
		expect({ seen, settled: runtime.runs(host).get("a") }).toEqual({
			seen: runsOf(first).get("a"),
			settled: runsOf(second).get("a"),
		});
		await host.close(context);
	});

	it("throws for a host the runtime never loaded", () => {
		expect(() => createPluginRuntime().runs(createHost({ onError: () => {} }))).toThrow(
			"plugins.runs: the host was not loaded by this runtime",
		);
	});
});

describe("required roots at load (slice 12 §1)", () => {
	it("rejects with a PluginError naming a required plugin that failed, after the host's load settled", async () => {
		const app = await tempRoot();
		const user = await tempRoot();
		await plugin(app, "core", "core");
		await plugin(app, "broken", "", "export const = ;");
		await plugin(user, "flaky", "", 'throw new Error("at import");');
		const { plugins } = await discoverPlugins([{ path: app, required: true }, user], { kinds: ["worker"] }, context);
		const options = { hostPackages: Object.keys(HOST_PACKAGES), platform: "node", plugins } as const;
		const scripts = await Promise.all(
			plugins.map(async (each) => ({ plugin: each, built: await buildFacet(each, "worker", options, context) })),
		);
		const host = createHost({ onError: () => {} });
		const error = await rejection(
			createPluginRuntime().load(host, { kind: "worker", core: [], scripts, modules: HOST_PACKAGES }, context),
		);
		expect(error).toBeInstanceOf(PluginError);
		const failure = error as PluginError;
		expect(failure.message).toMatch(
			/^required plugin failed at load: "broken": plugin "broken": its worker facet failed to build/,
		);
		expect(failure.required.map(({ plugin }) => plugin)).toEqual(["broken"]);
		expect(failure.failed.map(({ plugin }) => plugin).sort()).toEqual(["broken", "flaky"]);
		// The load settled: the required root's other plugin is loaded.
		expect(await label(host, "core")).toBe("core");
		await host.close(context);
	});

	it("names a required plugin that threw a value no string conversion reads", async () => {
		const app = await tempRoot();
		await plugin(app, "odd", "", "throw Object.create(null);");
		const { plugins } = await discoverPlugins([{ path: app, required: true }], { kinds: ["worker"] }, context);
		const options = { hostPackages: Object.keys(HOST_PACKAGES), platform: "node", plugins } as const;
		const scripts = await Promise.all(
			plugins.map(async (each) => ({ plugin: each, built: await buildFacet(each, "worker", options, context) })),
		);
		const host = createHost({ onError: () => {} });
		const error = await rejection(
			createPluginRuntime().load(host, { kind: "worker", core: [], scripts, modules: HOST_PACKAGES }, context),
		);
		expect(error).toBeInstanceOf(PluginError);
		expect((error as PluginError).message).toBe('required plugin failed at load: "odd": [an unprintable object]');
		await host.close(context);
	});

	it("only reports a failed plugin of a root that is not required", async () => {
		const user = await tempRoot();
		await plugin(user, "flaky", "", 'throw new Error("at import");');
		const host = createHost({ onError: () => {} });
		const report = await createPluginRuntime().load(
			host,
			{ kind: "worker", core: [], scripts: await shipped(user), modules: HOST_PACKAGES },
			context,
		);
		expect(report.failed.map(({ plugin }) => plugin)).toEqual(["flaky"]);
		await host.close(context);
	});
});

describe("the runtime's imports", () => {
	it("loads no esbuild: a worker that only evaluates never imports it", () => {
		const runtime = fileURLToPath(new URL("../../../src/node/plugins/runtime.ts", import.meta.url));
		// A hook refusing esbuild, then the runtime imported.
		const script = [
			'import { registerHooks } from "node:module";',
			"registerHooks({ resolve(specifier, context, next) {",
			'  if (specifier === "esbuild") throw new Error("esbuild imported");',
			"  return next(specifier, context);",
			"} });",
			`const { createPluginRuntime } = await import(${JSON.stringify(runtime)});`,
			"createPluginRuntime();",
			'console.log("ok");',
		].join("\n");
		const output = execFileSync(
			process.execPath,
			["--experimental-strip-types", "--no-warnings", "--input-type=module", "--eval", script],
			{ encoding: "utf8" },
		);
		expect(output.trim()).toBe("ok");
	});
});
