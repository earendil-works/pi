// Tests of the build memo for test harnesses (ERNDL-1586, `src/node/plugins/build-memo.ts`): a kept build is handed out
// only while it is current by the watcher's rules, every way one could be stale a case: an edited input, the same
// plugin from another directory or root (ERNDL-1548's case), a new file beside an input, a `package.json` changed, an
// install, a link retargeted, other build options; one build per key at a time, a rejected owner's joiner building
// itself; failures never kept; a change made during the build; what lies outside the memo's directories; base bundles;
// two plugin components sharing builds; GC of a dropped memo.

import { createHash } from "node:crypto";
import { cp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import {
	BuildMemo,
	type BuildOptions,
	type BuiltFacet,
	buildFacet,
	createPlugins,
	discoverPlugins,
	type Plugin,
} from "../../../src/node/plugins/index.ts";
import { expectCollected } from "../../support.ts";
import { HOST_PACKAGES, KINDS, kindsOf, tempRoot, writeFiles, writePackage, writePlugin } from "./support.ts";

const NODE: BuildOptions = { hostPackages: ["@earendil-works/chord"], platform: "node" };

/** The plugin named `name` under `root`, as discovery finds it now. */
async function discovered(root: string, name: string): Promise<Plugin> {
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	return plugins.find((each) => each.name === name)!;
}

/** A memo over `under`, and a lookup of `plugin`'s server facet through it that counts the builds it ran. */
function memoOver(...under: string[]) {
	const memo = new BuildMemo({ under });
	let builds = 0;
	const facet = (plugin: Plugin, kind = "server", options: BuildOptions = NODE) =>
		memo.facet(plugin, kind, options, () => {
			builds++;
			return buildFacet(plugin, kind, options, context);
		});
	return { memo, facet, builds: () => builds };
}

/** `built`'s script source, failing the test when the build failed. */
function source(built: BuiltFacet): string {
	if (built.kind === "failed") throw new Error(`build failed: ${built.errors.join("\n")}`);
	return built.source;
}

/** A server facet exporting a facet that logs `text` (so the text lands in its source). */
const SERVER = (imports: string, text: string) => `${imports}\nexport default () => { console.log(${text}); };\n`;

describe("a kept facet build", () => {
	it("is handed out while nothing it read changed; an edited input builds again", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib.ts";', "v"),
			"lib.ts": 'export const v = "one";',
		});
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		const first = await facet(plugin);
		expect(await facet(plugin)).toBe(first);
		expect(builds()).toBe(1);
		await writeFiles(join(root, "p"), { "lib.ts": 'export const v = "two";' });
		const second = await facet(plugin);
		expect(builds()).toBe(2);
		expect(source(second)).toContain('"two"');
		expect(await facet(plugin)).toBe(second);
	});

	it("never goes to the same plugin from another directory or root (identical source; ERNDL-1548's case)", async () => {
		const [a, b] = [await tempRoot(), await tempRoot()];
		for (const root of [a, b]) await writePlugin(root, "reader", { "server.ts": SERVER("", '"same"') });
		const { facet, builds } = memoOver(a, b);
		const fromA = await facet(await discovered(a, "reader"));
		const fromB = await facet(await discovered(b, "reader"));
		expect(builds()).toBe(2);
		expect(fromB).not.toBe(fromA);
		// The same directory reached through another root (a root of links) is another root's plugin.
		const links = await tempRoot();
		await symlink(join(a, "reader"), join(links, "reader"));
		const linked = await discovered(links, "reader");
		expect(linked.dir).toBe((await discovered(a, "reader")).dir);
		const { facet: overLinks, builds: linkedBuilds } = memoOver(a, links);
		await overLinks(await discovered(a, "reader"));
		await overLinks(linked);
		expect(linkedBuilds()).toBe(2);
	});

	it("builds again for a new file beside an input that resolution now takes (lib.ts beside lib.js)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib";', "v"),
			"lib.js": 'export const v = "js";',
		});
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect(source(await facet(plugin))).toContain('"js"');
		await writeFiles(join(root, "p"), { "lib.ts": 'export const v = "ts";' });
		expect(source(await facet(plugin))).toContain('"ts"');
		expect(builds()).toBe(2);
	});

	it("builds again for a package.json changed above its inputs, though the plugin passed is the old discovery's", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		await facet(plugin);
		await writeFiles(join(root, "p"), {
			"package.json": JSON.stringify({ type: "module", dependencies: { dep: "1.0.0" } }),
		});
		await facet(plugin);
		expect(builds()).toBe(2);
	});

	it("builds again after an install (its top's npm lockfile rewritten); a package edited by hand is not seen, as the watcher doesn't", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(
			root,
			"p",
			{ "server.ts": SERVER('import { v } from "dep";', "v") },
			{ dependencies: { dep: "1.0.0" } },
		);
		await writePackage(dir, "dep", { "index.js": 'exports.v = "one";' });
		await writeFiles(dir, { "node_modules/.package-lock.json": '{"lockfileVersion":3,"v":1}' });
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect(source(await facet(plugin))).toContain('"one"');
		await writeFiles(join(dir, "node_modules", "dep"), { "index.js": 'exports.v = "two";' });
		expect(source(await facet(plugin))).toContain('"one"');
		expect(builds()).toBe(1);
		await writeFiles(dir, { "node_modules/.package-lock.json": '{"lockfileVersion":3,"v":2}' });
		expect(source(await facet(plugin))).toContain('"two"');
		expect(builds()).toBe(2);
	});

	it("builds again when a link its import went through points elsewhere", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "one/x.ts": 'export const v = "one";', "two/x.ts": 'export const v = "two";' });
		await symlink(join(root, "one"), join(root, "shared"));
		await writePlugin(root, "p", { "server.ts": SERVER('import { v } from "../shared/x.ts";', "v") });
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect(source(await facet(plugin))).toContain('"one"');
		await rm(join(root, "shared"));
		await symlink(join(root, "two"), join(root, "shared"));
		expect(source(await facet(plugin))).toContain('"two"');
		expect(builds()).toBe(2);
	});

	it("builds again for a directory replaced in place by a copy with the same files", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib/v.ts";', "v"),
			"lib/v.ts": 'export const v = "v";',
		});
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		await facet(plugin);
		await cp(join(root, "p", "lib"), join(root, "lib-copy"), { recursive: true });
		await rm(join(root, "p", "lib"), { recursive: true });
		await rename(join(root, "lib-copy"), join(root, "p", "lib"));
		await facet(plugin);
		expect(builds()).toBe(2);
	});

	it("keeps each kind, platform, host package list, API and public path apart", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"s"'), "worker.ts": SERVER("", '"w"') });
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		const variants: [string, BuildOptions][] = [
			["server", NODE],
			["worker", NODE],
			["server", { ...NODE, hostPackages: ["@earendil-works/chord", "other"] }],
			["server", { ...NODE, publicPath: "/elsewhere/" }],
			["server", { ...NODE, api: { name: "@earendil-works/chord", versions: ["v1"] } }],
		];
		for (const [kind, options] of variants) await facet(plugin, kind, options);
		expect(builds()).toBe(variants.length);
		for (const [kind, options] of variants) await facet(plugin, kind, options);
		expect(builds()).toBe(variants.length);
	});
});

