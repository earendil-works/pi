// `pi-roam plugin check`'s rules (`src/plugin-kit/check.ts`, `exports.ts`): the scaffold's output has no finding; each
// rule gives its level and text on a repository breaking it, and none on the shapes it must not mistake for a violation
// (patterns with exclusions, conditional exports, a commented-out maker, a suite's versions, a `src/` that is a link).

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PluginName } from "@earendil-works/pi-roam/v1";
import { build } from "esbuild";
import { type CheckFinding, checkPluginRepository } from "../src/plugin-kit/check.ts";
import { scaffoldPlugin } from "../src/plugin-kit/scaffold.ts";

/** This checkout's `apps/roam`: the scaffold reads its recipe. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The Pi Roam version the repositories are checked against. */
const VERSION = "1.12.0";

/** A one-plugin repository (layout A) that breaks nothing, by file. */
function plugin(name = "acme.polls", title = "Polls"): Record<string, string> {
	return {
		"package.json": JSON.stringify({
			name: "acme-polls",
			version: "1.0.0",
			description: "Polls and votes.",
			keywords: ["pi-roam-plugin"],
			license: "MIT",
			type: "module",
			exports: { "./contract": "./contract.ts" },
			peerDependencies: { "@earendil-works/pi-roam": "^1.12.0" },
			devDependencies: { "@earendil-works/pi-roam": "1.12.0" },
		}),
		"plugin.json": JSON.stringify({ name, version: "1.0.0", title, description: "Polls and votes." }),
		"plugin.ts": `import { plugin } from "@earendil-works/pi-roam/v1";\nexport const pollsPlugin = plugin("${name}");\n`,
		"contract.ts": "export {};\n",
		"server.ts": "export default {};\n",
		"README.md": `# ${title}\n\nPolls and votes.\n`,
		"tsconfig.json": '{ "extends": "@earendil-works/pi-roam/tsconfig.plugin.json" }\n',
	};
}

/** `files` with `package.json`'s fields changed by `change`. */
function withPackage(
	files: Record<string, string>,
	change: (pkg: Record<string, unknown>) => void,
): Record<string, string> {
	const pkg = JSON.parse(files["package.json"]!) as Record<string, unknown>;
	change(pkg);
	return { ...files, "package.json": JSON.stringify(pkg) };
}

/** The findings for a repository of `files`, written into a scratch folder removed after the test. */
async function check(
	t: { after: (fn: () => Promise<void>) => void },
	files: Record<string, string>,
): Promise<string[]> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-check-")));
	t.after(() => rm(dir, { recursive: true, force: true }));
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(dir, path)), { recursive: true });
		await writeFile(join(dir, path), text);
	}
	return (await checkPluginRepository(dir, VERSION, context)).map(shown);
}

/** A finding as one line: `level path: text`. */
function shown({ level, path, text }: CheckFinding): string {
	return `${level} ${path}: ${text}`;
}

