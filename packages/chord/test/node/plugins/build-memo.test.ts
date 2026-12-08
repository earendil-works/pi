// Tests of the build memo for test harnesses (ERNDL-1586, `src/node/plugins/build-memo.ts`). A kept build is handed out
// only while the region its resolution could consult is as it was before it was built, and each way one could be stale
// is a case, each compared with a fresh build:
// - facets: an edited input; the same plugin from another directory or root (ERNDL-1548's case); a new file beside an
//   input; an entry turned from a directory into a file; a directory replaced in place; a package.json changed; an
//   install; a link retargeted; an edited default-loader file (.txt); other build options; one kept build per slot;
// - bases: an edit, a link in a directory with no input, a workspace relinked by an install, the conditions, a
//   tsconfig (never kept), a nested npm dependency (kept);
// - builds under way: one build per slot after an edit and after a rejection, a joiner never taking an unchecked
//   result, failures never kept, a change during the build;
// - what the memo serves, a walk read without an answer, a caller's context, two components sharing builds (an apply
//   rebuilding the edited plugin only), GC of a dropped memo and of the checks' reads.
// Not covered, by decision: two edits within one build that leave the region as it was (a save and its revert).

import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { ContentReads } from "../../../src/node/plugins/content-reads.ts";
import {
	type BaseRequest,
	BuildMemo,
	type BuildOptions,
	type BuiltFacet,
	buildFacet,
	createPlugins,
	discoverPlugins,
	type Plugin,
} from "../../../src/node/plugins/index.ts";
import { buildBase } from "../../../src/node/surfaces/bundle.ts";
import { WEB_PREFIX } from "../../../src/node/surfaces/index.ts";
import { expectCollected } from "../../support.ts";
import { HOST_PACKAGES, KINDS, kindsOf, tempRoot, writeFiles, writePackage, writePlugin } from "./support.ts";

const NODE: BuildOptions = { hostPackages: ["@earendil-works/chord"], platform: "node" };

/** The plugin named `name` under `root`, as discovery finds it now, and every plugin it found. */
async function discovered(root: string, name: string): Promise<{ plugin: Plugin; plugins: readonly Plugin[] }> {
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	return { plugin: plugins.find((each) => each.name === name)!, plugins };
}

/** A memo over `under`, and a lookup of a plugin's facet through it that counts the builds it ran. */
function memoOver(...under: string[]) {
	const memo = new BuildMemo({ under });
	let builds = 0;
	const facet = (plugin: Plugin, kind = "server", options: BuildOptions = NODE) =>
		memo.facet(
			plugin,
			kind,
			options,
			() => {
				builds++;
				return buildFacet(plugin, kind, options, context);
			},
			context,
		);
	return { memo, facet, builds: () => builds };
}

/** `built`'s script source, failing the test when the build failed. */
function source(built: BuiltFacet): string {
	if (built.kind === "failed") throw new Error(`build failed: ${built.errors.join("\n")}`);
	return built.source;
}

/** A server facet logging `text` (so the text lands in its source), after `imports`. */
const SERVER = (imports: string, text: string) => `${imports}\nexport default () => { console.log(${text}); };\n`;

/** Expects the memo's facet of `plugin` to be what a fresh build gives now. */
async function expectFresh(lookup: () => Promise<BuiltFacet>, plugin: Plugin): Promise<void> {
	expect(source(await lookup())).toBe(source(await buildFacet(plugin, "server", NODE, context)));
}

