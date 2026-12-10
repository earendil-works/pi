// Tests of base bundles' resolution (p3 step 0a): packages resolve with the given conditions (a source checkout's
// source, not its `dist/`), by default the server process's (`--conditions`/`-C` of its flags and of a quoted
// `NODE_OPTIONS`), through a given tsconfig's `paths` (none read otherwise), a browser build keeping its `module`
// condition and `browser` field, every file read recorded with its bytes' hash, the fonts and images its stylesheet
// names collected as assets; a page's literal `import()` a lazy chunk (its shared modules in a chunk the script
// preloads, its inputs recorded), a computed one refused, a terminal's base one script.

import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { buildBase, processConditions } from "../../../src/node/surfaces/bundle.ts";
import { tempDir } from "../app/support.ts";

/** A directory with `files` and the workspace packages under `workspace/` linked into its `node_modules`. */
async function project(files: Readonly<Record<string, string>>, linked: readonly string[] = []): Promise<string> {
	const dir = await tempDir();
	for (const [name, text] of Object.entries(files)) {
		await mkdir(join(dir, name, ".."), { recursive: true });
		await writeFile(join(dir, name), text);
	}
	await mkdir(join(dir, "node_modules"), { recursive: true });
	for (const name of linked) await symlink(join(dir, "workspace", name), join(dir, "node_modules", name), "dir");
	return dir;
}

/** A workspace package `chordish` exporting its source under the `source` condition and its build otherwise. */
const CHORDISH = {
	"workspace/chordish/package.json": JSON.stringify({
		name: "chordish",
		type: "module",
		exports: { ".": { source: "./src/index.ts", default: "./dist/index.js" } },
	}),
	"workspace/chordish/src/index.ts": 'export const from: string = "source";\n',
	"workspace/chordish/dist/index.js": 'export const from = "dist";\n',
	"main.ts": 'import { from } from "chordish";\nconsole.log(from);\n',
};

/** The bundle's script text. */
function scriptOf(bundle: Awaited<ReturnType<typeof buildBase>>): string {
	return new TextDecoder().decode(bundle.files.get(bundle.script)!.bytes);
}

describe("conditions", () => {
	const nodeOptions = process.env.NODE_OPTIONS;

	afterEach(() => {
		if (nodeOptions === undefined) delete process.env.NODE_OPTIONS;
		else process.env.NODE_OPTIONS = nodeOptions;
	});

	it("resolves with the given conditions: the source as input, not dist/, each with its bytes' hash", async () => {
		const dir = await project(CHORDISH, ["chordish"]);
		for (const platform of ["browser", "sandbox"] as const) {
			const bundle = await buildBase(join(dir, "main.ts"), platform, "/p/", { conditions: ["source"] }, context);
			const source = join(dir, "workspace", "chordish", "src", "index.ts");
			expect([...bundle.inputs.keys()].sort()).toEqual([join(dir, "main.ts"), source].sort());
			expect(bundle.inputs.get(source)).toBe(contentHash(await readFile(source)));
			expect(scriptOf(bundle)).toContain('"source"');
		}
		const plain = await buildBase(join(dir, "main.ts"), "browser", "/p/", { conditions: [] }, context);
		expect([...plain.inputs.keys()]).toContain(join(dir, "workspace", "chordish", "dist", "index.js"));
	});

	it("resolves through a given tsconfig's paths, a package exporting only an unbuilt dist/; else ignores tsconfigs", async () => {
		const dir = await project(
			{
				"workspace/aiish/package.json": JSON.stringify({
					name: "aiish",
					type: "module",
					exports: { "./utils/*": { import: "./dist/utils/*.js" } },
				}),
				"workspace/aiish/src/utils/estimate.ts": 'export const from: string = "paths";\n',
				"tsconfig.json": JSON.stringify({
					compilerOptions: { paths: { "aiish/*": ["./workspace/aiish/src/*.ts"] } },
				}),
				"main.ts": 'import { from } from "aiish/utils/estimate";\nconsole.log(from);\n',
			},
			["aiish"],
		);
		const source = join(dir, "workspace", "aiish", "src", "utils", "estimate.ts");
		const bundle = await buildBase(
			join(dir, "main.ts"),
			"browser",
			"/p/",
			{ tsconfig: join(dir, "tsconfig.json") },
			context,
		);
		expect([...bundle.inputs.keys()].sort()).toEqual([join(dir, "main.ts"), source].sort());
		expect(scriptOf(bundle)).toContain('"paths"');
		await expect(buildBase(join(dir, "main.ts"), "browser", "/p/", { conditions: [] }, context)).rejects.toThrow(
			'Could not resolve "aiish/utils/estimate"',
		);
	});

	it("takes the server process's conditions by default: its flags and a quoted NODE_OPTIONS", async () => {
		expect(
			processConditions(
				["--no-warnings", "--conditions=source", "-C", "edge"],
				'--max-old-space-size=100 --conditions="dev ish" -C "a\\"b" -C=c',
			),
		).toEqual(["dev ish", 'a"b', "c", "source", "edge"]);
		expect(processConditions([], undefined)).toEqual([]);
		const dir = await project(CHORDISH, ["chordish"]);
		process.env.NODE_OPTIONS = '--conditions "source"';
		const bundle = await buildBase(join(dir, "main.ts"), "browser", "/p/", {}, context);
		expect(scriptOf(bundle)).toContain('"source"');
	});

	it("keeps a browser build's module condition and browser field with custom conditions", async () => {
		const dir = await project(
			{
				"workspace/dual/package.json": JSON.stringify({
					name: "dual",
					exports: { ".": { module: "./esm.js", default: "./cjs.js" } },
				}),
				"workspace/dual/esm.js": 'export const dual = "module";\n',
				"workspace/dual/cjs.js": 'exports.dual = "default";\n',
				"workspace/fielded/package.json": JSON.stringify({
					name: "fielded",
					main: "./node.js",
					browser: { "./node.js": "./browser.js" },
				}),
				"workspace/fielded/node.js": 'exports.fielded = "node";\n',
				"workspace/fielded/browser.js": 'exports.fielded = "browser";\n',
				"main.ts":
					'import { dual } from "dual";\nimport { fielded } from "fielded";\nconsole.log(dual, fielded);\n',
			},
			["dual", "fielded"],
		);
		const script = scriptOf(
			await buildBase(join(dir, "main.ts"), "browser", "/p/", { conditions: ["source"] }, context),
		);
		expect(script).toContain('"module"');
		expect(script).toContain('"browser"');
		expect(script).not.toContain('"node"');
	});
});

