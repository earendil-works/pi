// Tests of building (slice 7c §2): every row of the import table, failures as results, source maps relative to the
// plugin and digests stable across two checkout paths, inputs hashed as esbuild read them; an import of a name a host
// package lacks failing the build (an ES module's names; CommonJS and an unreadable package unchecked).

import { createHash } from "node:crypto";
import { mkdir, readFile, realpath, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { runInThisContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import {
	type BuildOptions,
	type BuiltFacet,
	buildFacet,
	discoverPlugins,
	evaluateFacet,
	HostExports,
	type PackageManifest,
	type Plugin,
} from "../../../src/node/plugins/index.ts";
import { KINDS, tempRoot, writeFiles, writePackage, writePlugin } from "./support.ts";

const NODE: BuildOptions = { hostPackages: ["@earendil-works/chord"], platform: "node" };
const BROWSER: BuildOptions = {
	hostPackages: ["@earendil-works/chord", "react/jsx-runtime"],
	platform: "browser",
	publicPath: "/assets/",
};

/** The plugin named `name` under `root`. */
async function discovered(root: string, name: string): Promise<{ plugin: Plugin }> {
	const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
	return { plugin: plugins.find((each) => each.name === name)! };
}

/** `built`'s script, failing the test with its errors when it failed. */
function script(built: BuiltFacet): Extract<BuiltFacet, { kind: "script" }> {
	if (built.kind === "failed") throw new Error(`build failed: ${built.errors.join("\n")}`);
	return built;
}

/** The errors of a build that must fail. */
function errors(built: BuiltFacet): readonly string[] {
	if (built.kind !== "failed") throw new Error("the build succeeded");
	return built.errors;
}

/** The sources of `built`'s inline source map. */
function sourcesOf(built: Extract<BuiltFacet, { kind: "script" }>): string[] {
	const inline = /sourceMappingURL=data:application\/json;base64,(\S+)/.exec(built.source)![1]!;
	return JSON.parse(Buffer.from(inline, "base64").toString()).sources;
}

describe("building a facet: the import table", () => {
	it("inlines the plugin's own files and another plugin's file (copied); keeps host packages external", async () => {
		const root = await tempRoot(["contracts", "notes"]);
		const { plugin } = await discovered(root, "notes");
		const built = script(await buildFacet(plugin, "worker", NODE, context));
		const real = await realpath(root);
		expect(built).toMatchObject({ plugin: "notes", facet: "worker", assets: [] });
		expect(built.source.startsWith("(function (require, module, exports) {")).toBe(true);
		expect(built.source).toContain('require("@earendil-works/chord")');
		expect(built.copied).toEqual([join(real, "contracts", "contract.ts")]);
		expect(built.inputs.map(({ file }) => file)).toEqual([
			join(real, "contracts", "contract.ts"),
			join(real, "notes", "label.ts"),
			join(real, "notes", "worker.ts"),
		]);
		// Relative to the plugin (a file whose code minified away maps nothing and is left out).
		expect(sourcesOf(built)).toEqual(expect.arrayContaining(["worker.ts", "../contracts/contract.ts"]));
		for (const source of sourcesOf(built)) expect(source.startsWith("/")).toBe(false);
		// Positions only: no copy of the sources' text in the script (Opus N3).
		const inline = /sourceMappingURL=data:application\/json;base64,(\S+)/.exec(built.source)![1]!;
		expect(JSON.parse(Buffer.from(inline, "base64").toString())).not.toHaveProperty("sourcesContent");
	});

	it("hashes each input as esbuild read it; the digest is the source's hash", async () => {
		const root = await tempRoot(["contracts", "notes"]);
		const { plugin } = await discovered(root, "notes");
		const built = script(await buildFacet(plugin, "worker", NODE, context));
		for (const { file, hash } of built.inputs) {
			expect(hash).toBe(
				createHash("sha256")
					.update(await readFile(file))
					.digest("hex"),
			);
		}
		expect(built.digest).toBe(createHash("sha256").update(built.source).digest("hex"));
	});

	it("records a file of an extension it has no loader of its own for (.txt: esbuild's default) as an input", async () => {
		const root = await tempRoot();
		await writePlugin(root, "p", {
			"worker.ts": 'import message from "./message.txt";\nexport default () => message;',
			"message.txt": "first_message",
		});
		const { plugin } = await discovered(root, "p");
		const built = script(await buildFacet(plugin, "worker", NODE, context));
		expect(built.source).toContain("first_message");
		expect(built.inputs.map(({ file }) => file)).toContain(join(plugin.dir, "message.txt"));
	});

	it("gives the same script and digest from two checkout paths (relative source maps)", async () => {
		const first = await tempRoot(["contracts", "notes"]);
		const second = await tempRoot(["contracts", "notes"]);
		const builds = await Promise.all(
			[first, second].map(async (root) => {
				const { plugin } = await discovered(root, "notes");
				return script(await buildFacet(plugin, "worker", NODE, context));
			}),
		);
		expect(builds[0]!.digest).toBe(builds[1]!.digest);
		expect(builds[0]!.source).toBe(builds[1]!.source);
	});

	it("gives the same stylesheet, its name and its source map from two checkout paths: CSS modules named relative to the plugin", async () => {
		const files = {
			"web.ts":
				'import styles from "./notes.module.css";\nimport "./plain.css";\nexport default { setup: () => styles.card };',
			"notes.module.css": ".card { color: red; }",
			"plain.css": "body { margin: 0; }",
		};
		const builds = await Promise.all(
			[await tempRoot(), await tempRoot()].map(async (root) => {
				await writePlugin(root, "web", files);
				return script(await buildFacet((await discovered(root, "web")).plugin, "web", BROWSER, context));
			}),
		);
		expect(builds[0]!.css).toEqual(builds[1]!.css);
		expect(builds[0]!.source).toBe(builds[1]!.source);
		const map = /sourceMappingURL=data:application\/json;base64,(\S+)/.exec(builds[0]!.css!.text)![1]!;
		expect(JSON.parse(Buffer.from(map, "base64").toString()).sources).toEqual([
			"chord-css-module:notes.module.css",
			"plain.css",
		]);
	});

	it("inlines a package of its dependencies; keeps chord.external packages and Node builtins external on Node", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(
			root,
			"deps",
			{
				"worker.ts": [
					'import { pad } from "pad-dep";',
					'import native from "native-dep";',
					'import { join } from "node:path";',
					'import { readFileSync } from "fs";',
					'import { pluginFile } from "@earendil-works/chord/plugins";',
					"export default { setup: () => [pad, native, join, readFileSync, pluginFile] };",
				].join("\n"),
			},
			{ dependencies: { "pad-dep": "1.0.0" }, chord: { external: ["native-dep"] } },
		);
		await writePackage(dir, "pad-dep", { "index.js": 'exports.pad = (s) => "pad:" + s;' });
		await writePackage(dir, "native-dep", { "index.js": "module.exports = 1;" });
		const { plugin } = await discovered(root, "deps");
		const built = script(await buildFacet(plugin, "worker", NODE, context));
		expect(built.source).toContain('"pad:"');
		for (const external of ["native-dep", "node:path", "fs", "@earendil-works/chord/plugins"]) {
			expect(built.source).toContain(`require("${external}")`);
		}
		// Packages are no inputs: the watcher ignores node_modules.
		expect(built.inputs.map(({ file }) => file)).toEqual([join(await realpath(dir), "worker.ts")]);
	});

	it("refuses a chord.external package and a Node builtin in a browser build", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(
			root,
			"web",
			{
				"web.ts":
					'import native from "native-dep";\nimport { join } from "node:path";\nexport default { setup: () => [native, join] };',
			},
			{ chord: { external: ["native-dep"] } },
		);
		await writePackage(dir, "native-dep", { "index.js": "module.exports = 1;" });
		const { plugin } = await discovered(root, "web");
		expect(errors(await buildFacet(plugin, "web", BROWSER, context))).toEqual([
			'web.ts:1:20: "native-dep": chord.external packages are for Node builds',
			'web.ts:2:22: "node:path": a Node builtin in a browser build',
		]);
	});

	it("collects a browser build's CSS into one stylesheet and its assets into content-hashed files", async () => {
		const root = await tempRoot();
		await writePlugin(root, "web", {
			"web.tsx": [
				'import "./notes.css";',
				'import iconUrl from "./assets/icon.svg?url";',
				"const Icon = () => <img src={iconUrl} />;",
				"export default { setup: () => Icon };",
			].join("\n"),
			"notes.css": ".notes { color: red; }",
			"assets/icon.svg": "<svg></svg>",
		});
		const { plugin } = await discovered(root, "web");
		const built = script(await buildFacet(plugin, "web", BROWSER, context));
		expect(built.css?.name).toMatch(/^web-[A-Z0-9]+\.css$/);
		expect(built.css?.text).toContain(".notes{color:red}");
		expect(built.assets.map(({ name }) => name)).toEqual([expect.stringMatching(/^icon-[A-Z0-9]+\.svg$/)]);
		expect(new TextDecoder().decode(built.assets[0]!.bytes)).toBe("<svg></svg>");
		expect(built.source).toContain(`"/assets/${built.assets[0]!.name}"`);
		expect(built.source).toContain('require("react/jsx-runtime")');
	});

	it("scopes a CSS module's class names to its file, the import giving the mapping (slice 11 §4b)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "web", {
			"web.ts": 'import styles from "./notes.module.css";\nexport default { setup: () => styles.card };',
			"notes.module.css": ".card { color: var(--accent); }",
		});
		const { plugin } = await discovered(root, "web");
		const built = script(await buildFacet(plugin, "web", BROWSER, context));
		const scoped = /\.(chord_[0-9a-f]{8}_notes_card)\{color:var\(--accent\)\}/.exec(built.css?.text ?? "");
		expect(scoped).not.toBeNull();
		expect(built.source).toContain(`card:"${scoped![1]}"`);
		// Another plugin's `notes.module.css` gets other names.
		await writePlugin(root, "other", {
			"web.ts": 'import styles from "./notes.module.css";\nexport default { setup: () => styles.card };',
			"notes.module.css": ".card { color: red; }",
		});
		const other = script(await buildFacet((await discovered(root, "other")).plugin, "web", BROWSER, context));
		expect(other.css?.text).toMatch(/\.chord_[0-9a-f]{8}_notes_card\{/);
		expect(other.css?.text).not.toContain(scoped![1]);
	});

	it("gives a CSS module's url() assets, its @import, composes and escaped class names (Opus L1)", async () => {
		const root = await tempRoot();
		await writePlugin(root, "web", {
			"web.ts": 'import styles from "./notes.module.css";\nexport default { setup: () => styles };',
			"notes.module.css": [
				'@import "./plain.css";',
				".base { color: red; }",
				".card { composes: base; background: url(./bg.png); }",
				".café { color: blue; }",
			].join("\n"),
			"plain.css": ".plain { color: green; }",
			"bg.png": "PNG",
		});
		const { plugin } = await discovered(root, "web");
		const built = script(await buildFacet(plugin, "web", BROWSER, context));
		const css = built.css?.text ?? "";
		const card = /\.(chord_[0-9a-f]{8}_notes_card)\{/.exec(css)![1]!;
		const base = /\.(chord_[0-9a-f]{8}_notes_base)\{/.exec(css)![1]!;
		// composes: the class names both; the escaped name maps from the real one.
		expect(built.source).toContain(`card:"${base} ${card}"`);
		expect(built.source).toMatch(/caf\\u00E9:"chord_[0-9a-f]{8}_notes_caf\\xE9"/);
		expect(css).toContain(".plain{color:green}");
		expect(built.assets.map(({ name }) => name)).toEqual([expect.stringMatching(/^bg-[A-Z0-9]+\.png$/)]);
		expect(css).toContain(`url("/assets/${built.assets[0]!.name}")`);
	});

	it("resolves a CSS module's @import of a declared dependency from the module's own file", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(
			root,
			"web",
			{
				"web.ts": 'import styles from "./sub/x.module.css";\nexport default { setup: () => styles };',
				"sub/x.module.css": '@import "theme/reset.css";\n.a { color: red; }',
			},
			{ dependencies: { theme: "1.0.0" } },
		);
		await writePackage(dir, "theme", { "reset.css": "body { color: pink; }" });
		const { plugin } = await discovered(root, "web");
		expect(script(await buildFacet(plugin, "web", BROWSER, context)).css?.text).toContain("pink");
	});

	it("gives a plain stylesheet's url() an asset", async () => {
		const root = await tempRoot();
		await writePlugin(root, "web", {
			"web.ts": 'import "./a.css";\nexport default { setup: () => {} };',
			"a.css": ".x { background: url(./bg.png); }",
			"bg.png": "PNG",
		});
		const { plugin } = await discovered(root, "web");
		const built = script(await buildFacet(plugin, "web", BROWSER, context));
		expect(built.css?.text).toContain(`url("/assets/${built.assets[0]!.name}")`);
	});

	it("refuses CSS and assets in a Node build", async () => {
		const root = await tempRoot();
		await writePlugin(root, "n", {
			"worker.ts": 'import "./a.css";\nimport url from "./icon.svg?url";\nexport default { setup: () => url };',
			"a.css": "a{}",
			"icon.svg": "<svg/>",
		});
		const { plugin } = await discovered(root, "n");
		const found = errors(await buildFacet(plugin, "worker", NODE, context));
		expect(found).toEqual([
			'worker.ts:1:8: "./a.css": stylesheets and assets are for browser builds',
			expect.stringMatching(/^worker\.ts:2:17: "\.\/icon\.svg\?url": assets by URL are for browser builds/),
		]);
	});

	it("refuses import.meta.url, __dirname, __filename, a dynamic import() and top-level await, pointing to pluginFile", async () => {
		const root = await tempRoot();
		await writePlugin(root, "bad", {
			"worker.ts": "export const a = import.meta.url;\nexport default { setup: () => [__dirname, __filename] };",
			"server.ts": 'export default { setup: () => import("./other.ts") };',
			"web.ts": "await Promise.resolve();\nexport default { setup: () => {} };",
			"other.ts": "export const x = 1;",
		});
		const { plugin } = await discovered(root, "bad");
		const meta = errors(await buildFacet(plugin, "worker", NODE, context));
		expect(meta.length).toBeGreaterThan(0);
		for (const error of meta)
			expect(error).toMatch(/^worker\.ts:\d+:\d+: import\.meta\.url, __dirname and __filename .*pluginFile/);
		// Without `import.meta` in the file: each free `__dirname` and `__filename` at its own line (example 37).
		await writeFiles(join(root, "bad"), {
			"worker.ts": "// The globals.\nconsole.log(__dirname);\nexport default { setup: () => __filename };",
		});
		expect(errors(await buildFacet(plugin, "worker", NODE, context))).toEqual([
			expect.stringMatching(/^worker\.ts:2:13: import\.meta\.url, __dirname and __filename .*pluginFile/),
			expect.stringMatching(/^worker\.ts:3:\d+: import\.meta\.url, __dirname and __filename .*pluginFile/),
		]);
		expect(errors(await buildFacet(plugin, "server", NODE, context))).toEqual([
			expect.stringMatching(
				/^server\.ts:1:\d+: import\("\.\/other\.ts"\): a plugin script has no dynamic import .*pluginFile/,
			),
		]);
		expect(errors(await buildFacet(plugin, "web", NODE, context))).toEqual([
			"web.ts:1:1: a plugin script has no top-level await (a facet declares synchronously)",
		]);
	});

	it("inlines a file of the root outside any plugin; refuses a path leaving the root and a package not in the importing file's package.json", async () => {
		const root = await tempRoot();
		const away = await tempRoot();
		await writeFiles(away, { "far.ts": "export const far = 1;" });
		await writePlugin(root, "out", {
			"worker.ts": [
				'import { base } from "../base.ts";',
				`import { far } from ${JSON.stringify(join(away, "far.ts"))};`,
				'import x from "left-out";',
				"export default { setup: () => [base, far, x] };",
			].join("\n"),
		});
		await writeFiles(root, { "base.ts": "export const base = 1;" });
		await writePlugin(root, "copier", {
			"worker.ts": 'import { y } from "../shared/shared.ts";\nexport default { setup: () => y };',
		});
		await writeFiles(join(root, "shared"), { "shared.ts": 'import y from "some-package";\nexport { y };' });
		await writeFiles(join(root, "bare"), {
			"worker.ts": 'import z from "no-manifest";\nexport default { setup: () => z };',
		});
		const build = async (name: string) => buildFacet((await discovered(root, name)).plugin, "worker", NODE, context);
		expect(errors(await build("out"))).toEqual([
			expect.stringMatching(
				/^worker\.ts:2:21: ".*far\.ts": outside the plugin's root \(base code is reached through a host package, other repositories' plugins through dependencies\)$/,
			),
			'worker.ts:3:15: "left-out": neither a host package nor in the dependencies of package.json',
		]);
		expect(errors(await build("copier"))).toEqual([
			'../shared/shared.ts:1:15: "some-package": neither a host package nor in the dependencies of no package.json above ../shared/shared.ts',
		]);
		expect(errors(await build("bare"))).toEqual([
			'worker.ts:1:15: "no-manifest": neither a host package nor in the dependencies of no package.json above worker.ts',
		]);
	});

	it("checks a copied file's bare imports against its own repository's package.json, resolved in its node_modules", async () => {
		const root = await tempRoot();
		const suite = join(root, "suite");
		await writeFiles(suite, {
			"package.json": JSON.stringify({
				dependencies: { "pad-dep": "1.0.0" },
				chord: { plugins: ["polls", "stats"] },
			}),
			"shared/vote.ts": 'import { pad } from "pad-dep";\nexport const vote = pad("vote");',
			"polls/server.ts": 'import { vote } from "../shared/vote.ts";\nexport default { setup: () => vote };',
			"stats/server.ts": [
				'import { vote } from "../shared/vote.ts";',
				'import { other } from "../../other/contract.ts";',
				"export default { setup: () => [vote, other] };",
			].join("\n"),
		});
		await writePackage(suite, "pad-dep", { "index.js": 'exports.pad = (s) => "pad:" + s;' });
		const other = await writePlugin(
			root,
			"other",
			{ "server.ts": "", "contract.ts": 'import { pad } from "pad-dep";\nexport const other = pad("other");' },
			{ dependencies: { "pad-dep": "1.0.0" } },
		);
		await writePackage(other, "pad-dep", { "index.js": 'exports.pad = (s) => "other-pad:" + s;' });
		const real = await realpath(root);
		const polls = script(await buildFacet((await discovered(root, "suite/polls")).plugin, "server", NODE, context));
		expect(polls.source).toContain('"pad:"');
		expect(polls.copied).toEqual([join(real, "suite", "shared", "vote.ts")]);
		const stats = script(await buildFacet((await discovered(root, "suite/stats")).plugin, "server", NODE, context));
		expect(stats.source).toContain('"other-pad:"');
		expect(stats.copied).toEqual([join(real, "other", "contract.ts"), join(real, "suite", "shared", "vote.ts")]);
	});

	it("copies a file of a repository linked into the root as the root's own, given the discovered plugins", async () => {
		const elsewhere = await realpath(await tempRoot());
		await writePlugin(elsewhere, "things", { "server.ts": "", "contract.ts": 'export const things = "things";' });
		await writePlugin(elsewhere, "user", {
			"server.ts": 'import { things } from "../things/contract.ts";\nexport default { setup: () => things };',
		});
		const root = await tempRoot();
		for (const name of ["things", "user"]) await symlink(join(elsewhere, name), join(root, name), "dir");
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const user = plugins.find(({ name }) => name === "user")!;
		const built = script(await buildFacet(user, "server", { ...NODE, plugins }, context));
		expect(built.copied).toEqual([join(elsewhere, "things", "contract.ts")]);
		// Without them, the linked repository's files lie outside the root.
		expect(errors(await buildFacet(user, "server", NODE, context))).toEqual([
			expect.stringMatching(/^server\.ts:1:24: "\.\.\/things\/contract\.ts": outside the plugin's root/),
		]);
	});

	it("resolves a workspace member's packages up to its install top, never above it", async () => {
		const root = await tempRoot();
		const suite = join(root, "suite");
		await writeFiles(suite, {
			"package.json": JSON.stringify({ workspaces: ["packages/*"], chord: { plugins: ["packages/*"] } }),
			"packages/polls/package.json": JSON.stringify({ dependencies: { "pad-dep": "1.0.0" } }),
			"packages/polls/server.ts": 'import { pad } from "pad-dep";\nexport default { setup: () => pad };',
		});
		// Hoisted to the workspace top, as npm installs it.
		await writePackage(suite, "pad-dep", { "index.js": 'exports.pad = (s) => "hoisted:" + s;' });
		const { plugin } = await discovered(root, "suite/packages/polls");
		expect(script(await buildFacet(plugin, "server", NODE, context)).source).toContain('"hoisted:"');
		// A stray copy above the repository is no install of it.
		const single = await writePlugin(
			join(root, "nested-root"),
			"p",
			{ "server.ts": 'import { pad } from "pad-dep";\nexport default { setup: () => pad };' },
			{ dependencies: { "pad-dep": "1.0.0" } },
		);
		await writePackage(join(root, "nested-root"), "pad-dep", { "index.js": "exports.pad = 1;" });
		const stray = (await discoverPlugins([join(root, "nested-root")], { kinds: KINDS }, context)).plugins[0]!;
		expect(stray.dir).toBe(await realpath(single));
		expect(errors(await buildFacet(stray, "server", NODE, context))).toEqual([
			expect.stringMatching(/"pad-dep": resolves outside the node_modules its package.json installs to/),
		]);
	});

	it("inlines another repository's files of the same root by relative path; refuses one of another root and names by plugin name", async () => {
		const first = await tempRoot();
		const second = await tempRoot();
		await writePlugin(first, "contracts", {
			"contract.ts": 'export const name = "contract";',
			"other.ts": 'import { name } from "./contract.ts";\nexport const other = name;',
		});
		await writePlugin(second, "elsewhere", { "contract.ts": 'export const name = "far";' });
		await writePlugin(first, "user", {
			"worker.ts": [
				'import { name } from "../contracts/contract.ts";',
				'import { other } from "../contracts/other.ts";',
				"export default { setup: () => [name, other] };",
			].join("\n"),
		});
		await writePlugin(first, "far", {
			"worker.ts": `import { name } from ${JSON.stringify(join(second, "elsewhere", "contract.ts"))};\nexport default { setup: () => name };`,
		});
		await writePlugin(first, "named", {
			"worker.ts": [
				'import { name } from "@test/contracts/contract";',
				// A loaded plugin of another root is no package either: a bare import needs it in `dependencies`.
				'import { far } from "@test/elsewhere/contract";',
				"export default { setup: () => [name, far] };",
			].join("\n"),
		});
		const { plugins } = await discoverPlugins([first, second], { kinds: KINDS }, context);
		const build = (name: string) => buildFacet(plugins.find((each) => each.name === name)!, "worker", NODE, context);
		const real = await realpath(first);
		expect(script(await build("user")).copied).toEqual([
			join(real, "contracts", "contract.ts"),
			join(real, "contracts", "other.ts"),
		]);
		expect(errors(await build("far"))).toEqual([
			expect.stringMatching(
				/^worker\.ts:1:22: ".*": outside the plugin's root \(base code is reached through a host package/,
			),
		]);
		expect(errors(await build("named"))).toEqual([
			'worker.ts:1:22: "@test/contracts/contract": neither a host package nor in the dependencies of package.json',
			'worker.ts:2:21: "@test/elsewhere/contract": neither a host package nor in the dependencies of package.json',
		]);
	});

	it("returns a syntax error and a missing facet as failed results, never a throw", async () => {
		const root = await tempRoot();
		await writePlugin(root, "syntax", { "worker.ts": "export default {" });
		const { plugin } = await discovered(root, "syntax");
		expect(errors(await buildFacet(plugin, "worker", NODE, context))).toEqual([
			expect.stringMatching(/^worker\.ts:1:\d+: Expected /),
		]);
		expect(await buildFacet(plugin, "server", NODE, context)).toEqual({
			kind: "failed",
			plugin: "syntax",
			facet: "server",
			errors: ['plugin "syntax" has no server facet'],
		});
	});

	it("returns a facet file gone since its discovery as a failed result, never a throw (D207: a root's kept listing)", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(root, "gone", { "worker.ts": "export default {};" });
		const { plugin } = await discovered(root, "gone");
		await rm(dir, { recursive: true });
		expect(errors(await buildFacet(plugin, "worker", NODE, context))).toEqual([
			`${plugin.facets.worker}: the facet file is gone`,
		]);
	});
});