describe("pi-roam plugin check", () => {
	it("finds nothing in the scaffold's output, nor in the plain repository", async (t) => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-check-")));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const made = await scaffoldPlugin(
			{ folder: join(dir, "hello"), name: "acme.hello" as PluginName, description: "A starter." },
			dir,
			{ kind: "published", root: APP, version: VERSION },
			[],
			context,
		);
		assert.deepEqual(await checkPluginRepository(made.folder, VERSION, context), []);
		assert.deepEqual(await check(t, plugin()), []);
	});

	it("package.json: type, the @earendil-works/pi-roam peer, the dependencies, the dev dependency, the version", async (t) => {
		const cases: [Record<string, string>, RegExp][] = [
			[withPackage(plugin(), (pkg) => delete pkg.type), /^error package\.json: "type": "module" is missing/],
			[
				withPackage(plugin(), (pkg) => delete pkg.peerDependencies),
				/^error package\.json: peerDependencies needs "@earendil-works\/pi-roam": "\^1\.12\.0"/,
			],
			[
				withPackage(plugin(), (pkg) => {
					pkg.peerDependencies = { "@earendil-works/pi-roam": "^2.0.0" };
				}),
				/^error package\.json: the @earendil-works\/pi-roam peer range \^2\.0\.0 doesn't admit Pi Roam 1\.12\.0/,
			],
			[
				withPackage(plugin(), (pkg) => {
					pkg.peerDependencies = { "@earendil-works/pi-roam": "not a range" };
				}),
				/^error package\.json: the @earendil-works\/pi-roam peer range "not a range" can't be read/,
			],
			[
				withPackage(plugin(), (pkg) => {
					pkg.dependencies = { "@base-ui/react": "1.0.0" };
				}),
				/^error package\.json: @base-ui\/react in dependencies is the Pi's, never installed by a plugin/,
			],
			[
				withPackage(plugin(), (pkg) => {
					pkg.dependencies = { "@earendil-works/pi-roam": "1.12.0" };
				}),
				/^error package\.json: @earendil-works\/pi-roam in dependencies is the Pi's, never installed by a plugin/,
			],
			[
				withPackage(plugin(), (pkg) => delete pkg.devDependencies),
				/^warning package\.json: devDependencies has no @earendil-works\/pi-roam: write the exact version/,
			],
			[
				withPackage(plugin(), (pkg) => {
					pkg.devDependencies = { "@earendil-works/pi-roam": "^1.12.0" };
				}),
				/^warning package\.json: devDependencies has "\^1\.12\.0" for @earendil-works\/pi-roam: write the exact/,
			],
			[
				withPackage(plugin(), (pkg) => {
					pkg.peerDependencies = { "@earendil-works/pi-roam": ">=1.11" };
				}),
				/^warning package\.json: the @earendil-works\/pi-roam peer range >=1\.11 admits Pi Roam 1\.11\.0, older than the 1\.12\.0 you develop with, .*: write "\^1\.12\.0", or test the plugin with 1\.11\.0 too$/,
			],
			[
				withPackage(plugin(), (pkg) => {
					pkg.version = "1.0.1";
				}),
				/^error package\.json: version "1\.0\.1" is not plugin\.json's 1\.0\.0/,
			],
			[{ ...plugin(), "package.json": "{ not json" }, /^error \.: package\.json: /],
			[
				withPackage(plugin(), (pkg) => {
					pkg.optionalDependencies = { react: "19.0.0" };
				}),
				/^error package\.json: react in optionalDependencies is the Pi's, never installed by a plugin/,
			],
		];
		for (const [files, finding] of cases) {
			const found = await check(t, files);
			assert.equal(found.length, 1, found.join("\n"));
			assert.match(found[0]!, finding);
		}
	});

	it("a plugin it requires of someone else's without a source; none for Pi Roam's own, its repository's or a sourced one", async (t) => {
		const requiring = (fields: Record<string, unknown>) => {
			const files = plugin();
			const manifest = JSON.parse(files["plugin.json"] ?? "{}") as Record<string, unknown>;
			return { ...files, "plugin.json": JSON.stringify({ ...manifest, ...fields }) };
		};
		const requires = ["pi.files", "acme.voice"];
		const [found, ...more] = await check(t, requiring({ requires }));
		assert.deepEqual(more, []);
		assert.match(
			found ?? "",
			/^warning plugin\.json: requires acme\.voice without saying where it comes from: .*"requiresFrom": \{ "acme\.voice"/,
		);
		const requiresFrom = { "acme.voice": { source: "npm:@acme/voice" } };
		assert.deepEqual(await check(t, requiring({ requires, requiresFrom })), []);
		// The other plugin of the same repository comes with it.
		const manifest = (name: string, needs: readonly string[]) =>
			JSON.stringify({ name, version: "1.0.0", title: name, description: name, requires: needs });
		const both = {
			...plugin(),
			"package.json": JSON.stringify({
				...(JSON.parse(plugin()["package.json"] ?? "{}") as object),
				chord: { plugins: ["one", "two"] },
			}),
			"one/plugin.json": manifest("acme.one", ["acme.two"]),
			"one/server.ts": plugin()["server.ts"] ?? "",
			"two/plugin.json": manifest("acme.two", []),
			"two/server.ts": plugin()["server.ts"] ?? "",
		};
		assert.deepEqual(
			(await check(t, both)).filter((line) => line.includes("without saying where")),
			[],
		);
	});

	it("the metadata npm finds and shows: the pi-roam-plugin keyword, a license, the manifest's description", async (t) => {
		assert.deepEqual(
			await check(
				t,
				withPackage(plugin(), (pkg) => delete pkg.keywords),
			),
			['warning package.json: keywords has no "pi-roam-plugin": npm\'s search finds Pi Roam plugins by it'],
		);
		const otherKeywords = withPackage(plugin(), (pkg) => {
			pkg.keywords = ["polls"];
		});
		assert.deepEqual(await check(t, otherKeywords), [
			'warning package.json: keywords has no "pi-roam-plugin": npm\'s search finds Pi Roam plugins by it',
		]);
		assert.deepEqual(
			await check(
				t,
				withPackage(plugin(), (pkg) => delete pkg.license),
			),
			['warning package.json: no "license": npm shows it, and nobody may reuse the code without one ("MIT")'],
		);
		const otherDescription = withPackage(plugin(), (pkg) => {
			pkg.description = "Votes.";
		});
		assert.deepEqual(await check(t, otherDescription), [
			"warning package.json: description is not plugin.json's: make them one (npm shows package.json's)",
		]);
	});

	it("exports: a target naming no file, an own file exposed through a pattern, an unexported contract, one it can't resolve", async (t) => {
		const exportsOf = (exports: unknown) =>
			withPackage(plugin(), (pkg) => {
				pkg.exports = exports;
			});
		assert.deepEqual(await check(t, exportsOf({ "./contract": "./contract.ts", "./more": "./more.ts" })), [
			"error package.json: exports ./more: ./more.ts names no file",
		]);
		assert.deepEqual(await check(t, { ...exportsOf({ "./*": "./*.ts" }), "own.ts": "export {};\n" }), [
			"error package.json: exports expose own.ts: own files are the plugin's alone, export its contracts only",
		]);
		// An exclusion and conditions are no violation.
		assert.deepEqual(
			await check(t, { ...exportsOf({ "./*": "./*.ts", "./own": null }), "own.ts": "export {};\n" }),
			[],
		);
		assert.deepEqual(
			await check(t, exportsOf({ "./contract": { types: "./contract.ts", default: "./contract.ts" } })),
			[],
		);
		// Node's resolution: an exact subpath over a pattern, a null only where its condition is reached, one capture at
		// every `*` (Astra's final review, must 5).
		const own = { "own.ts": "export {};\n" };
		assert.deepEqual(await check(t, { ...exportsOf({ "./*": "./*.ts", "./own": "./contract.ts" }), ...own }), []);
		assert.deepEqual(await check(t, { ...exportsOf({ "./*": { node: "./*.ts", default: null } }), ...own }), [
			"error package.json: exports expose own.ts: own files are the plugin's alone, export its contracts only",
		]);
		assert.deepEqual(
			await check(t, {
				...exportsOf({ "./*": "./*/own.*.ts", "./contract": "./contract.ts" }),
				"server/own.server.ts": "export {};\n",
			}),
			[
				"error package.json: exports expose server/own.server.ts: own files are the plugin's alone, export its contracts only",
			],
		);
		assert.deepEqual(
			await check(t, {
				...exportsOf({ "./contract": "./contract.ts", "./*": { browser: "./*.ts", default: null } }),
				...own,
			}),
			["error package.json: exports expose own.ts: own files are the plugin's alone, export its contracts only"],
			"a browser build's conditions count too",
		);
		// A pattern key's fixed target, and Node 26's default `module-sync` condition (Astra's recheck): each reaches
		// own.ts as Node resolves `acme-polls/alias/x`.
		// A wildcard target a fallback array selects first is never mistaken for the fixed target after it: no nonempty
		// capture spells own.ts, and Node and esbuild never try the fallback (Astra's recheck r4).
		assert.deepEqual(
			await check(t, {
				...exportsOf({
					"./contract": "./contract.ts",
					"./alias/*.js": ["./own*.ts", "./own.ts"],
					"./alias/.js": null,
				}),
				...own,
				"owner.ts": "export {};\n",
			}),
			[],
		);
		// A narrower exclusion takes only some of the pattern's subpaths, and a server or worker build (esbuild, platform
		// node: no module-sync) takes `node` where Node at run time takes `module-sync` (Astra's recheck r3).
		for (const alias of [
			{ "./alias/*": "./own.ts" },
			{ "./alias/*": "./own.ts", "./alias/*-check": null },
			{ "./alias/x": { "module-sync": "./own.ts", default: "./contract.ts" } },
			{ "./alias/x": { "module-sync": "./contract.ts", node: "./own.ts", default: "./contract.ts" } },
		])
			assert.deepEqual(await check(t, { ...exportsOf({ "./contract": "./contract.ts", ...alias }), ...own }), [
				"error package.json: exports expose own.ts: own files are the plugin's alone, export its contracts only",
			]);
		assert.deepEqual(await check(t, exportsOf({ "./lib/": "./lib/" })), [
			"warning contract.ts: not in package.json's exports: other plugins can't import it (\"./contract.ts\")",
			'warning package.json: exports ./lib/: "./lib/" can\'t be resolved by the check',
		]);
	});

	it("the manifest, the maker, the name's dashes", async (t) => {
		assert.deepEqual(await check(t, plugin("pi.polls")), [
			"error plugin.json: pi.polls: pi and earendil names are reserved for Pi Roam's shipped plugins: name it yours (acme.polls)",
		]);
		assert.match(
			(await check(t, { ...plugin(), "plugin.json": '{ "name": "acme.polls" }' })).join("\n"),
			/^error plugin\.json: plugin\.json: /,
		);
		assert.match(
			(await check(t, { ...plugin(), "plugin.json": "{" })).join(),
			/^error plugin\.json: plugin\.json: not JSON/,
		);
		assert.deepEqual(
			await check(t, {
				...plugin(),
				"plugin.ts":
					'import { plugin } from "@earendil-works/pi-roam/v1";\nexport const pollsPlugin = plugin("acme.other");\n',
			}),
			['error plugin.ts: plugin("acme.other") names another plugin than plugin.json\'s acme.polls: make them one'],
		);
		// A maker named in a comment above the declaration is no mismatch; the formatter's split form reads.
		assert.deepEqual(
			await check(t, {
				...plugin(),
				"plugin.ts":
					'import { plugin } from "@earendil-works/pi-roam/v1";\n// was plugin("acme.old")\nexport const pollsPlugin =\n\tplugin(\n\t\t"acme.polls",\n\t);\n',
			}),
			[],
		);
		assert.deepEqual(await check(t, { ...plugin(), "plugin.ts": "export const pollsPlugin = 1;\n" }), [
			"warning plugin.ts: the plugin's name can't be read here: no export const … = plugin(\"…\")",
		]);
		assert.deepEqual(await check(t, { ...plugin(), "plugin.ts": `// ${"x".repeat(17_000)}\n` }), [
			"error plugin.ts: plugin.ts is larger than 16 KiB",
		]);
		assert.deepEqual(
			await check(
				t,
				withPackage(plugin("acme.read-later", "Polls"), () => undefined),
			),
			[
				"warning plugin.json: read-later reads read_later in a kind's tool names: acme__read_later__counter__increment; one-word parts read alike everywhere",
			],
		);
	});

	it("reads a layout-B maker and contract through a src/ that links inside the repository, never one linking out", async (t) => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-check-")));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const { "plugin.ts": maker, "server.ts": server, ...top } = plugin();
		delete top["contract.ts"];
		const files = withPackage(top, (pkg) => {
			delete pkg.exports;
		});
		for (const [path, text] of Object.entries(files)) await writeFile(join(dir, path), text);
		await mkdir(join(dir, "source"));
		await writeFile(join(dir, "source", "plugin.ts"), maker!);
		await writeFile(join(dir, "source", "server.ts"), server!);
		await symlink("source", join(dir, "src"), "dir");
		assert.deepEqual(await checkPluginRepository(dir, VERSION, context), []);
		// A contract beside the facets, unexported: found at the link's target, as beside a plain src/.
		await writeFile(join(dir, "source", "contract.ts"), "export {};\n");
		assert.deepEqual((await checkPluginRepository(dir, VERSION, context)).map(shown), [
			"warning source/contract.ts: not in package.json's exports: other plugins can't import it (\"./source/contract.ts\")",
		]);
		await rm(join(dir, "source", "contract.ts"));

		const outside = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-check-outside-")));
		t.after(() => rm(outside, { recursive: true, force: true }));
		await writeFile(join(outside, "plugin.ts"), maker!);
		await writeFile(join(outside, "server.ts"), server!);
		await rm(join(dir, "src"));
		await symlink(outside, join(dir, "src"), "dir");
		assert.deepEqual((await checkPluginRepository(dir, VERSION, context)).map(shown), [
			"error src/plugin.ts: plugin.ts can't be read (outside)",
		]);
	});

	// The two consumers the check counts as Node and the facets' builds resolve them (Astra's recheck r3): what it judges.
	it("own.ts reached as Node and as a server facet's build resolve these exports, which the check reports", async (t) => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-check-")));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const files = withPackage({ ...plugin(), "own.ts": 'export const own = "own";\n' }, (pkg) => {
			pkg.exports = {
				"./contract": "./contract.ts",
				"./alias/*": "./own.ts",
				"./alias/*-check": null,
				"./built": { "module-sync": "./contract.ts", node: "./own.ts", default: "./contract.ts" },
			};
		});
		for (const [path, text] of Object.entries(files)) await writeFile(join(dir, path), text);
		const resolve = createRequire(join(dir, "server.ts")).resolve;
		assert.equal(resolve("acme-polls/alias/x"), join(dir, "own.ts"), "Node resolves the pattern's fixed target");
		const bundled = await build({
			absWorkingDir: dir,
			stdin: { contents: 'export { own } from "acme-polls/built";', resolveDir: dir, loader: "ts" },
			write: false,
			bundle: true,
			platform: "node",
			format: "cjs",
			tsconfigRaw: "{}",
			metafile: true,
		});
		assert.ok(Object.hasOwn(bundled.metafile.inputs, "own.ts"), "a node build bundles own.ts for ./built");
		assert.deepEqual((await checkPluginRepository(dir, VERSION, context)).map(shown), [
			"error package.json: exports expose own.ts: own files are the plugin's alone, export its contracts only",
		]);
	});

	it("an unreadable folder of the package outside every export's folder is never read", async (t) => {
		const files = { ...plugin(), "cache/data": "x" };
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-check-")));
		t.after(async () => {
			await chmod(join(dir, "cache"), 0o700);
			await rm(dir, { recursive: true, force: true });
		});
		for (const [path, text] of Object.entries(files)) {
			await mkdir(dirname(join(dir, path)), { recursive: true });
			await writeFile(join(dir, path), text);
		}
		await chmod(join(dir, "cache"), 0o000);
		assert.deepEqual(await checkPluginRepository(dir, VERSION, context), []);
	});

	it("page code reading its address off the browser, in the files the web facet imports, named once a file", async (t) => {
		const found = await check(t, {
			...plugin(),
			"web.tsx":
				'import { here } from "./where.ts";\nexport default () => <a href={window.location.pathname}>{here()}</a>;\n',
			"where.ts": [
				'import "./styles.css";',
				"export const here = () => location.pathname + document.URL + location.pathname;",
				"export const part = () => new URL(location.href).pathname;",
			].join("\n"),
			"styles.css": "a { color: red }\n",
			"server.ts": "export default () => location.pathname;\n",
			"unused.ts": "export default () => location.pathname;\n",
		});
		const fix =
			"ask Pi's page where it is, useRoute() in a component, currentAddress() elsewhere (both /v1/web); " +
			"the browser's address can be spelled differently";
		assert.deepEqual(found, [
			`warning web.tsx: reads location.pathname: ${fix}`,
			`warning where.ts: reads location.pathname and location.href and document.URL: ${fix}`,
		]);
	});

	it("no read of the page's address: text, a plugin's own `location`, a write, a link made whole, the site or the query", async (t) => {
		const none = [
			"// location.pathname",
			"export const script = `const at = location.pathname; document.URL;`;",
			"export const own = (location: { pathname: string }) => location.pathname;",
			"export const path = (place: { location: { pathname: string } }) => place.location.pathname;",
			"export const whole = (href: string) => new URL(href, location.href).href;",
			'export const socket = (path: string) => new WebSocket(new URL(path, location.href.replace(/^http(s?)/, "ws$1")));',
			"export const site = () => new URL(location.href).host + location.origin + location.host;",
			"export const query = () => new URLSearchParams(location.search).get('a');",
			"export const leave = (to: string) => { location.href = to; };",
		];
		for (const line of none)
			assert.deepEqual(await check(t, { ...plugin(), "web.ts": `${line}\nexport default {};\n` }), [], line);
		assert.deepEqual(
			await check(t, { ...plugin(), "web.ts": "export default location.pathname +;\n" }),
			[],
			"no code",
		);
	});

	it("a README whose paragraph opens with # (no heading) passes; a maker deleted is said", async (t) => {
		assert.deepEqual(await check(t, { ...plugin(), "README.md": "# Polls\n\n#general polls for the team.\n" }), []);
		const { "plugin.ts": _, ...noMaker } = plugin();
		assert.deepEqual(await check(t, noMaker), [
			'warning plugin.ts: missing: export const <name>Plugin = plugin("acme.polls") makes the plugin\'s names',
		]);
	});

	it("the README and the CHANGELOG, the tsconfig", async (t) => {
		const { "README.md": _, ...noReadme } = plugin();
		assert.deepEqual(await check(t, noReadme), ["error README.md: README.md is missing"]);
		assert.deepEqual(await check(t, { ...plugin(), "README.md": "Polls.\n" }), [
			'error README.md: start it with "# Polls" and a paragraph saying what the plugin does',
		]);
		assert.deepEqual(await check(t, { ...plugin(), "README.md": "# Votes\n\nPolls and votes.\n" }), [
			'warning README.md: its heading "Votes" is not plugin.json\'s title "Polls"',
		]);
		assert.deepEqual(await check(t, { ...plugin(), "CHANGELOG.md": "## [0.9.0]\n\n- First.\n" }), [
			"warning CHANGELOG.md: no \"## [1.0.0]\" heading for plugin.json's version: add the release's entry",
		]);
		assert.deepEqual(await check(t, { ...plugin(), "CHANGELOG.md": "## [1.0.0]\n\n- First.\n" }), []);
		assert.deepEqual(await check(t, { ...plugin(), "tsconfig.json": "{}" }), [
			"warning tsconfig.json: extend \"@earendil-works/pi-roam/tsconfig.plugin.json\": Pi Roam's compiler options, which other plugins' contracts are checked with",
		]);
	});

	it("several plugins: one name twice, a suite's versions, a workspace's package without type, a plugin without a package", async (t) => {
		/** A plugin of a suite, in folder `folder`. */
		const member = (folder: string, name: string, version: string) => ({
			[`${folder}/plugin.json`]: JSON.stringify({ name, version, title: "P", description: "D." }),
			[`${folder}/server.ts`]: "export default {};\n",
			[`${folder}/plugin.ts`]: `export const p = plugin("${name}");\n`,
			[`${folder}/README.md`]: "# P\n\nD.\n",
		});
		const suite = withPackage(
			{ ...plugin(), ...member("polls", "acme.polls", "1.0.0"), ...member("stats", "acme.stats", "2.0.0") },
			(pkg) => {
				pkg.chord = { plugins: ["polls", "stats"] };
				pkg.exports = {};
			},
		);
		delete suite["plugin.json"];
		delete suite["plugin.ts"];
		delete suite["server.ts"];
		delete suite["contract.ts"];
		assert.deepEqual(await check(t, suite), []);
		const twice = { ...suite, ...member("stats", "acme.polls", "2.0.0") };
		assert.deepEqual(await check(t, twice), [
			"error polls/plugin.json: acme.polls is named by 2 plugins: one each",
			"error stats/plugin.json: acme.polls is named by 2 plugins: one each",
		]);
		const workspace = withPackage({ ...suite, "stats/package.json": '{ "name": "stats" }' }, (pkg) => {
			pkg.workspaces = ["stats"];
		});
		assert.ok(
			(await check(t, workspace)).includes(
				'error stats/package.json: "type": "module" is missing: plugins ship as ES modules',
			),
		);
		const { "package.json": __, ...bare } = plugin();
		assert.ok(
			(await check(t, bare)).includes(
				'error .: no package.json at or above the plugin: add one ("type": "module", @earendil-works/pi-roam as a peer)',
			),
		);
	});
});