describe("assets", () => {
	it("collects the fonts and images the base's stylesheet names as files under assets/, named by their content", async () => {
		const dir = await project({
			"main.ts": 'import "./style.css";\nglobalThis.started = true;\n',
			"style.css":
				'@font-face { font-family: Body; src: url("./body.woff2"); }\n.logo { background: url("./logo.png"); }\n',
			"body.woff2": "font bytes",
			"logo.png": "png bytes",
		});
		const base = await buildBase(join(dir, "main.ts"), "browser", "/_chord/web/", { conditions: [] }, context);
		const assets = [...base.files.keys()].filter((path) => path.startsWith("/_chord/web/assets/")).sort();
		expect(assets).toEqual([
			expect.stringMatching(/^\/_chord\/web\/assets\/body-[A-Z0-9]+\.woff2$/),
			expect.stringMatching(/^\/_chord\/web\/assets\/logo-[A-Z0-9]+\.png$/),
		]);
		const css = new TextDecoder().decode(base.files.get(base.style!)!.bytes);
		for (const path of assets) expect(css).toContain(path);
		expect(base.files.get(assets[0]!)!.mime).toBe("font/woff2");
	});
});

describe("lazy chunks", () => {
	/** A page entry loading `lazy.ts` at the first call, both importing `shared.ts`; `lazy.ts` imports a stylesheet. */
	const LAZY = {
		"main.ts":
			'import { shared } from "./shared.ts";\nglobalThis.shared = shared;\nglobalThis.load = () => import("./lazy.ts");\n',
		"lazy.ts": 'import "./lazy.css";\nimport { shared } from "./shared.ts";\nexport const lazy = shared;\n',
		"shared.ts": "export const shared = { made: Math.random() };\n",
		"lazy.css": ".lazy { color: red; }\n",
	};

	it("builds a literal import() as a chunk under lazy/, its shared modules in a chunk the script preloads", async () => {
		const dir = await project(LAZY);
		const base = await buildBase(join(dir, "main.ts"), "browser", "/_chord/web/", { conditions: [] }, context);
		const chunks = [...base.files.keys()].filter((path) => path.startsWith("/_chord/web/lazy/")).sort();
		// The lazy module's chunk and the shared one, each named by its content; no stylesheet of a chunk's own.
		expect(chunks).toEqual([
			expect.stringMatching(/^\/_chord\/web\/lazy\/chunk\.[A-Z0-9]+\.js$/),
			expect.stringMatching(/^\/_chord\/web\/lazy\/lazy\.[A-Z0-9]+\.js$/),
		]);
		const [shared, lazy] = chunks as [string, string];
		expect(base.preload).toEqual([shared]);
		const script = scriptOf(base);
		expect(script).toContain(`import("${lazy}")`);
		expect(script).toContain(`from"${shared}"`);
		expect(new TextDecoder().decode(base.files.get(lazy)!.bytes)).toContain(`from"${shared}"`);
		// The shared module is in the shared chunk only: one instance for the script and the chunk.
		expect(script).not.toContain("Math.random");
		expect(base.files.get(lazy)!.mime).toBe("text/javascript; charset=utf-8");
		// The chunk's stylesheet is in the base's, which the page loads.
		expect(new TextDecoder().decode(base.files.get(base.style!)!.bytes)).toContain(".lazy");
		// Every file the chunks were built from is an input: an edit of any outdates the base.
		for (const file of ["main.ts", "lazy.ts", "shared.ts", "lazy.css"])
			expect(base.inputs.get(join(dir, file))).toBe(contentHash(await readFile(join(dir, file))));
	});

	it("refuses a computed import(), naming its file and line", async () => {
		const dir = await project({ "main.ts": 'const name = "./x.ts";\nglobalThis.load = () => import(name);\n' });
		const built = buildBase(join(dir, "main.ts"), "browser", "/_chord/web/", { conditions: [] }, context);
		await expect(built).rejects.toMatchObject({
			errors: [
				expect.objectContaining({
					id: "unsupported-dynamic-import",
					location: expect.objectContaining({ file: expect.stringContaining("main.ts"), line: 2 }),
				}),
			],
		});
	});

	it("keeps a terminal's base one CommonJS script, its lazy import inlined", async () => {
		const dir = await project(LAZY);
		const base = await buildBase(join(dir, "main.ts"), "sandbox", "/_chord/tui/", { conditions: [] }, context);
		expect([...base.files.keys()].filter((path) => path.includes("/lazy/"))).toEqual([]);
		expect(base.preload).toEqual([]);
		expect(scriptOf(base)).not.toContain("import(");
	});
});