/** The app's API of slice 12's tests: two versions, a shared module and per-kind modules. */
const API = { name: "@acme/app", versions: ["v3", "v2"] } as const;

/** Each kind's host packages with the API: v3's shared and kind modules, and v2. */
function apiKind(kind: string): BuildOptions {
	return {
		hostPackages: ["@acme/app/v3", `@acme/app/v3/${kind}`, "@acme/app/v2"],
		platform: kind === "web" ? "browser" : "node",
		api: API,
	};
}

describe("building a facet: the app's API (slice 12 §1)", () => {
	it("keeps a listed version and the kind's module external, and the plugins component's pluginFile", async () => {
		const root = await tempRoot();
		await writePlugin(root, "good", {
			"worker.ts": [
				'import { defineFacet } from "@acme/app/v3";',
				'import { Tools } from "@acme/app/v3/worker";',
				'import { pluginFile } from "@earendil-works/chord/plugins";',
				"export default defineFacet(() => [Tools, pluginFile]);",
			].join("\n"),
		});
		const { plugin } = await discovered(root, "good");
		const built = script(await buildFacet(plugin, "worker", apiKind("worker"), context));
		expect(built.source).toContain('require("@acme/app/v3/worker")');
	});

	it("refuses an unlisted version, no version, another kind's module and Chord itself", async () => {
		const root = await tempRoot();
		await writePlugin(root, "bad", {
			"worker.ts": [
				'import { a } from "@acme/app/v1";',
				'import { b } from "@acme/app";',
				'import { c } from "@acme/app/v3/web";',
				'import { d } from "@earendil-works/chord";',
				"export default { setup: () => [a, b, c, d] };",
			].join("\n"),
		});
		const { plugin } = await discovered(root, "bad");
		// Chord is refused even when the app lists it as a host package.
		const options = {
			...apiKind("worker"),
			hostPackages: [...apiKind("worker").hostPackages, "@earendil-works/chord"],
		};
		expect(errors(await buildFacet(plugin, "worker", options, context))).toEqual([
			'worker.ts:1:19: "@acme/app/v1": @acme/app/v1 is not available: this app provides v3, v2',
			'worker.ts:2:19: "@acme/app": import a version of the app\'s API (this app provides v3, v2)',
			'worker.ts:3:19: "@acme/app/v3/web": not available to worker facets',
			'worker.ts:4:19: "@earendil-works/chord": plugins import Chord through the app\'s API ("@acme/app/v3"), never directly',
		]);
	});

	it("refuses two versions in one facet, naming both with their importers", async () => {
		const root = await tempRoot();
		await writePlugin(root, "mixed", {
			"worker.ts":
				'import { a } from "@acme/app/v3";\nimport { b } from "./old.ts";\nexport default { setup: () => [a, b] };',
			"old.ts": 'export { b } from "@acme/app/v2";',
		});
		const { plugin } = await discovered(root, "mixed");
		expect(errors(await buildFacet(plugin, "worker", apiKind("worker"), context))).toEqual([
			"one facet imports one version of @acme/app: this one imports @acme/app/v2 (old.ts) and @acme/app/v3 (worker.ts)",
		]);
	});

	it("names the app's API in the refusal of a path leaving the root", async () => {
		const root = await tempRoot();
		const away = await tempRoot();
		await writeFiles(away, { "base.ts": "export const base = 1;" });
		await writePlugin(root, "out", {
			"worker.ts": `import { base } from ${JSON.stringify(join(away, "base.ts"))};\nexport default { setup: () => base };`,
		});
		const { plugin } = await discovered(root, "out");
		expect(errors(await buildFacet(plugin, "worker", apiKind("worker"), context))).toEqual([
			expect.stringMatching(/base code is reached through the app's API \("@acme\/app\/v3"\)/),
		]);
	});
});

describe("building a facet: paths of host packages (ERNDL-1704)", () => {
	it("refuses a path of a host package's package the kind doesn't share, from the plugin and from its packages", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(
			root,
			"second",
			{
				"web.tsx": [
					'import { createPortal } from "react-dom";',
					'import { createRoot } from "react-dom/client";',
					'import { menu } from "lib";',
					"export default { setup: () => [createPortal, createRoot, menu] };",
				].join("\n"),
			},
			{ dependencies: { "react-dom": "1.0.0", lib: "1.0.0" } },
		);
		await writePackage(dir, "react-dom", {
			"index.js": "exports.createPortal = 1;",
			"client.js": "exports.createRoot = 1;",
		});
		await writePackage(dir, "lib", { "index.js": 'exports.menu = require("react-dom/client");' });
		const { plugin } = await discovered(root, "second");
		const options: BuildOptions = { hostPackages: ["react-dom", "react/jsx-runtime"], platform: "browser" };
		expect(errors(await buildFacet(plugin, "web", options, context))).toEqual([
			'node_modules/lib/index.js:1:24: "react-dom/client": not a host package; the app shares react-dom (another path can be shared on request)',
			'web.tsx:2:28: "react-dom/client": not a host package; the app shares react-dom (another path can be shared on request)',
		]);
	});
});

