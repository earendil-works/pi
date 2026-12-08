// Tests of the build memo for test harnesses (ERNDL-1586, `src/node/surfaces/build-memo.ts`): a kept base bundle is
// handed out only while the closed world esbuild could consult resolving it is as it was before it was built, each way
// one could be stale a case compared with a fresh build:
// - the world under the memo's directories: an edited input, a new file beside one, an entry's kind, a directory
//   replaced in place, a link in a directory holding no input, a workspace relinked (by an install, by hand), an
//   install, a nested npm dependency (kept);
// - above them: a package.json's browser mapping; a change there no resolution looks at (kept), probed without
//   listing the directory; a relative lookup there, resolved or not (an optional require), keeps nothing;
// - links: one leading out of the memo's directories keeps nothing (a symlinked node_modules, a generated directory
//   linked from elsewhere); one inside them is compared and keeps;
// - the request: prefix and platform kept apart, the conditions, a tsconfig (never kept);
// - builds under way: one build per slot after an edit and after a rejection, a joiner never taking an unchecked base,
//   failures never kept, a change during the build;
// - what the memo serves, walk reads without an answer, a caller's context, one kept base per slot, GC.
// Not covered, by decision: two edits within one build that leave the world as it was (a save and its revert), and a
// package edited by hand under node_modules without an install.

import { createHash } from "node:crypto";
import { chmod, cp, mkdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { ContentReads } from "../../../src/node/plugins/content-reads.ts";
import { BuildMemo, type BundleRequest } from "../../../src/node/surfaces/build-memo.ts";
import { buildBase } from "../../../src/node/surfaces/bundle.ts";
import { WEB_PREFIX } from "../../../src/node/surfaces/index.ts";
import { expectCollected } from "../../support.ts";
import { tempRoot, writeFiles } from "../plugins/support.ts";

/**
 * A memo over `under` (the new root with `files`, or a directory of it), its `page.ts` the entry (at `entry`), and a
 * lookup of the base that counts its builds; `fresh` builds without the memo.
 */
async function baseOver(files: Readonly<Record<string, string>>, options: { under?: string; entry?: string } = {}) {
	const root = await tempRoot();
	await writeFiles(root, files);
	const memo = new BuildMemo({ under: [join(root, options.under ?? "")] });
	const request: BundleRequest = {
		entry: join(root, options.entry ?? "page.ts"),
		platform: "browser",
		prefix: WEB_PREFIX,
		resolution: { conditions: [] },
	};
	let builds = 0;
	const fresh = (asked: BundleRequest = request) =>
		buildBase(asked.entry, asked.platform, asked.prefix, asked.resolution, context);
	const base = (asked: BundleRequest = request) =>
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

/** A bundle of `file`'s text as it is now, recorded as the input it read: a build without esbuild. */
async function readingBuild(file: string) {
	const text = await readFile(file, "utf8");
	return { text, inputs: new Map([[file, createHash("sha256").update(text).digest("hex")]]), lookups: [] };
}

/** A request for the entry `entry`. */
const requestOf = (entry: string): BundleRequest => ({
	entry,
	platform: "browser",
	prefix: WEB_PREFIX,
	resolution: { conditions: [] },
});

describe("the world under the memo's directories", () => {
	it("keeps a base while nothing it read changed; an edited input builds again", async () => {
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

	it("builds again for a new file beside an input that resolution now takes (v.ts beside v.js)", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "./v"; console.log(v);',
			"v.js": 'export const v = "js";',
		});
		const before = (await t.base()).hash;
		await writeFile(join(t.root, "v.ts"), 'export const v = "ts";');
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(before);
		expect((await t.base()).hash).toBe(want);
	});

	it("builds again when an entry beside an input turns from a directory into a file, and back", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "./v"; console.log(v);',
			"v.js": 'export const v = "js";',
		});
		await mkdir(join(t.root, "v.ts"));
		await t.base();
		await rm(join(t.root, "v.ts"), { recursive: true });
		await writeFile(join(t.root, "v.ts"), 'export const v = "ts";');
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		await rm(join(t.root, "v.ts"));
		await mkdir(join(t.root, "v.ts"));
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		expect(t.builds()).toBe(3);
	});

	it("builds again for a directory replaced in place by a copy with the same files", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "./lib/v.ts"; console.log(v);',
			"lib/v.ts": 'export const v = "v";',
		});
		await t.base();
		await cp(join(t.root, "lib"), join(t.root, "lib-copy"), { recursive: true });
		await rm(join(t.root, "lib"), { recursive: true });
		await rename(join(t.root, "lib-copy"), join(t.root, "lib"));
		await t.base();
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

	it("builds again for a workspace link retargeted by hand, its lockfile unchanged (the layer's listing)", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "dep"; console.log(v);',
			"node_modules/.package-lock.json": "lock",
			"one/package.json": '{"main":"index.js"}',
			"one/index.js": 'export const v = "one";',
			"two/package.json": '{"main":"index.js"}',
			"two/index.js": 'export const v = "two";',
		});
		const link = join(t.root, "node_modules", "dep");
		await symlink("../one", link);
		await t.base();
		await rm(link);
		await symlink("../two", link);
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		expect(t.builds()).toBe(2);
	});

	it("builds again after an install (its npm lockfile rewritten); a package edited by hand is not seen, as the watcher doesn't", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "dep"; console.log(v);',
			"node_modules/.package-lock.json": "one",
			"node_modules/dep/package.json": '{"name":"dep","main":"index.js"}',
			"node_modules/dep/index.js": 'export const v = "one";',
		});
		const first = await t.base();
		await writeFile(join(t.root, "node_modules", "dep", "index.js"), 'export const v = "two";');
		expect(await t.base()).toBe(first);
		await writeFile(join(t.root, "node_modules", ".package-lock.json"), "two");
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		expect(t.builds()).toBe(2);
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

