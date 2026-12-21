// The config bases Pi Roam ships for plugin repositories (`config/`, exported as
// `@earendil-works/pi-roam/tsconfig.plugin.json` and `@earendil-works/pi-roam/biome.plugin.json`) hold Pi Roam's own
// rules: each compiler option the tsconfig base sets is Pi Roam's effective one (`tsc --showConfig`), and the Biome
// base's formatter and linter are `apps/roam/biome.json`'s (Pi Roam keeps its own file: its WASM fallback,
// `scripts/biome-check.mjs`, reads no `extends`). A scratch repository outside the checkout, `@earendil-works/pi-roam`
// linked into its `node_modules`, extends both by the package's name as a plugin repository does: TypeScript and Biome
// resolve them through `exports`, and both apply. The tools and the Node a scaffolded repository pins
// (`src/plugin-kit/pins.ts`) are Pi Roam's own.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { NODE_ENGINE, TOOL_PINS } from "../src/plugin-kit/pins.ts";
import { RunsStored } from "../src/things/tables.ts";

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The checkout's root, whose `node_modules` holds TypeScript, Biome and Node's types. */
const REPO = join(APP, "..", "..");

/** A child's exit code and output. */
type Ran = { readonly code: number; readonly output: string };

/** Runs the checkout's `tool` (`tsc`, `biome`) with `args` in `cwd`, under a hard timeout. */
function run(tool: string, args: readonly string[], cwd: string): Promise<Ran> {
	return new Promise((done) => {
		execFile(join(REPO, "node_modules", ".bin", tool), args, { cwd, timeout: 120_000 }, (error, stdout, stderr) => {
			done({ code: error === null ? 0 : typeof error.code === "number" ? error.code : -1, output: stdout + stderr });
		});
	});
}

/** The compiler options `tsc --showConfig` reports for the project `config` (a tsconfig file). */
async function shownOptions(config: string): Promise<Record<string, unknown>> {
	const shown = await run("tsc", ["--showConfig", "-p", config], APP);
	assert.equal(shown.code, 0, shown.output);
	return (JSON.parse(shown.output) as { compilerOptions: Record<string, unknown> }).compilerOptions;
}

/** The JSON file `path` of `apps/roam`. */
async function json(path: string): Promise<Record<string, unknown>> {
	return JSON.parse(await readFile(join(APP, path), "utf8")) as Record<string, unknown>;
}

describe("the shipped config bases", () => {
	it("the tsconfig base sets Pi Roam's own compiler options, and the stylesheet modules' types", async () => {
		const base = await shownOptions("config/tsconfig.plugin.json");
		const own = await shownOptions("tsconfig.json");
		for (const [option, value] of Object.entries(base)) assert.deepEqual(value, own[option], option);
		assert.deepEqual((await json("config/tsconfig.plugin.json")).files, ["../src/api/v1/web/css.d.ts"]);
		assert.equal(base.customConditions, undefined, "types come from Pi Roam's dist, never its sources");
	});

	it("the Biome base is Pi Roam's formatter and linter", async () => {
		const own = await json("biome.json");
		const base = await json("config/biome.plugin.json");
		assert.deepEqual(base, { $schema: own.$schema, formatter: own.formatter, linter: own.linter });
	});

	it("a repository outside the checkout extends both by the package's name: TypeScript and Biome apply them", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-plugin-kit-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		await mkdir(join(root, "node_modules", "@earendil-works"), { recursive: true });
		await mkdir(join(root, "node_modules", "@types"));
		await symlink(APP, join(root, "node_modules", "@earendil-works", "pi-roam"));
		await symlink(join(REPO, "node_modules", "@types", "node"), join(root, "node_modules", "@types", "node"));
		await symlink(join(REPO, "node_modules", "undici-types"), join(root, "node_modules", "undici-types"));
		await writeFile(join(root, "package.json"), '{ "name": "acme-kit", "type": "module" }\n');
		await writeFile(
			join(root, "tsconfig.json"),
			'{ "extends": "@earendil-works/pi-roam/tsconfig.plugin.json", "include": ["*.ts"] }\n',
		);
		await writeFile(
			join(root, "biome.json"),
			'{ "root": true, "extends": ["@earendil-works/pi-roam/biome.plugin.json"] }\n',
		);
		// 100 columns: Pi Roam's line width keeps it on one line, Biome's default (80) would break it.
		const line = `export const kept = ["${"a".repeat(36)}", "${"b".repeat(35)}"];`;
		assert.equal(line.length, 100);
		await writeFile(join(root, "kept.ts"), `${line}\n`);
		await writeFile(join(root, "wrong.ts"), 'export const count: number = "one";\n');

		const checked = await run("tsc", ["-p", ".", "--listFiles"], root);
		assert.notEqual(checked.code, 0);
		assert.match(checked.output, /wrong\.ts\(1,14\): error TS2322/);
		assert.match(
			checked.output,
			/src\/api\/v1\/web\/css\.d\.ts/,
			"the base's files stay under the repository's include",
		);
		assert.doesNotMatch(checked.output, /kept\.ts\(/);

		const formatted = await run("biome", ["check", "kept.ts", "wrong.ts"], root);
		assert.equal(formatted.code, 0, formatted.output);
		await writeFile(join(root, "kept.ts"), `${line.replace("export const", "export  const")}\n`);
		const unformatted = await run("biome", ["check", "kept.ts"], root);
		assert.notEqual(unformatted.code, 0);
		assert.match(unformatted.output, /kept\.ts format/);
	});

	it("the scaffold's pins are the tools and the Node Pi Roam is checked and tested with", async () => {
		const root = JSON.parse(await readFile(join(REPO, "package.json"), "utf8")) as Record<
			string,
			Record<string, string>
		>;
		const own = JSON.parse(await readFile(join(APP, "package.json"), "utf8")) as Record<
			string,
			Record<string, string>
		>;
		const pinned = { ...root.devDependencies, ...own.devDependencies };
		for (const [name, pin] of Object.entries(TOOL_PINS)) assert.equal(pin, pinned[name], name);
		assert.equal(NODE_ENGINE, own.engines!.node);
	});

	// Astra's final review, must 8: what the guide tells an author to write is what the hooks take.
	it("the guide's policy example is a value of what a kind's runs are; the recipes say to rename the manifest too", async () => {
		const guide = await readFile(join(APP, "docs", "writing-plugins.md"), "utf8");
		const answer = /`runsOf` answers `([^`]+)`/.exec(guide)?.[1];
		assert.equal(answer, '{ kind: "url", url: thing.url }');
		const value = JSON.parse(
			answer!.replace(/(\w+):/g, '"$1":').replace("thing.url", '"https://hooks.acme.internal/"'),
		);
		assert.equal(checkValue(RunsStored, value), undefined);
		const recipes = (await readFile(join(APP, "docs", "recipes.md"), "utf8")).split("---")[0]!;
		assert.match(recipes, /rename it in `plugin\(\.\.\.\)` and in `plugin\.json`'s `name` alike/);
	});
});