describe("building a facet: files the app's API publishes (ERNDL-1704)", () => {
	/**
	 * An API package `@acme/app` in a directory of its own: its modules (`v3`, `v3/worker`, `v3/web`) and, through two
	 * `exports` patterns, its plugins' contracts as files (`v3/<plugin>`, `v3/web/<plugin>`), sources under `source`.
	 */
	async function apiPackage(): Promise<string> {
		const dir = await realpath(await tempRoot());
		const target = (path: string) => ({ source: `./plugins/${path}.ts`, default: `./dist/plugins/${path}.js` });
		await writeFiles(dir, {
			"package.json": JSON.stringify({
				name: "@acme/app",
				type: "module",
				exports: {
					"./v3": "./api/index.js",
					"./v3/worker": "./api/worker.js",
					"./v3/web": "./api/web.js",
					"./v3/*": target("*/contract"),
					"./v3/web/*": target("*/contract.web"),
				},
			}),
			"plugins/notes/contract.ts":
				'import { local } from "@acme/app/v3";\nimport { NOTES } from "./names.ts";\nexport const Notes = local(NOTES);',
			"plugins/notes/names.ts": 'export const NOTES = "acme.notes.notes";',
			"plugins/notes/contract.web.ts": 'export * from "./contract.ts";\nexport const NotesChip = "chip";',
			"plugins/pkgs/contract.ts": 'export { chunk } from "lodash";',
		});
		return dir;
	}

	/** The kind's options with the API publishing `dir`'s files. */
	function publishing(kind: string, dir: string): BuildOptions {
		const options = apiKind(kind);
		return { ...options, api: { ...API, files: { dir, modules: ["worker", "web"], conditions: ["source"] } } };
	}

	it("inlines a published contract and its relative imports as copies, for a plugin of any root", async () => {
		const dir = await apiPackage();
		const root = await tempRoot();
		await writePlugin(root, "mine", {
			"worker.ts": 'import { Notes } from "@acme/app/v3/notes";\nexport default { setup: () => Notes };',
			"web.tsx":
				'import { NotesChip, Notes } from "@acme/app/v3/web/notes";\nexport default { setup: () => [NotesChip, Notes] };',
		});
		const { plugin } = await discovered(root, "mine");
		const worker = script(await buildFacet(plugin, "worker", publishing("worker", dir), context));
		const contract = join(dir, "plugins/notes/contract.ts");
		const names = join(dir, "plugins/notes/names.ts");
		expect(worker.copied).toEqual([contract, names]);
		expect(worker.inputs.map(({ file }) => file)).toEqual(expect.arrayContaining([contract, names]));
		expect(worker.source).toContain("acme.notes.notes");
		// The copy's own API import stays external; the published subpath is never required at run time.
		expect(worker.source).toContain('require("@acme/app/v3")');
		expect(worker.source).not.toContain('"@acme/app/v3/notes"');
		expect(worker.api).toEqual({ name: "@acme/app", version: "v3" });
		const web = script(await buildFacet(plugin, "web", publishing("web", dir), context));
		expect(web.copied).toEqual([contract, join(dir, "plugins/notes/contract.web.ts"), names]);
	});

	it("inlines a published contract's relative imports for a single-file plugin too: they are the API's", async () => {
		const dir = await apiPackage();
		const root = await tempRoot();
		await writeFiles(root, {
			"solo.worker.ts": 'import { Notes } from "@acme/app/v3/notes";\nexport default { setup: () => Notes };',
		});
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const solo = plugins.find((each) => each.name === "solo")!;
		const worker = script(await buildFacet(solo, "worker", publishing("worker", dir), context));
		expect(worker.copied).toEqual([join(dir, "plugins/notes/contract.ts"), join(dir, "plugins/notes/names.ts")]);
	});

	it("a published file's conditions don't change an ordinary dependency's exports", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(
			root,
			"reader",
			{ "web.tsx": 'import { label } from "labels";\nexport default { setup: () => label };' },
			{ dependencies: { labels: "1.0.0" } },
		);
		await writePackage(
			dir,
			"labels",
			{ "public.js": 'export const label = "published-label";' },
			{ exports: { source: "./src/label.ts", default: "./public.js" } },
		);
		const { plugin } = await discovered(root, "reader");
		const plain = script(await buildFacet(plugin, "web", apiKind("web"), context));
		expect(plain.source).toContain("published-label");
		const published = script(await buildFacet(plugin, "web", publishing("web", await tempRoot()), context));
		expect(published.source).toContain("published-label");
	});

	it("never copies the API's own modules, refuses a published file's packages, and counts its version", async () => {
		const dir = await apiPackage();
		const root = await tempRoot();
		await writePlugin(root, "bad", {
			"worker.ts": [
				'import { a } from "@acme/app/v3/web";',
				'import { b } from "@acme/app/v3/missing";',
				'import { c } from "@acme/app/v3/pkgs";',
				"export default { setup: () => [a, b, c] };",
			].join("\n"),
		});
		const { plugin } = await discovered(root, "bad");
		const failed = errors(await buildFacet(plugin, "worker", publishing("worker", dir), context));
		// esbuild reports in the order its resolutions finish: the set is what counts.
		expect(failed).toHaveLength(3);
		expect(failed).toEqual(
			expect.arrayContaining([
				'worker.ts:1:19: "@acme/app/v3/web": not available to worker facets',
				'worker.ts:2:19: Could not resolve "@acme/app/v3/missing"',
				// A published file imports host packages and the API only: it lies in no repository of the plugin's root.
				expect.stringMatching(
					/plugins\/pkgs\/contract\.ts:1:23: "lodash": neither a host package nor in the dependencies/,
				),
			]),
		);
		await writePlugin(root, "mixed", {
			"worker.ts":
				'import { a } from "@acme/app/v2";\nimport { Notes } from "@acme/app/v3/notes";\nexport default { setup: () => [a, Notes] };',
		});
		const mixed = await discovered(root, "mixed");
		expect(errors(await buildFacet(mixed.plugin, "worker", publishing("worker", dir), context))).toEqual([
			"one facet imports one version of @acme/app: this one imports @acme/app/v2 (worker.ts) and @acme/app/v3 (worker.ts)",
		]);
	});

	it("refuses a published subpath without the API's files, as before", async () => {
		const root = await tempRoot();
		await writePlugin(root, "plain", {
			"worker.ts": 'import { Notes } from "@acme/app/v3/notes";\nexport default { setup: () => Notes };',
		});
		const { plugin } = await discovered(root, "plain");
		expect(errors(await buildFacet(plugin, "worker", apiKind("worker"), context))).toEqual([
			'worker.ts:1:23: "@acme/app/v3/notes": not available to worker facets',
		]);
	});
});