describe("a kept facet build", () => {
	it("is handed out while nothing it read changed; an edited input builds again", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib.ts";', "v"),
			"lib.ts": 'export const v = "one";',
		});
		const { plugin } = await discovered(root, "p");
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
		const fromA = await facet((await discovered(a, "reader")).plugin);
		const fromB = await facet((await discovered(b, "reader")).plugin);
		expect(builds()).toBe(2);
		expect(fromB).not.toBe(fromA);
		// The same directory reached through another root (a root of links) is another root's plugin.
		const links = await tempRoot();
		await symlink(join(a, "reader"), join(links, "reader"));
		const linked = (await discovered(links, "reader")).plugin;
		expect(linked.dir).toBe((await discovered(a, "reader")).plugin.dir);
		const { facet: overLinks, builds: linkedBuilds } = memoOver(a, links);
		await overLinks((await discovered(a, "reader")).plugin);
		await overLinks(linked);
		expect(linkedBuilds()).toBe(2);
	});

	it("builds again for a new file beside an input that resolution now takes (lib.ts beside lib.js)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib";', "v"),
			"lib.js": 'export const v = "js";',
		});
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect(source(await facet(plugin))).toContain('"js"');
		await writeFiles(join(root, "p"), { "lib.ts": 'export const v = "ts";' });
		await expectFresh(() => facet(plugin), plugin);
		expect(builds()).toBe(2);
	});

	it("builds again when an entry beside an input turns from a directory into a file (its kind, as the watcher compares)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib";', "v"),
			"lib.js": 'export const v = "js";',
		});
		await mkdir(join(root, "p", "lib.ts"));
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect(source(await facet(plugin))).toContain('"js"');
		await rm(join(root, "p", "lib.ts"), { recursive: true });
		await writeFile(join(root, "p", "lib.ts"), 'export const v = "ts";');
		await expectFresh(() => facet(plugin), plugin);
		expect(builds()).toBe(2);
	});

	it("builds again when an entry beside an input turns from a file into a directory (its kind, as the watcher compares)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib";', "v"),
			"lib.js": 'export const v = "js";',
			"lib.ts": 'export const v = "ts";',
		});
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect(source(await facet(plugin))).toContain('"ts"');
		await rm(join(root, "p", "lib.ts"));
		await mkdir(join(root, "p", "lib.ts"));
		await expectFresh(() => facet(plugin), plugin);
		expect(builds()).toBe(2);
	});

	it("builds again for a directory replaced in place by a copy with the same files", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib/v.ts";', "v"),
			"lib/v.ts": 'export const v = "v";',
		});
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		await facet(plugin);
		await cp(join(root, "p", "lib"), join(root, "lib-copy"), { recursive: true });
		await rm(join(root, "p", "lib"), { recursive: true });
		await rename(join(root, "lib-copy"), join(root, "p", "lib"));
		await facet(plugin);
		expect(builds()).toBe(2);
	});

	it("builds again for a package.json changed above its inputs, though the plugin passed is the old discovery's", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const { plugin } = await discovered(root, "p");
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
		const { plugin } = await discovered(root, "p");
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
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect(source(await facet(plugin))).toContain('"one"');
		await rm(join(root, "shared"));
		await symlink(join(root, "two"), join(root, "shared"));
		await expectFresh(() => facet(plugin), plugin);
		expect(builds()).toBe(2);
	});

	it("builds again for an edited file of esbuild's default loader (.txt), now an input of its build", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import message from "./message.txt";', "message"),
			"message.txt": "first_message",
		});
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		expect(source(await facet(plugin))).toContain("first_message");
		await writeFile(join(root, "p", "message.txt"), "other_message");
		expect(source(await facet(plugin))).toContain("other_message");
		expect(builds()).toBe(2);
	});

	it("builds again when a link of its root outside the memo's directories (a harness's root of links) points elsewhere", async () => {
		const [a, b] = [await tempRoot(), await tempRoot()];
		await writePlugin(a, "reader", { "server.ts": SERVER("", '"a"') });
		await writePlugin(b, "reader", { "server.ts": SERVER("", '"b"') });
		const links = await tempRoot();
		await symlink(join(a, "reader"), join(links, "reader"));
		const { plugin } = await discovered(links, "reader");
		const { facet, builds } = memoOver(a, b);
		expect(source(await facet(plugin))).toContain('"a"');
		await rm(join(links, "reader"));
		await symlink(join(b, "reader"), join(links, "reader"));
		// The old discovery's plugin, as a component that has not discovered again yet passes it.
		await facet(plugin);
		expect(builds()).toBe(2);
	});

	it("keeps each kind, platform, host package list, API, public path and linked repositories apart", async () => {
		const root = await tempRoot();
		const elsewhere = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"s"'), "worker.ts": SERVER("", '"w"') });
		await writePlugin(elsewhere, "q", { "server.ts": SERVER("", '"q"') });
		await symlink(join(elsewhere, "q"), join(root, "q"));
		const { plugin, plugins } = await discovered(root, "p");
		const { facet, builds } = memoOver(root, elsewhere);
		const variants: [string, BuildOptions][] = [
			["server", NODE],
			["worker", NODE],
			["server", { ...NODE, platform: "browser" }],
			["server", { ...NODE, hostPackages: ["@earendil-works/chord", "other"] }],
			["server", { ...NODE, publicPath: "/elsewhere/" }],
			["server", { ...NODE, api: { name: "@earendil-works/chord", versions: ["v1"] } }],
			["server", { ...NODE, plugins }],
		];
		for (const [kind, options] of variants) await facet(plugin, kind, options);
		expect(builds()).toBe(variants.length);
		for (const [kind, options] of variants) await facet(plugin, kind, options);
		expect(builds()).toBe(variants.length);
	});

	it("keeps one build per slot: the builds a newer one replaced are collected", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const memo = new BuildMemo({ under: [root] });
		/** Five builds of one slot, each after a manifest edit; weak references to the four replaced ones. */
		const replaced = async () => {
			const refs: WeakRef<object>[] = [];
			for (let version = 0; version < 5; version++) {
				await writeFile(join(dir, "package.json"), JSON.stringify({ type: "module", version: `1.0.${version}` }));
				const { plugin } = await discovered(root, "p");
				const built = await memo.facet(
					plugin,
					"server",
					NODE,
					() => buildFacet(plugin, "server", NODE, context),
					context,
				);
				if (version < 4) refs.push(new WeakRef(built));
			}
			return refs;
		};
		await expectCollected(...(await replaced()));
		expect(memo).toBeDefined();
	});
});