describe("builds under way", () => {
	it("runs one build for two lookups at once, and the joiner of a build that rejected builds itself", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const plugin = await discovered(root, "p");
		const memo = new BuildMemo({ under: [root] });
		let builds = 0;
		const build = () => {
			builds++;
			return buildFacet(plugin, "server", NODE, context);
		};
		const [a, b] = await Promise.all([
			memo.facet(plugin, "server", NODE, build),
			memo.facet(plugin, "server", NODE, build),
		]);
		expect(builds).toBe(1);
		expect(b).toBe(a);
		const other = { ...NODE, publicPath: "/x/" };
		const owner = memo.facet(plugin, "server", other, async () => {
			builds++;
			throw new Error("the owner's context ended");
		});
		const joiner = memo.facet(plugin, "server", other, build);
		await expect(owner).rejects.toThrow("the owner's context ended");
		expect(source(await joiner)).toContain('"p"');
		expect(builds).toBe(3);
	});

	it("keeps no failed build", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": "export default (" });
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect((await facet(plugin)).kind).toBe("failed");
		expect((await facet(plugin)).kind).toBe("failed");
		expect(builds()).toBe(2);
	});

	it("builds again after a file was added beside an input during the build (compared with the walk before it)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib";', "v"),
			"lib.js": 'export const v = "js";',
		});
		const plugin = await discovered(root, "p");
		const memo = new BuildMemo({ under: [root] });
		let builds = 0;
		const during = await memo.facet(plugin, "server", NODE, async () => {
			builds++;
			const built = await buildFacet(plugin, "server", NODE, context);
			// Resolution is done; a file it would now take arrives before the build ends.
			await writeFile(join(root, "p", "lib.ts"), 'export const v = "ts";');
			return built;
		});
		expect(source(during)).toContain('"js"');
		const next = await memo.facet(plugin, "server", NODE, () => {
			builds++;
			return buildFacet(plugin, "server", NODE, context);
		});
		expect(source(next)).toContain('"ts"');
		expect(builds).toBe(2);
	});
});