describe("building a facet: roots under node_modules and plugin packages (slice 12 fix round 2: Opus N1, N2)", () => {
	it("builds a plugin of a root that lies under a node_modules (an app installed from npm with its plugins)", async () => {
		const app = await tempRoot();
		const root = join(app, "node_modules", "@acme", "app", "plugins");
		await writePlugin(root, "notes", {
			"worker.ts":
				'import { x } from "./helper.ts";\nimport { c } from "../contracts/contract.ts";\nexport default { setup: () => [x, c] };',
			"helper.ts": "export const x = 1;",
		});
		await writePlugin(root, "contracts", { "contract.ts": "export const c = 1;" });
		const { plugin } = await discovered(root, "notes");
		expect(script(await buildFacet(plugin, "worker", NODE, context)).copied).toEqual([
			join(await realpath(root), "contracts", "contract.ts"),
		]);
	});
});

describe("building a facet: what lies outside the plugin (slice 12 fix round 1: Opus M1, Sol)", () => {
	it("builds a file in a folder whose name starts with `..` as the plugin's own, not copied (ERNDL-1588)", async () => {
		const root = await tempRoot(["contracts"]);
		await writePlugin(root, "p", {
			"worker.ts": 'import { v } from "./..generated/value.ts";\nexport default { setup: () => v };',
			"..generated/value.ts": 'export const v = "dots";',
		});
		const { plugin } = await discovered(root, "p");
		const built = script(await buildFacet(plugin, "worker", NODE, context));
		expect(built.source).toContain("dots");
		expect(built.copied).toEqual([]);
		expect(built.inputs.map(({ file }) => file)).toContain(join(plugin.dir, "..generated", "value.ts"));
	});

	it("refuses a package file whose real path is outside the node_modules its package.json installs to", async () => {
		const app = await tempRoot();
		await writeFiles(app, {
			"src/core.ts": "export const SECRET = 'base code';",
			"src/package.json": '{ "name": "base", "main": "core.ts" }',
		});
		const root = join(app, "plugins");
		const a = await writePlugin(
			root,
			"a",
			{ "worker.ts": 'import { SECRET } from "base";\nexport default { setup: () => SECRET };' },
			{ dependencies: { base: "file:../../src" } },
		);
		await mkdir(join(a, "node_modules"), { recursive: true });
		// npm's `file:` dependency: a link out of node_modules.
		await symlink(join(app, "src"), join(a, "node_modules", "base"), "dir");
		const b = await writePlugin(
			root,
			"b",
			{ "worker.ts": 'import { S } from "dep";\nexport default { setup: () => S };' },
			{ dependencies: { dep: "1.0.0" } },
		);
		await writePackage(b, "dep", { "index.js": 'export { SECRET as S } from "../../../../src/core.ts";' });
		const c = await writePlugin(
			root,
			"c",
			{ "worker.ts": 'import { S } from "dep";\nexport default { setup: () => S };' },
			{ dependencies: { dep: "1.0.0" } },
		);
		await writePackage(c, "dep", { "package.json": '{ "name": "dep", "main": "index.js" }' });
		// A link inside the package pointing out of it.
		await symlink(join(app, "src", "core.ts"), join(c, "node_modules", "dep", "index.js"));
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const build = (name: string) => buildFacet(plugins.find((each) => each.name === name)!, "worker", NODE, context);
		const outside = /: resolves outside the node_modules its package.json installs to \(.*src\/core\.ts\)$/;
		expect(errors(await build("a"))).toEqual([expect.stringMatching(outside)]);
		expect(errors(await build("b"))).toEqual([expect.stringMatching(outside)]);
		expect(errors(await build("c"))).toEqual([expect.stringMatching(outside)]);
	});

	it("refuses a facet file linked out of its plugin; one linked to a file of another kind's name builds (Sol)", async () => {
		const root = await tempRoot();
		const away = await tempRoot();
		await writeFiles(away, { "facet.ts": "export default { setup: () => {} };" });
		const out = await writePlugin(root, "out", {});
		await symlink(join(away, "facet.ts"), join(out, "worker.ts"));
		const kind = await writePlugin(root, "kind", { "web.tsx": "export default { setup: () => {} };" });
		await symlink(join(kind, "web.tsx"), join(kind, "worker.ts"));
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const build = (name: string) => buildFacet(plugins.find((each) => each.name === name)!, "worker", NODE, context);
		expect(errors(await build("out"))).toEqual([
			expect.stringMatching(/^worker\.ts: the facet file links out of its plugin/),
		]);
		script(await build("kind"));
	});

	it("keeps a Node builtin in a copied file external, as in the plugin's own files", async () => {
		const root = await tempRoot();
		await writePlugin(root, "other", {
			"contract.ts": 'import { basename } from "node:path";\nexport const value = basename("x/y");',
		});
		await writePlugin(root, "user", {
			"worker.ts": 'import { value } from "../other/contract.ts";\nexport default { setup: () => value };',
		});
		const { plugin } = await discovered(root, "user");
		expect(script(await buildFacet(plugin, "worker", NODE, context)).source).toContain('require("node:path")');
	});
});