/** A memo over a new root with `files` (its `page.ts` the entry), and a lookup of its base that counts its builds. */
async function baseOver(files: Readonly<Record<string, string>>, conditions: readonly string[] = []) {
	const root = await tempRoot();
	await writeFiles(root, files);
	const memo = new BuildMemo({ under: [root] });
	const request: BaseRequest = {
		entry: join(root, "page.ts"),
		platform: "browser",
		prefix: WEB_PREFIX,
		resolution: { conditions },
	};
	let builds = 0;
	const fresh = (asked: BaseRequest = request) =>
		buildBase(asked.entry, asked.platform, asked.prefix, asked.resolution, context);
	const base = (asked: BaseRequest = request) =>
		memo.base(
			asked,
			() => {
				builds++;
				return fresh(asked);
			},
			context,
		);
	return { root, memo, request, base, fresh, builds: () => builds };
}

describe("a kept base bundle", () => {
	it("is handed out for the same request while its inputs are unchanged; an edit builds again", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "./v.ts"; console.log(v);',
			"v.ts": 'export const v = "one";',
		});
		const first = await t.base();
		expect(await t.base()).toBe(first);
		expect(t.builds()).toBe(1);
		await writeFile(join(t.root, "v.ts"), 'export const v = "two";');
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		expect(t.builds()).toBe(2);
	});

	it("keeps each prefix, platform and set of conditions apart", async () => {
		const t = await baseOver({ "page.ts": "console.log(1);" });
		const requests: BaseRequest[] = [
			t.request,
			{ ...t.request, prefix: "/elsewhere/" },
			{ ...t.request, platform: "sandbox" },
			{ ...t.request, resolution: { conditions: ["special"] } },
		];
		for (const request of requests) await t.base(request);
		expect(t.builds()).toBe(requests.length);
	});

	it("builds again when the conditions differ: the package export they pick", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "dep"; console.log(v);',
			"node_modules/.package-lock.json": "lock",
			"node_modules/dep/package.json": JSON.stringify({
				name: "dep",
				exports: { special: "./a.js", default: "./b.js" },
			}),
			"node_modules/dep/a.js": 'export const v = "alpha";',
			"node_modules/dep/b.js": 'export const v = "bravo";',
		});
		const special = { ...t.request, resolution: { conditions: ["special"] } };
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		expect((await t.base(special)).hash).toBe((await t.fresh(special)).hash);
		expect((await t.base(special)).hash).not.toBe((await t.base()).hash);
	});

	it("never keeps a base built through a tsconfig (its paths and extends are no recorded input)", async () => {
		const config = (name: string) => JSON.stringify({ compilerOptions: { paths: { alias: [`./${name}.ts`] } } });
		const t = await baseOver({
			"page.ts": 'import { v } from "alias"; console.log(v);',
			"tsconfig.json": config("a"),
			"a.ts": 'export const v = "alpha";',
			"b.ts": 'export const v = "bravo";',
		});
		const configured = { ...t.request, resolution: { conditions: [], tsconfig: join(t.root, "tsconfig.json") } };
		await t.base(configured);
		await writeFile(join(t.root, "tsconfig.json"), config("b"));
		expect((await t.base(configured)).hash).toBe((await t.fresh(configured)).hash);
		expect(t.builds()).toBe(2);
	});

	it("builds again when a link in a directory holding no input points elsewhere", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "./links/shared"; console.log(v);',
			"one.ts": 'export const v = "one";',
			"two.ts": 'export const v = "two";',
		});
		await mkdir(join(t.root, "links"));
		await symlink("../one.ts", join(t.root, "links", "shared.ts"));
		const before = (await t.base()).hash;
		await rm(join(t.root, "links", "shared.ts"));
		await symlink("../two.ts", join(t.root, "links", "shared.ts"));
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(before);
		expect((await t.base()).hash).toBe(want);
	});

	it("builds again for a workspace relinked by an install, though no input lies under node_modules", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "dep"; console.log(v);',
			"node_modules/.package-lock.json": "before",
			"one/package.json": '{"main":"index.js"}',
			"one/index.js": 'export const v = "one";',
			"two/package.json": '{"main":"index.js"}',
			"two/index.js": 'export const v = "two";',
		});
		const link = join(t.root, "node_modules", "dep");
		await symlink("../one", link);
		const before = (await t.base()).hash;
		await rm(link);
		await symlink("../two", link);
		await writeFile(join(t.root, "node_modules", ".package-lock.json"), "after");
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(before);
		expect((await t.base()).hash).toBe(want);
	});

	it("keeps a base using a nested npm dependency (its top's install covers it)", async () => {
		const t = await baseOver({
			"page.ts": 'import { a } from "outer"; console.log(a);',
			"node_modules/.package-lock.json": "lock",
			"node_modules/outer/package.json": '{"main":"index.js"}',
			"node_modules/outer/index.js": 'export { a } from "inner";',
			"node_modules/outer/node_modules/inner/package.json": '{"main":"index.js"}',
			"node_modules/outer/node_modules/inner/index.js": 'export const a = "nested";',
		});
		await t.base();
		await t.base();
		expect(t.builds()).toBe(1);
	});
});