describe("what the memo serves", () => {
	it("builds a plugin outside its directories every time", async () => {
		const [root, elsewhere] = [await tempRoot(), await tempRoot()];
		await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const { facet, builds } = memoOver(elsewhere);
		const plugin = await discovered(root, "p");
		await facet(plugin);
		await facet(plugin);
		expect(builds()).toBe(2);
	});

	it("keeps no build that read a file outside its directories (copied from the root beside the plugin)", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "shared/x.ts": 'export const v = "x";' });
		await writePlugin(root, "p", { "server.ts": SERVER('import { v } from "../shared/x.ts";', "v") });
		const plugin = await discovered(root, "p");
		const { facet, builds } = memoOver(join(root, "p"));
		await facet(plugin);
		await facet(plugin);
		expect(builds()).toBe(2);
	});
});

describe("a kept base bundle", () => {
	it("is handed out for the same request while its inputs are unchanged; an edit or another request builds", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "page.ts": "one" });
		const memo = new BuildMemo({ under: [root] });
		let builds = 0;
		const request = { entry: join(root, "page.ts"), platform: "browser", prefix: "/_chord/web/", resolution: {} };
		const build = async () => {
			builds++;
			const bytes = await readFile(request.entry);
			return { inputs: new Map([[request.entry, createHash("sha256").update(bytes).digest("hex")]]) };
		};
		const first = await memo.base(request, build);
		expect(await memo.base(request, build)).toBe(first);
		expect(builds).toBe(1);
		await memo.base({ ...request, resolution: { conditions: ["source"] } }, build);
		expect(builds).toBe(2);
		await writeFiles(root, { "page.ts": "two" });
		expect(await memo.base(request, build)).not.toBe(first);
		expect(builds).toBe(3);
	});
});

describe("plugin components sharing a memo", () => {
	it("hands a second component the first's builds; after an edit only the edited plugin builds again", async () => {
		const root = await tempRoot();
		await writePlugin(root, "a", { "server.ts": SERVER("", '"a"') });
		await writePlugin(root, "b", { "server.ts": SERVER("", '"b"') });
		const memo = new BuildMemo({ under: [root] });
		const component = () =>
			createPlugins({ roots: [root], kinds: kindsOf(HOST_PACKAGES), memo, onError: () => {} }, context);
		const builtOf = async (plugins: ReturnType<typeof component>) =>
			new Map((await plugins.scripts("server", context)).map(({ plugin, built }) => [plugin.name, built]));
		const first = component();
		const second = component();
		try {
			const one = await builtOf(first);
			const two = await builtOf(second);
			expect(two.get("a")).toBe(one.get("a"));
			expect(two.get("b")).toBe(one.get("b"));
			await writeFiles(join(root, "a"), { "server.ts": SERVER("", '"a2"') });
			const third = component();
			try {
				const three = await builtOf(third);
				expect(three.get("a")).not.toBe(one.get("a"));
				expect(source(three.get("a")!)).toContain('"a2"');
				expect(three.get("b")).toBe(one.get("b"));
			} finally {
				third.close();
			}
		} finally {
			first.close();
			second.close();
		}
	});
});

describe("GC", () => {
	it("collects a dropped memo with its kept builds", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const plugin = await discovered(root, "p");
		/** A memo holding one kept build, known only by weak references. */
		const kept = async () => {
			const memo = new BuildMemo({ under: [root] });
			const built = await memo.facet(plugin, "server", NODE, () => buildFacet(plugin, "server", NODE, context));
			return [new WeakRef(memo), new WeakRef(built)];
		};
		await expectCollected(...(await kept()));
	});
});