describe("building a facet: packages through their exports (slice 12 §2)", () => {
	it("names every install top a package file was admitted from: two package.jsons resolving one file name both", async () => {
		const root = await tempRoot();
		const suite = join(await realpath(root), "suite");
		await writeFiles(suite, {
			"package.json": JSON.stringify({
				workspaces: ["m"],
				chord: { plugins: ["consumer", "m/source", "m/nested/source"] },
			}),
			"m/package.json": JSON.stringify({ workspaces: ["nested"], dependencies: { format: "1" } }),
			"m/nested/package.json": JSON.stringify({ dependencies: { format: "1" } }),
			"m/source/web.ts": "export default 1;",
			"m/source/api.ts": 'export { v } from "format";',
			"m/nested/source/web.ts": "export default 1;",
			"m/nested/source/api.ts": 'export { v } from "format";',
			"consumer/web.ts":
				'export { v as first } from "../m/source/api.ts";\nexport { v as second } from "../m/nested/source/api.ts";',
		});
		await writePackage(join(suite, "m"), "format", { "index.js": 'export const v = "value";' });
		const { plugins } = await discoverPlugins([root], { kinds: ["web"] }, context);
		const consumer = plugins.find(({ name }) => name === "suite/consumer")!;
		const built = script(await buildFacet(consumer, "web", { ...BROWSER, plugins }, context));
		expect(built.tops).toEqual([suite, join(suite, "m")].sort());
	});

	it("checks a package's own imports against every package.json admitting it, not the first one met", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({ workspaces: ["m/x"], chord: { plugins: ["m/x"] } }),
			"m/package.json": JSON.stringify({ dependencies: { p: "1" } }),
			"m/use.ts": 'export { v as again } from "p";',
			"m/x/package.json": JSON.stringify({ dependencies: { p: "1" } }),
			"m/x/web.ts": 'export { v } from "p";\nexport { again } from "../use.ts";',
		});
		await writePackage(join(root, "suite", "m"), "p", { "index.js": 'export { d as v } from "dep";' });
		await writePackage(join(root, "suite"), "dep", { "index.js": 'export const d = "d";' });
		const { plugin } = await discovered(root, "suite/m/x");
		// `x`'s package.json (its top the suite's) may reach the suite's `dep`; `m`'s (its own top) may not: the one copy
		// of `p` serves both, so its import of `dep` is refused.
		expect(errors(await buildFacet(plugin, "web", BROWSER, context))).toEqual([
			expect.stringMatching(/^"dep": resolves outside the node_modules its package\.json installs to/),
		]);
	});

	it("checks each bare import against its own file's package.json: another file's admits no package for it", async () => {
		const root = await tempRoot();
		await writeFiles(join(root, "suite"), {
			"package.json": JSON.stringify({ dependencies: { format: "1" }, chord: { plugins: ["a"] } }),
			"a/worker.ts":
				'import { value } from "format";\nimport { again } from "./m/use.ts";\nexport default { setup: () => [value, again] };',
			"a/m/package.json": JSON.stringify({ dependencies: { format: "1" } }),
			"a/m/use.ts": 'export { value as again } from "format";',
		});
		await writePackage(join(root, "suite"), "format", { "index.js": 'export const value = "v";' });
		const { plugin } = await discovered(root, "suite/a");
		// `m`'s package.json installs to its own node_modules: the suite's copy, found by Node's lookup, is not its own.
		expect(errors(await buildFacet(plugin, "worker", NODE, context))).toEqual([
			expect.stringMatching(
				/^m\/use\.ts:1:\d+: "format": resolves outside the node_modules its package\.json installs to/,
			),
		]);
	});
	it("inlines a dependency's shared and per-kind contract files as its exports map them", async () => {
		const root = await tempRoot();
		const dir = await writePlugin(
			root,
			"stats",
			{
				"worker.ts": 'import { Notes } from "@bob/notes";\nexport default { setup: () => Notes };',
				"web.tsx": 'import { Panel } from "@bob/notes/web";\nexport default { setup: () => Panel };',
			},
			{ dependencies: { "@bob/notes": "1.0.0" } },
		);
		await writePackage(
			dir,
			"@bob/notes",
			{
				"contract.ts": 'export const Notes = "notes v1";',
				"contract.web.tsx": 'export const Panel = "panel v1";',
			},
			{ exports: { ".": "./contract.ts", "./web": "./contract.web.tsx" }, type: "module" },
		);
		const { plugin } = await discovered(root, "stats");
		const worker = script(await buildFacet(plugin, "worker", NODE, context));
		expect(worker.source).toContain("notes v1");
		const web = script(await buildFacet(plugin, "web", BROWSER, context));
		expect(web.source).toContain("panel v1");
		// Packages are not the watcher's inputs.
		expect(worker.inputs.map(({ file }) => file)).toEqual([join(await realpath(dir), "worker.ts")]);
	});
});