describe("the world above the memo's directories", () => {
	it("builds again when a package.json above them maps a file elsewhere (browser)", async () => {
		const mapping = (target: string) =>
			JSON.stringify({ name: "x", browser: { "./src/value.js": `./src/${target}.js` } });
		const t = await baseOver(
			{
				"package.json": mapping("one"),
				"src/page.ts": 'import { v } from "./value.js"; console.log(v);',
				"src/value.js": 'export const v = "fallback";',
				"src/one.js": 'export const v = "alpha";',
				"src/two.js": 'export const v = "bravo";',
			},
			{ under: "src", entry: "src/page.ts" },
		);
		const before = (await t.base()).hash;
		await writeFile(join(t.root, "package.json"), mapping("two"));
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(before);
		expect((await t.base()).hash).toBe(want);
	});

	it("builds again when a package.json appears above them (a resolution looks for one there)", async () => {
		const t = await baseOver(
			{
				"src/page.ts": 'import { v } from "./value.js"; console.log(v);',
				"src/value.js": 'export const v = "fallback";',
				"src/two.js": 'export const v = "bravo";',
			},
			{ under: "src", entry: "src/page.ts" },
		);
		const before = (await t.base()).hash;
		await writeFile(
			join(t.root, "package.json"),
			JSON.stringify({ name: "x", browser: { "./src/value.js": "./src/two.js" } }),
		);
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(before);
		expect((await t.base()).hash).toBe(want);
	});

	it("keeps a base when a directory above them gains an entry no resolution looks at", async () => {
		const t = await baseOver({ "src/page.ts": "console.log(1);" }, { under: "src", entry: "src/page.ts" });
		await t.base();
		await writeFile(join(t.root, "notes.txt"), "beside, not looked at");
		await mkdir(join(dirname(t.root), `${t.root.split("/").at(-1)}-sibling`));
		await t.base();
		expect(t.builds()).toBe(1);
		await rm(join(dirname(t.root), `${t.root.split("/").at(-1)}-sibling`), { recursive: true });
	});
});

