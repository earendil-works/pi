// Tests of the code cache of facet scripts (code-cache.ts): a facet compiles from its kept code at its next evaluation
// and does the same; kept code V8 refuses (or a file that is none) compiles from the source and is kept again; a newer
// digest's file replaces the facet's older ones; its own file system failures are misses. Nothing of a script stays:
// a facet evaluated from kept code, its script, and a facet a runtime's reload replaced are collected once dropped.

import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { local, str } from "../../../src/contracts/index.ts";
import { createHost } from "../../../src/host/index.ts";
import {
	type BuiltScript,
	buildFacet,
	CodeCache,
	createPluginRuntime,
	discoverPlugins,
	evaluateFacet,
	type Plugin,
	type PluginScript,
} from "../../../src/node/plugins/index.ts";
import { expectCollected } from "../../support.ts";
import { HOST_PACKAGES, KINDS, tempRoot, writePlugin } from "./support.ts";

/** Writes plugin `<name>` serving `test.<name>` labelled `label` from its worker facet. */
async function plugin(root: string, name: string, label: string): Promise<void> {
	await writePlugin(root, name, {
		"worker.ts": [
			'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
			`const Item = local("test.${name}", { version: 1, params: {}, members: { label: str() } });`,
			`export default defineFacet((host) => host.serve(Item, () => ({ label: constant(${JSON.stringify(label)}) })));`,
		].join("\n"),
	});
}

/** The worker scripts of every plugin under `root`, built now. */
async function shipped(root: string): Promise<PluginScript[]> {
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	const options = { hostPackages: Object.keys(HOST_PACKAGES), platform: "node", plugins } as const;
	return Promise.all(
		plugins.map(async (each) => ({ plugin: each, built: await buildFacet(each, "worker", options, context) })),
	);
}

/** The digest of the one script of `scripts`. */
function digestOf(scripts: readonly PluginScript[]): string {
	const [{ built }] = scripts as [PluginScript];
	if (built.kind !== "script") throw new Error("test: the build failed");
	return built.digest;
}

/** `name`'s worker script under `root`. */
async function scriptOf(root: string, name: string): Promise<{ plugin: Plugin; built: BuiltScript }> {
	const { plugin, built } = (await shipped(root)).find((each) => each.plugin.name === name)!;
	if (built.kind !== "script") throw new Error(`build failed: ${built.errors.join("\n")}`);
	return { plugin, built };
}

/**
 * The files `dir`'s code cache keeps (`<folder>/<digest>`), once it keeps `digests`' and writes nothing (kept code is
 * written in the background, older digests removed after).
 */
async function kept(dir: string, ...digests: string[]): Promise<string[]> {
	for (let round = 0; round < 1000; round++) {
		const files = (await readdir(dir, { recursive: true }).catch(() => [])).filter((file) => file.includes("/"));
		const writing = files.some((file) => file.split("/")[1]!.startsWith("."));
		const names = files.map((file) => file.split("/")[1]!);
		const twice = new Set(files.map((file) => file.split("/")[0])).size !== files.length;
		if (!writing && !twice && digests.every((digest) => names.includes(digest))) return files.sort();
		await new Promise((resolve) => setImmediate(resolve));
	}
	throw new Error(`test: the code cache did not keep ${digests.join(", ")}`);
}

// Off as in every process with a plugin runtime: V8's own compilation cache would answer a source it compiled before.
createPluginRuntime();