describe("builds under way", () => {
	it("runs one replacement for three lookups after an edit", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"before"') });
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		await facet(plugin);
		await writeFile(join(root, "p", "server.ts"), SERVER("", '"after"'));
		const results = await Promise.all([facet(plugin), facet(plugin), facet(plugin)]);
		expect(builds()).toBe(2);
		for (const result of results) expect(source(result)).toContain('"after"');
	});

	it("runs one build for the joiners of a build that rejected (its owner's context ended)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const { plugin } = await discovered(root, "p");
		const { memo, facet, builds } = memoOver(root);
		const owner = memo.facet(
			plugin,
			"server",
			NODE,
			async () => {
				throw new Error("the owner's context ended");
			},
			context,
		);
		const joiners = [facet(plugin), facet(plugin), facet(plugin)];
		await expect(owner).rejects.toThrow("the owner's context ended");
		for (const joined of await Promise.all(joiners)) expect(source(joined)).toContain('"p"');
		expect(builds()).toBe(1);
	});

	it("gives a joiner that asked after a save its own build, never the owner's unchecked result", async () => {
		const root = await tempRoot();
		const outside = await tempRoot();
		await writeFile(join(root, "page.ts"), "");
		const file = join(outside, "input.ts");
		await writeFile(file, "first");
		const memo = new BuildMemo({ under: [root] });
		const request: BaseRequest = {
			entry: join(root, "page.ts"),
			platform: "browser",
			prefix: "/",
			resolution: { conditions: [] },
		};
		const fresh = async () => {
			const text = await readFile(file, "utf8");
			return { text, inputs: new Map([[file, createHash("sha256").update(text).digest("hex")]]) };
		};
		const read = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const owner = memo.base(
			request,
			async () => {
				const result = await fresh();
				read.resolve();
				await finish.promise;
				return result;
			},
			context,
		);
		await read.promise;
		await writeFile(file, "next");
		const joiner = memo.base(request, fresh, context);
		finish.resolve();
		expect((await owner).text).toBe("first");
		expect((await joiner).text).toBe("next");
	});

	it("checks a kept build for a joiner that asked after a save during the owner's build", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"server.ts": SERVER('import { v } from "./lib.ts";', "v"),
			"lib.ts": 'export const v = "first";',
		});
		const { plugin } = await discovered(root, "p");
		const memo = new BuildMemo({ under: [root] });
		const built = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const owner = memo.facet(
			plugin,
			"server",
			NODE,
			async () => {
				const result = await buildFacet(plugin, "server", NODE, context);
				built.resolve();
				await finish.promise;
				return result;
			},
			context,
		);
		await built.promise;
		await writeFile(join(root, "p", "lib.ts"), 'export const v = "next";');
		const joiner = memo.facet(plugin, "server", NODE, () => buildFacet(plugin, "server", NODE, context), context);
		finish.resolve();
		expect(source(await owner)).toContain('"first"');
		expect(source(await joiner)).toContain('"next"');
	});

	it("keeps no failed build", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": "export default (" });
		const { plugin } = await discovered(root, "p");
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
		const { plugin } = await discovered(root, "p");
		const memo = new BuildMemo({ under: [root] });
		let builds = 0;
		const during = await memo.facet(
			plugin,
			"server",
			NODE,
			async () => {
				builds++;
				const built = await buildFacet(plugin, "server", NODE, context);
				// Resolution is done; a file it would now take arrives before the build ends.
				await writeFile(join(root, "p", "lib.ts"), 'export const v = "ts";');
				return built;
			},
			context,
		);
		expect(source(during)).toContain('"js"');
		const next = await memo.facet(
			plugin,
			"server",
			NODE,
			() => {
				builds++;
				return buildFacet(plugin, "server", NODE, context);
			},
			context,
		);
		expect(source(next)).toContain('"ts"');
		expect(builds).toBe(2);
	});
});