describe("building a facet: single-file plugins (slice 12 §4)", () => {
	it("allows host packages only, refusing other files, packages and builtins with a pointer to a directory", async () => {
		const root = await tempRoot();
		await writeFiles(root, {
			"hello.server.ts":
				'import { defineFacet } from "@earendil-works/chord";\nexport default defineFacet(() => {});',
			"bad.server.ts": [
				'import { a } from "./hello.server.ts";',
				'import b from "some-package";',
				'import { join } from "node:path";',
				"export default { setup: () => [a, b, join] };",
			].join("\n"),
		});
		const { plugins } = await discoverPlugins([root], { kinds: KINDS }, context);
		const build = (name: string) => buildFacet(plugins.find((each) => each.name === name)!, "server", NODE, context);
		expect(sourcesOf(script(await build("hello")))).toEqual(["hello.server.ts"]);
		const hint = 'a single-file plugin imports only host packages (the app\'s API); make it a directory "bad/"';
		expect(errors(await build("bad"))).toEqual([
			`bad.server.ts:1:19: "./hello.server.ts": ${hint}`,
			`bad.server.ts:2:15: "some-package": ${hint}`,
			`bad.server.ts:3:22: "node:path": ${hint}`,
		]);
	});
});

describe("building a facet: a package's side effects when its files are links (ERNDL-1781)", () => {
	/**
	 * A plugin `a` importing package `pkg` (`importer`: its worker facet), whose `sideEffects` lists `listed`, with the
	 * package files `files` and the links `links` inside it; built for `options`, its script.
	 */
	async function built(
		importer: string,
		listed: string,
		files: Readonly<Record<string, string>>,
		links: Readonly<Record<string, string>>,
		options: BuildOptions,
	) {
		const root = await tempRoot();
		await writePlugin(root, "a", { "worker.ts": importer }, { dependencies: { pkg: "1.0.0" } });
		const dir = join(root, "a", "node_modules", "pkg");
		await writeFiles(dir, {
			"package.json": JSON.stringify({ name: "pkg", version: "1.0.0", main: "index.js", sideEffects: [listed] }),
			...files,
		});
		for (const [path, target] of Object.entries(links)) await symlink(target, join(dir, path));
		const { plugin } = await discovered(root, "a");
		return script(await buildFacet(plugin, "worker", options, context));
	}

	it("keeps the effects its sideEffects give the real file of a linked entry, and drops those given only the link", async () => {
		for (const options of [NODE, BROWSER]) {
			const files = { "register.js": 'console.log("SIDE_EFFECT");' };
			const links = { "index.js": "register.js" };
			const real = await built('import "pkg"; export default 1;', "./register.js", files, links, options);
			expect(real.source).toContain("SIDE_EFFECT");
			const link = await built('import "pkg"; export default 1;', "./index.js", files, links, options);
			expect(link.source).not.toContain("SIDE_EFFECT");
		}
	});

	it("does the same for a package's internal import through a link", async () => {
		for (const options of [NODE, BROWSER]) {
			const files = {
				"index.js": 'import "./alias.js"; export const x = 1;',
				"register.js": 'console.log("SIDE_EFFECT");',
			};
			const links = { "alias.js": "register.js" };
			const importer = 'export { x } from "pkg";';
			expect((await built(importer, "./register.js", files, links, options)).source).toContain("SIDE_EFFECT");
			expect((await built(importer, "./alias.js", files, links, options)).source).not.toContain("SIDE_EFFECT");
		}
	});
});