describe("lookups and links that leave the memo's directories", () => {
	it("keeps no base whose relative import resolved in a directory above them (a preferred candidate may arrive there)", async () => {
		const t = await baseOver(
			{ "repo/page.ts": 'import { v } from "../shared"; console.log(v);', "shared.js": 'export const v = "alpha";' },
			{ under: "repo", entry: "repo/page.ts" },
		);
		const first = await t.base();
		await writeFile(join(t.root, "shared.ts"), 'export const v = "bravo";');
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(first.hash);
		expect((await t.base()).hash).toBe(want);
		expect(t.builds()).toBe(2);
	});

	it("keeps no base whose optional relative require looked above them and found nothing (it may appear)", async () => {
		const t = await baseOver(
			{ "repo/page.ts": 'try { console.log(require("../generated").v); } catch { console.log("none"); }' },
			{ under: "repo", entry: "repo/page.ts" },
		);
		const first = await t.base();
		expect([...first.inputs.keys()]).toEqual([join(t.root, "repo", "page.ts")]);
		await writeFile(join(t.root, "generated.ts"), 'export const v = "bravo";');
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(first.hash);
		expect((await t.base()).hash).toBe(want);
		expect(t.builds()).toBe(2);
	});

	it("keeps no base when node_modules is a link out of them (an install elsewhere relinking a workspace)", async () => {
		const deps = await tempRoot();
		const t = await baseOver({
			"page.ts": 'import { v } from "dep"; console.log(v);',
			"a/package.json": '{"main":"index.js"}',
			"a/index.js": 'export const v = "alpha";',
			"b/package.json": '{"main":"index.js"}',
			"b/index.js": 'export const v = "bravo";',
		});
		await symlink(deps, join(t.root, "node_modules"));
		await symlink(join(t.root, "a"), join(deps, "dep"));
		await writeFile(join(deps, ".package-lock.json"), "old");
		const first = await t.base();
		await rm(join(deps, "dep"));
		await symlink(join(t.root, "b"), join(deps, "dep"));
		await writeFile(join(deps, ".package-lock.json"), "new");
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(first.hash);
		expect((await t.base()).hash).toBe(want);
		expect(t.builds()).toBe(2);
	});

	it("keeps no base resolving through a directory linked from elsewhere, though every source lies inside", async () => {
		const generated = await tempRoot();
		const t = await baseOver({
			"page.ts": 'import { v } from "./generated/chosen"; console.log(v);',
			"one.js": 'export const v = "alpha";',
			"two.js": 'export const v = "bravo";',
		});
		await symlink(generated, join(t.root, "generated"));
		await symlink(join(t.root, "one.js"), join(generated, "chosen.js"));
		const first = await t.base();
		await rm(join(generated, "chosen.js"));
		await symlink(join(t.root, "two.js"), join(generated, "chosen.js"));
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(first.hash);
		expect((await t.base()).hash).toBe(want);
		expect(t.builds()).toBe(2);
	});

	it("keeps a base whose links all stay inside them", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "./links/shared"; console.log(v);',
			"one.ts": 'export const v = "one";',
		});
		await mkdir(join(t.root, "links"));
		await symlink("../one.ts", join(t.root, "links", "shared.ts"));
		await t.base();
		await t.base();
		expect(t.builds()).toBe(1);
	});

	it("keeps no base whose import could not be read (the build fails) and keeps the next one", async () => {
		const t = await baseOver({
			"page.ts": 'try { console.log(require("./generated/value").v); } catch { console.log("none"); }',
			"generated/value.js": 'export const v = "bravo";',
		});
		const dir = join(t.root, "generated");
		try {
			await chmod(dir, 0);
			await expect(t.base()).rejects.toThrow("permission denied");
			await chmod(dir, 0o700);
			expect((await t.base()).hash).toBe((await t.fresh()).hash);
			await t.base();
			expect(t.builds()).toBe(2);
		} finally {
			await chmod(dir, 0o700);
		}
	});
});

describe("the walk's cost", () => {
	it("probes the resolution names above the memo's directories without listing those directories' other entries", async () => {
		const t = await baseOver({ "repo/page.ts": "console.log(1);" }, { under: "repo", entry: "repo/page.ts" });
		for (let n = 0; n < 64; n++) await writeFile(join(t.root, `unrelated-${n}`), "");
		const list = ContentReads.prototype.list;
		let listed = 0;
		try {
			ContentReads.prototype.list = async function (path, listContext) {
				if (path === t.root) listed++;
				return list.call(this, path, listContext);
			};
			const first = await t.base();
			expect(await t.base()).toBe(first);
		} finally {
			ContentReads.prototype.list = list;
		}
		expect(listed).toBe(0);
	});

	it("walks overlapping directories once: one inside another is listed once and kept", async () => {
		const root = await tempRoot();
		await writeFiles(root, { "page.ts": "console.log(1);", "one/two/file.ts": "// x" });
		const memo = new BuildMemo({ under: [root, join(root, "one", "two")] });
		let builds = 0;
		const build = () => {
			builds++;
			return buildBase(join(root, "page.ts"), "browser", WEB_PREFIX, { conditions: [] }, context);
		};
		const list = ContentReads.prototype.list;
		let inner = 0;
		try {
			ContentReads.prototype.list = async function (path, listContext) {
				if (path === join(root, "one", "two")) inner++;
				return list.call(this, path, listContext);
			};
			await memo.base(requestOf(join(root, "page.ts")), build, context);
		} finally {
			ContentReads.prototype.list = list;
		}
		expect(inner).toBe(1);
		await memo.base(requestOf(join(root, "page.ts")), build, context);
		expect(builds).toBe(1);
	});
});