describe("what the memo serves", () => {
	it("builds a plugin outside its directories every time", async () => {
		const [root, elsewhere] = [await tempRoot(), await tempRoot()];
		await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const { facet, builds } = memoOver(elsewhere);
		const { plugin } = await discovered(root, "p");
		await facet(plugin);
		await facet(plugin);
		expect(builds()).toBe(2);
	});

	it("keeps no build that read a file outside its directories (copied from the root beside the plugin)", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "shared/x.ts": 'export const v = "x";' });
		await writePlugin(root, "p", { "server.ts": SERVER('import { v } from "../shared/x.ts";', "v") });
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(join(root, "p"));
		await facet(plugin);
		await facet(plugin);
		expect(builds()).toBe(2);
	});

	it("keeps no base whose walk found no descriptor for a listing: a directory it could not see may change unseen", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "./links/shared"; console.log(v);',
			"one.ts": 'export const v = "one";',
			"two.ts": 'export const v = "two";',
		});
		const links = join(t.root, "links");
		await mkdir(links);
		await symlink("../one.ts", join(links, "shared.ts"));
		const list = ContentReads.prototype.list;
		try {
			ContentReads.prototype.list = function (path, listContext) {
				return path === links
					? Promise.resolve({ kind: "unknown", error: new Error("EMFILE") })
					: list.call(this, path, listContext);
			};
			await t.base();
		} finally {
			ContentReads.prototype.list = list;
		}
		await rm(join(links, "shared.ts"));
		await symlink("../two.ts", join(links, "shared.ts"));
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		expect(t.builds()).toBe(2);
	});

	it("keeps no build whose walk found no descriptor for a read: an unknown lockfile is no proven absence", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(
			root,
			"p",
			{ "server.ts": SERVER('import { v } from "dep";', "v") },
			{ dependencies: { dep: "1.0.0" } },
		);
		await writePackage(dir, "dep", { "index.js": 'exports.v = "old";' });
		const lockfile = join(dir, "node_modules", ".package-lock.json");
		await writeFile(lockfile, "before");
		const { plugin } = await discovered(root, "p");
		const { facet, builds } = memoOver(root);
		const read = ContentReads.prototype.read;
		try {
			ContentReads.prototype.read = function (path, readContext) {
				return path === lockfile
					? Promise.resolve({ kind: "unknown", error: new Error("EMFILE") })
					: read.call(this, path, readContext);
			};
			await facet(plugin);
		} finally {
			ContentReads.prototype.read = read;
		}
		await writeFile(join(dir, "node_modules", "dep", "index.js"), 'exports.v = "new";');
		await rm(lockfile);
		await expectFresh(() => facet(plugin), plugin);
		expect(builds()).toBe(2);
	});
});