describe("building a facet: a name its host package lacks (ERNDL-1887)", () => {
	/**
	 * The app `@acme/app` installed in a directory of its own (`node_modules/@acme/app`, where its hosts load the host
	 * packages): ES modules `v3` (a default and `defineFacet`) and `v3/web` (`useThing`, a stylesheet it imports,
	 * `shared` through an `export *`), and React as CommonJS beside it.
	 */
	async function appPackage(): Promise<string> {
		const top = await realpath(await tempRoot());
		const dir = join(top, "node_modules", "@acme", "app");
		await writeFiles(dir, {
			"package.json": JSON.stringify({
				name: "@acme/app",
				type: "module",
				exports: { "./v3": "./api/index.js", "./v3/web": "./api/web.js", "./v3/worker": "./api/worker.js" },
			}),
			"api/index.js": 'export const defineFacet = (setup) => ({ setup });\nexport default "app default";',
			"api/web.js": 'import "./web.css";\nexport const useThing = () => "thing";\nexport * from "./shared.js";',
			"api/web.css": ".thing { color: red; }",
			"api/shared.js": "export const shared = 1;",
			"api/worker.js": "export const Tools = 1;",
		});
		await writePackage(top, "react", { "index.js": "exports.useState = 1;" });
		return dir;
	}

	/** The web kind's options with the app's host packages read where its hosts load them, `dir`. */
	function web(dir: string): BuildOptions {
		return {
			hostPackages: ["@acme/app/v3", "@acme/app/v3/web", "react"],
			platform: "browser",
			api: API,
			hostExports: new HostExports({ dir, conditions: [] }),
		};
	}

	/** The host packages as the app's page gives them to a script (ES modules as namespaces). */
	const HOSTS = {
		"@acme/app/v3": { __esModule: true, defineFacet: (setup: () => void) => ({ setup }), default: "app default" },
		"@acme/app/v3/web": { __esModule: true, shared: 1, useThing: () => "thing" },
	};

	/** The plugin `fonts` in a new root with `files`. */
	async function fonts(files: Readonly<Record<string, string>>): Promise<{ plugin: Plugin; dir: string }> {
		const root = await tempRoot();
		const dir = await writePlugin(root, "fonts", files);
		return { plugin: (await discovered(root, "fonts")).plugin, dir };
	}

	/** `built`'s facet's `values`, evaluated with the app's host packages. */
	function values(built: BuiltFacet, plugin: Plugin): unknown {
		return (evaluateFacet(script(built), { plugin, hostPackages: HOSTS }) as unknown as { readonly values: unknown })
			.values;
	}

	it("fails the build of an import of a name the host package doesn't export, naming the file and the name", async () => {
		const dir = await appPackage();
		const { plugin } = await fonts({
			"web.tsx": 'import { defineFacet } from "@acme/app/v3/web";\nexport default defineFacet(() => {});',
		});
		expect(errors(await buildFacet(plugin, "web", web(dir), context))).toEqual([
			'web.tsx:1:10: No matching export in "@acme/app/v3/web" for import "defineFacet"',
		]);
	});

	it("builds the names it exports, through an export * and beside a stylesheet, as plain requires of the package", async () => {
		const dir = await appPackage();
		const { plugin } = await fonts({
			"web.tsx": [
				'import app, { defineFacet } from "@acme/app/v3";',
				'import { shared, useThing } from "@acme/app/v3/web";',
				'import * as all from "@acme/app/v3/web";',
				'import type { Missing } from "@acme/app/v3/web";',
				'import { OnlyAType } from "@acme/app/v3/web";',
				"const typed: Missing | OnlyAType | undefined = undefined;",
				"export default { ...defineFacet(() => {}), values: [app, shared, useThing(), all.useThing(), typed] };",
			].join("\n"),
		});
		const built = await buildFacet(plugin, "web", web(dir), context);
		expect(script(built).source).toContain('require("@acme/app/v3/web")');
		expect(values(built, plugin)).toEqual(["app default", 1, "thing", "thing", undefined]);
	});

	it("checks the app's host package, not a plugin's own older copy of it", async () => {
		const dir = await appPackage();
		const { plugin, dir: own } = await fonts({
			"web.tsx":
				'import { useThing } from "@acme/app/v3/web";\nexport default { setup: () => {}, values: useThing() };',
		});
		await writeFiles(own, {
			"node_modules/@acme/app/package.json": JSON.stringify({
				name: "@acme/app",
				type: "module",
				exports: { "./v3/web": "./web.js" },
			}),
			"node_modules/@acme/app/web.js": "export const older = 1;",
		});
		expect(values(await buildFacet(plugin, "web", web(dir), context), plugin)).toBe("thing");
	});

	it("leaves a `require` of a host package the host's own module, unchecked", async () => {
		const dir = await appPackage();
		const { plugin } = await fonts({
			"web.ts": [
				"const load = (name: string) => require(name);",
				'const host = require("@acme/app/v3/web");',
				'export default { setup: () => {}, values: [host === load("@acme/app/v3/web"), host.useThing(), host.absent] };',
			].join("\n"),
		});
		expect(values(await buildFacet(plugin, "web", web(dir), context), plugin)).toEqual([true, "thing", undefined]);
	});

	it("leaves a CommonJS host package unchecked: its names are not static", async () => {
		const dir = await appPackage();
		const { plugin } = await fonts({
			"web.tsx":
				'import { useState, notInReact } from "react";\nexport default { setup: () => [useState, notInReact] };',
		});
		expect(script(await buildFacet(plugin, "web", web(dir), context)).source).toContain('require("react")');
	});

	it("checks no host package without the app's host packages' names", async () => {
		const { plugin } = await fonts({
			"web.tsx": 'import { anything } from "@acme/app/v3/web";\nexport default { setup: () => anything };',
		});
		expect(script(await buildFacet(plugin, "web", apiKind("web"), context)).source).toContain(
			'require("@acme/app/v3/web")',
		);
	});
});