describe("the request", () => {
	it("keeps each prefix and platform apart", async () => {
		const t = await baseOver({ "page.ts": "console.log(1);" });
		const requests: BundleRequest[] = [
			t.request,
			{ ...t.request, prefix: "/elsewhere/" },
			{ ...t.request, platform: "sandbox" },
		];
		for (const request of requests) await t.base(request);
		for (const request of requests) await t.base(request);
		expect(t.builds()).toBe(requests.length);
	});

	it("builds again for other conditions: the package export they pick", async () => {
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

	it("never keeps a base built through a tsconfig (its paths and extends are nothing it compares)", async () => {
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
});

describe("builds under way", () => {
	it("runs one replacement for three lookups after an edit", async () => {
		const t = await baseOver({ "page.ts": "console.log(1);" });
		await t.base();
		await writeFile(join(t.root, "page.ts"), "console.log(2);");
		const results = await Promise.all([t.base(), t.base(), t.base()]);
		expect(t.builds()).toBe(2);
		for (const result of results) expect(result).toBe(results[0]);
	});

	it("runs one build for the joiners of a build that rejected (its owner's context ended)", async () => {
		const t = await baseOver({ "page.ts": "console.log(1);" });
		const owner = t.memo.base(
			t.request,
			async () => {
				throw new Error("the owner's context ended");
			},
			context,
		);
		const joiners = [t.base(), t.base(), t.base()];
		await expect(owner).rejects.toThrow("the owner's context ended");
		await Promise.all(joiners);
		expect(t.builds()).toBe(1);
	});

	for (const where of ["outside the memo's directories (never kept)", "inside them (kept, then checked)"]) {
		it(`gives a joiner that asked after a save its own base: an input ${where}`, async () => {
			const root = await tempRoot();
			const elsewhere = where.startsWith("outside") ? await tempRoot() : root;
			await writeFile(join(root, "page.ts"), "");
			const file = join(elsewhere, "input.ts");
			await writeFile(file, "first");
			const memo = new BuildMemo({ under: [root] });
			const request = requestOf(join(root, "page.ts"));
			const read = Promise.withResolvers<void>();
			const finish = Promise.withResolvers<void>();
			const owner = memo.base(
				request,
				async () => {
					const result = await readingBuild(file);
					read.resolve();
					await finish.promise;
					return result;
				},
				context,
			);
			await read.promise;
			await writeFile(file, "next");
			const joiner = memo.base(request, () => readingBuild(file), context);
			finish.resolve();
			expect((await owner).text).toBe("first");
			expect((await joiner).text).toBe("next");
		});
	}

	it("keeps no base whose build rejected", async () => {
		const t = await baseOver({ "page.ts": "console.log(" });
		await expect(t.base()).rejects.toThrow();
		await expect(t.base()).rejects.toThrow();
		expect(t.builds()).toBe(2);
	});

	it("builds again after a file was added beside an input during the build (compared with the walk before it)", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "./v"; console.log(v);',
			"v.js": 'export const v = "js";',
		});
		await t.memo.base(
			t.request,
			async () => {
				const built = await t.fresh();
				// Resolution is done; a file it would now take arrives before the build ends.
				await writeFile(join(t.root, "v.ts"), 'export const v = "ts";');
				return built;
			},
			context,
		);
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		expect(t.builds()).toBe(1);
	});
});

describe("what the memo serves", () => {
	it("builds an entry outside its directories every time", async () => {
		const [root, elsewhere] = [await tempRoot(), await tempRoot()];
		await writeFile(join(root, "page.ts"), "x");
		const memo = new BuildMemo({ under: [elsewhere] });
		let builds = 0;
		const build = () => {
			builds++;
			return readingBuild(join(root, "page.ts"));
		};
		await memo.base(requestOf(join(root, "page.ts")), build, context);
		await memo.base(requestOf(join(root, "page.ts")), build, context);
		expect(builds).toBe(2);
	});

	it("keeps no base that read a file outside its world", async () => {
		const [root, elsewhere] = [await tempRoot(), await tempRoot()];
		await writeFile(join(root, "page.ts"), "x");
		await writeFile(join(elsewhere, "input.ts"), "x");
		const memo = new BuildMemo({ under: [root] });
		let builds = 0;
		const build = () => {
			builds++;
			return readingBuild(join(elsewhere, "input.ts"));
		};
		await memo.base(requestOf(join(root, "page.ts")), build, context);
		await memo.base(requestOf(join(root, "page.ts")), build, context);
		expect(builds).toBe(2);
	});

	it("keeps no base that read a file in a directory above its directories (a new candidate there goes unseen)", async () => {
		const t = await baseOver(
			{ "sub/page.ts": 'import { v } from "../outside"; console.log(v);', "outside.js": 'export const v = "js";' },
			{ under: "sub", entry: "sub/page.ts" },
		);
		const first = await t.base();
		await writeFile(join(t.root, "outside.ts"), 'export const v = "ts";');
		const want = (await t.fresh()).hash;
		expect(want).not.toBe(first.hash);
		expect((await t.base()).hash).toBe(want);
		expect(t.builds()).toBe(2);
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

	it("keeps no base whose walk found no descriptor for a read: an unknown lockfile is no proven absence", async () => {
		const t = await baseOver({
			"page.ts": 'import { v } from "dep"; console.log(v);',
			"node_modules/.package-lock.json": "before",
			"node_modules/dep/package.json": '{"name":"dep","main":"index.js"}',
			"node_modules/dep/index.js": 'export const v = "old";',
		});
		const lockfile = join(t.root, "node_modules", ".package-lock.json");
		const read = ContentReads.prototype.read;
		try {
			ContentReads.prototype.read = function (path, readContext) {
				return path === lockfile
					? Promise.resolve({ kind: "unknown", error: new Error("EMFILE") })
					: read.call(this, path, readContext);
			};
			await t.base();
		} finally {
			ContentReads.prototype.read = read;
		}
		await writeFile(join(t.root, "node_modules", "dep", "index.js"), 'export const v = "new";');
		await rm(lockfile);
		expect((await t.base()).hash).toBe((await t.fresh()).hash);
		expect(t.builds()).toBe(2);
	});
});

describe("a caller's context", () => {
	it("ends a joiner's wait for another's build; the owner's build goes on and is kept", async () => {
		const t = await baseOver({ "page.ts": "console.log(1);" });
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const owner = t.memo.base(
			t.request,
			async () => {
				started.resolve();
				await finish.promise;
				return t.fresh();
			},
			context,
		);
		await started.promise;
		const ended = new AbortController();
		const joiner = t.memo.base(t.request, () => t.fresh(), withAbortSignal(ended.signal, context));
		ended.abort(new Error("the joiner closed"));
		await expect(joiner).rejects.toThrow();
		finish.resolve();
		expect(await t.base()).toBe(await owner);
		expect(t.builds()).toBe(0);
	});
});

describe("retention", () => {
	it("keeps one base per slot: the one other conditions replaced is collected", async () => {
		const t = await baseOver({ "page.ts": "console.log(1);" });
		/** Bases of one slot under five sets of conditions; weak references to the four replaced. */
		const replaced = async () => {
			const refs: WeakRef<object>[] = [];
			for (let set = 0; set < 5; set++) {
				const built = await t.base({ ...t.request, resolution: { conditions: [`c${set}`] } });
				if (set < 4) refs.push(new WeakRef(built));
			}
			return refs;
		};
		await expectCollected(...(await replaced()));
		expect(t.memo).toBeDefined();
	});

	it("collects a dropped memo with its kept bases", async () => {
		const root = await tempRoot();
		await writeFile(join(root, "page.ts"), "x");
		/** A memo holding one kept base, known only by weak references. */
		const kept = async () => {
			const memo = new BuildMemo({ under: [root] });
			const built = await memo.base(
				requestOf(join(root, "page.ts")),
				() => readingBuild(join(root, "page.ts")),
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
		await memo.base(requestOf(entry), () => readingBuild(entry), context);
		const list = ContentReads.prototype.list;
		let checked: WeakRef<object> | undefined;
		try {
			ContentReads.prototype.list = async function (path, listContext) {
				const listing = await list.call(this, path, listContext);
				if (path === root && listing !== undefined) checked = new WeakRef(listing);
				return listing;
			};
			await memo.base(requestOf(entry), () => readingBuild(entry), context);
		} finally {
			ContentReads.prototype.list = list;
		}
		await expectCollected(checked!);
		expect(memo).toBeDefined();
	});
});