describe("compiling from kept code", () => {
	it("keeps a facet's code after its first evaluation and compiles its next from it, the same facet", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		const { plugin: a, built } = await scriptOf(root, "a");
		const dir = join(await tempRoot(), "v8");
		const cache = new CodeCache(dir);
		const first = evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: a, codeCache: cache });
		expect(await kept(dir, built.digest)).toHaveLength(1);
		expect(cache.compile(built.source, "/probe.js", "a", "worker", built.digest).cached).toBe(true);
		const second = evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: a, codeCache: cache });
		expect(second).not.toBe(first);
		const host = createHost({ onError: () => {} });
		await host.load([{ name: "a", facet: second }], context);
		const Item = local("test.a", { version: 1, params: {}, members: { label: str() } });
		expect((await host.get(Item, {}, context)).label.value).toBe("a1");
		await host.close(context);
	});

	it("compiles from the source when V8 refuses the kept code, and keeps it again", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		const { plugin: a, built } = await scriptOf(root, "a");
		const dir = join(await tempRoot(), "v8");
		const cache = new CodeCache(dir);
		evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: a, codeCache: cache });
		const [file] = await kept(dir, built.digest);
		await writeFile(join(dir, file!), "not V8's code");
		expect(cache.compile(built.source, "/probe.js", "a", "worker", built.digest).cached).toBe(false);
		evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: a, codeCache: cache });
		for (let round = 0; round < 1000 && (await readFile(join(dir, file!), "utf8")) === "not V8's code"; round++) {
			await new Promise((resolve) => setImmediate(resolve));
		}
		expect(cache.compile(built.source, "/probe.js", "a", "worker", built.digest).cached).toBe(true);
	});

	it("replaces a facet's older digest with a newer one's; another plugin's stays", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		await plugin(root, "b", "b1");
		const dir = join(await tempRoot(), "v8");
		const cache = new CodeCache(dir);
		const digests: string[] = [];
		for (const { plugin: each, built } of await shipped(root)) {
			if (built.kind !== "script") throw new Error("test: a build failed");
			evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: each, codeCache: cache });
			digests.push(built.digest);
		}
		const before = await kept(dir, ...digests);
		await plugin(root, "a", "a2");
		const { plugin: a, built } = await scriptOf(root, "a");
		evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: a, codeCache: cache });
		const after = await kept(dir, built.digest);
		expect(after).toHaveLength(2);
		expect(after.filter((file) => before.includes(file))).toHaveLength(1);
	});

	it("evaluates as without a cache when its folder can't be made or read (a file in its place)", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		const { plugin: a, built } = await scriptOf(root, "a");
		const blocked = join(await tempRoot(), "v8");
		await writeFile(blocked, "a file, no folder");
		const cache = new CodeCache(blocked);
		for (let i = 0; i < 2; i++) {
			const facet = evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: a, codeCache: cache });
			expect(typeof facet.setup).toBe("function");
		}
		expect(cache.compile(built.source, "/probe.js", "a", "worker", built.digest).cached).toBe(false);
	});
});

describe("what it keeps alive", () => {
	it("nothing of a script: a facet evaluated from kept code and a compiled script are collected once dropped", async () => {
		const root = await tempRoot();
		await plugin(root, "a", "a1");
		const { plugin: a, built } = await scriptOf(root, "a");
		const dir = join(await tempRoot(), "v8");
		const cache = new CodeCache(dir);
		evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: a, codeCache: cache });
		await kept(dir, built.digest);
		const refs = (() => {
			const facet = evaluateFacet(built, { hostPackages: HOST_PACKAGES, plugin: a, codeCache: cache });
			const compiled = cache.compile(built.source, "/probe.js", "a", "worker", built.digest);
			expect(compiled.cached).toBe(true);
			compiled.script.runInThisContext();
			return [new WeakRef(facet), new WeakRef(compiled.script)];
		})();
		await expectCollected(...refs);
	});

	it("a facet a runtime's reload replaced, its code kept and its successor's compiled from kept code", async () => {
		const root = await tempRoot();
		const probed = (label: string) =>
			writePlugin(root, "a", {
				"worker.ts": [
					'import { constant, defineFacet, local, str } from "@earendil-works/chord";',
					'const Item = local("test.a", { version: 1, params: {}, members: { label: str() } });',
					`const facet = defineFacet((host) => host.serve(Item, () => ({ label: constant(${JSON.stringify(label)}) })));`,
					"globalThis.codeCacheProbe?.push(new WeakRef(facet));",
					"export default facet;",
				].join("\n"),
			});
		const facets: WeakRef<object>[] = [];
		vi.stubGlobal("codeCacheProbe", facets);
		await probed("a1");
		const dir = join(await tempRoot(), "v8");
		const runtime = createPluginRuntime({ codeCache: new CodeCache(dir) });
		const host = createHost({ onError: () => {} });
		const first = await shipped(root);
		await runtime.load(host, { kind: "worker", core: [], scripts: first, modules: HOST_PACKAGES }, context);
		await kept(dir, digestOf(first));
		await probed("a2");
		const second = await shipped(root);
		await runtime.reload(host, second, context);
		await kept(dir, digestOf(second));
		const Item = local("test.a", { version: 1, params: {}, members: { label: str() } });
		expect((await host.get(Item, {}, context)).label.value).toBe("a2");
		expect(facets).toHaveLength(2);
		await expectCollected(facets[0]!);
		await host.close(context);
	});
});