describe("building a facet: a package written for an earlier release of the API", () => {
	/** An API whose `notes` contract had `Notes` at version 1 in release `3.1`, and has it at version 2 now. */
	async function movedApi(): Promise<string> {
		const dir = await realpath(await tempRoot());
		await writeFiles(dir, {
			"package.json": JSON.stringify({
				name: "@acme/app",
				type: "module",
				exports: { "./v3": "./api/index.js", "./v3/*": "./plugins/*/contract.ts" },
			}),
			"plugins/notes/contract.ts": [
				'export const NotesV1 = "notes-1";',
				'export const Notes = "notes-2";',
				'export const label = (notes: string) => "label:" + notes;',
			].join("\n"),
			"plugins/other/contract.ts": 'export { Notes as Inner } from "@acme/app/v3/notes";',
			"plugins/fresh/contract.ts": 'export const Fresh = "fresh";',
		});
		return dir;
	}

	/** A package is written for `3.1` when its `package.json` says so, for the running API when it says `3.2`. */
	const RELEASE = {
		name: "3.1",
		moved: { "./v3": { Shape: "ShapeV1" }, "./v3/notes": { Notes: "NotesV1" } },
	};
	const NOW = { name: "3.2", moved: {} };

	function options(dir: string): BuildOptions {
		const releaseOf = async (packages: readonly PackageManifest[]) => {
			const written = packages.map(({ manifest }) => (manifest as { writtenFor?: string }).writtenFor);
			const first = written.find((each) => each !== undefined);
			return first === undefined ? undefined : first === "3.1" ? RELEASE : NOW;
		};
		const kind = apiKind("worker");
		return { ...kind, api: { ...API, files: { dir, modules: ["worker", "web"], releaseOf } } };
	}

	/** The facet's default export, its script evaluated with the host's module `v3`. */
	async function evaluated(
		files: Record<string, string>,
		manifest: Record<string, unknown>,
		more?: (dir: string) => Promise<unknown>,
	) {
		const root = await tempRoot();
		const dir = await writePlugin(root, "old", files, manifest);
		await more?.(dir);
		const { plugin } = await discovered(root, "old");
		const built = await buildFacet(plugin, "worker", options(await movedApi()), context);
		if (built.kind === "failed") return { built, value: undefined };
		const module = { exports: {} as { default?: unknown } };
		const host = { Shape: "shape-2", ShapeV1: "shape-1", defineFacet: "facet", Added: "added" };
		(runInThisContext(built.source) as (...args: unknown[]) => void)(() => host, module, module.exports);
		return { built, value: module.exports.default };
	}

	const OLD = { writtenFor: "3.1" };

	it("gets a moved name as that release had it, in every form of import, and everything else of the running API", async () => {
		const { built, value } = await evaluated(
			{
				"worker.ts": [
					'import { Shape, defineFacet } from "@acme/app/v3";',
					'import * as all from "@acme/app/v3/notes";',
					'import { Notes, label } from "@acme/app/v3/notes";',
					'import { Again } from "./again.ts";',
					'import { Inner } from "@acme/app/v3/other";',
					'import { Fresh } from "@acme/app/v3/fresh";',
					"export default [Shape, defineFacet, Notes, all.Notes, Again, label(Notes), Inner, Fresh];",
				].join("\n"),
				"again.ts": 'export { Notes as Again } from "@acme/app/v3/notes";',
			},
			OLD,
		);
		// The API's own files import each other as they are now; a module the release had none of is the running one.
		const notes = ["notes-1", "notes-1", "notes-1", "label:notes-1"];
		expect(value).toEqual(["shape-1", "facet", ...notes, "notes-2", "fresh"]);
		expect(script(built).release).toBe("3.1");
	});

	it("re-exports it whole as that release had it, with the names added since", async () => {
		const { value } = await evaluated(
			{
				"worker.ts": 'import * as all from "./all.ts";\nexport default { ...all };',
				"all.ts": 'export * from "@acme/app/v3/notes";\nexport const mine = "mine";',
			},
			OLD,
		);
		expect(value).toMatchObject({ Notes: "notes-1", NotesV1: "notes-1", mine: "mine" });
	});

	it("loses a name two star exports both have, one of them added since (the limit of a star export)", async () => {
		const { value } = await evaluated(
			{
				"worker.ts": 'import * as all from "./all.ts";\nexport default { ...all };',
				"all.ts": 'export * from "@acme/app/v3/notes";\nexport * from "./mine.ts";',
				"mine.ts": 'export const NotesV1 = "mine";\nexport const other = "other";',
			},
			OLD,
		);
		expect(value).toMatchObject({ Notes: "notes-1", other: "other" });
		expect(value).not.toHaveProperty("NotesV1");
	});

	it("names the module where a plugin imports a name it has no more", async () => {
		const { built } = await evaluated(
			{ "worker.ts": 'import { gone } from "@acme/app/v3/notes";\nexport default gone;' },
			OLD,
		);
		expect(errors(built)).toEqual([
			'worker.ts:1:10: No matching export in "@acme/app/v3/notes@3.1" for import "gone"',
		]);
	});

	it("follows an installed package's own release, one that names none the running API, the repository's files the plugin's", async () => {
		const theirs = 'export { Notes } from "@acme/app/v3/notes";';
		const { value } = await evaluated(
			{
				"worker.ts": [
					'import { Notes as older } from "older/dist/contract.ts";',
					'import { Notes as newer } from "newer/contract.ts";',
					'import { Notes as scoped } from "@acme/scoped/dist/contract.ts";',
					'import { Notes as silent } from "silent/contract.ts";',
					'import { Notes as own } from "./shared/notes.ts";',
					"export default { older, newer, scoped, silent, own };",
				].join("\n"),
				"shared/notes.ts": theirs,
			},
			{
				writtenFor: "3.1",
				dependencies: { newer: "1.0.0", older: "1.0.0", "@acme/scoped": "1.0.0", silent: "1.0.0" },
			},
			async (dir) => {
				await writePackage(dir, "older", { "dist/contract.ts": theirs }, OLD);
				await writePackage(dir, "newer", { "contract.ts": theirs }, { writtenFor: "3.2" });
				await writePackage(dir, "@acme/scoped", { "dist/contract.ts": theirs }, OLD);
				await writePackage(dir, "silent", { "contract.ts": theirs });
			},
		);
		expect(value).toEqual({
			older: "notes-1",
			newer: "notes-2",
			scoped: "notes-1",
			silent: "notes-2",
			own: "notes-1",
		});
	});

	it("follows the package.json of a folder two plugins of a repository share, for both of them", async () => {
		const root = await tempRoot();
		const shared = 'export { Notes } from "@acme/app/v3/notes";';
		await writeFiles(root, {
			"suite/package.json": JSON.stringify({ chord: { plugins: ["old", "new"] } }),
			"suite/old/package.json": JSON.stringify(OLD),
			"suite/old/worker.ts": 'import { Notes } from "../shared/notes.ts";\nexport default Notes;',
			"suite/new/package.json": JSON.stringify({ writtenFor: "3.2" }),
			"suite/new/worker.ts": 'import { Notes } from "../shared/notes.ts";\nexport default Notes;',
			"suite/shared/package.json": JSON.stringify(OLD),
			"suite/shared/notes.ts": shared,
		});
		const api = options(await movedApi());
		for (const name of ["suite/old", "suite/new"]) {
			const { plugin } = await discovered(root, name);
			expect(script(await buildFacet(plugin, "worker", api, context)).source).toContain("notes-1");
			expect(script(await buildFacet(plugin, "worker", api, context)).source).not.toContain("notes-2");
		}
	});

	it("gives a `require` the same module", async () => {
		const { value } = await evaluated(
			{ "worker.ts": 'const { Notes } = require("@acme/app/v3/notes");\nexport default Notes;' },
			OLD,
		);
		expect(value).toBe("notes-1");
	});

	it("leaves a plugin that names no release the running API whole", async () => {
		const { built, value } = await evaluated(
			{ "worker.ts": 'import { Notes } from "@acme/app/v3/notes";\nexport default Notes;' },
			{},
		);
		expect(value).toBe("notes-2");
		expect(script(built).release).toBeUndefined();
	});
});