describe("a caller's context", () => {
	it("ends a joiner's wait for another's build; the owner's build goes on and is kept", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", { "server.ts": SERVER("", '"p"') });
		const { plugin } = await discovered(root, "p");
		const memo = new BuildMemo({ under: [root] });
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const owner = memo.facet(
			plugin,
			"server",
			NODE,
			async () => {
				started.resolve();
				await finish.promise;
				return buildFacet(plugin, "server", NODE, context);
			},
			context,
		);
		await started.promise;
		const ended = new AbortController();
		const joiner = memo.facet(
			plugin,
			"server",
			NODE,
			() => buildFacet(plugin, "server", NODE, context),
			withAbortSignal(ended.signal, context),
		);
		ended.abort(new Error("the joiner closed"));
		await expect(joiner).rejects.toThrow();
		finish.resolve();
		const built = await owner;
		let builds = 0;
		const again = await memo.facet(
			plugin,
			"server",
			NODE,
			() => {
				builds++;
				return buildFacet(plugin, "server", NODE, context);
			},
			context,
		);
		expect(again).toBe(built);
		expect(builds).toBe(0);
	});
});

describe("plugin components sharing a memo", () => {
	it("hands a second component the first's builds; an apply after an edit rebuilds only the edited plugin", async () => {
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
			const applied = await second.apply(
				[{ name: "server", kinds: ["server"], reload: async () => ({ hosts: [] }) }],
				context,
			);
			expect(applied.stopped).toBeUndefined();
			const three = new Map((second.current("server") ?? []).map(({ plugin, built }) => [plugin.name, built]));
			expect(source(three.get("a")!)).toContain('"a2"');
			expect(three.get("b")).toBe(one.get("b"));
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
		const { plugin } = await discovered(root, "p");
		/** A memo holding one kept build, known only by weak references. */
		const kept = async () => {
			const memo = new BuildMemo({ under: [root] });
			const built = await memo.facet(
				plugin,
				"server",
				NODE,
				() => buildFacet(plugin, "server", NODE, context),
				context,
			);
			return [new WeakRef(memo), new WeakRef(built)];
		};
		await expectCollected(...(await kept()));
	});

	it("keeps no read of a check once it settled", async () => {
		const root = await tempRoot();
		const entry = join(root, "page.ts");
		await writeFile(entry, "x");
		const memo = new BuildMemo({ under: [root] });
		const request: BaseRequest = { entry, platform: "browser", prefix: "/", resolution: { conditions: [] } };
		const hash = createHash("sha256").update("x").digest("hex");
		const fresh = async () => ({ inputs: new Map([[entry, hash]]) });
		await memo.base(request, fresh, context);
		const list = ContentReads.prototype.list;
		let checked: WeakRef<object> | undefined;
		try {
			ContentReads.prototype.list = async function (path, listContext) {
				const listing = await list.call(this, path, listContext);
				if (path === root && listing !== undefined) checked = new WeakRef(listing);
				return listing;
			};
			await memo.base(request, fresh, context);
		} finally {
			ContentReads.prototype.list = list;
		}
		await expectCollected(checked!);
		expect(memo).toBeDefined();
	});
});
