// p4's public API holds its boundaries (target §2, "Entry points"): the base's entry points (`/v1`, `/v1/server`,
// `/v1/worker`, `/v1/web`) export the base's own names and packages, never a plugin's file; a built-in plugin's
// production code reaches another plugin and the base only through `@earendil-works/p4/v1*` (another plugin's API is its
// contract files, `/v1/<plugin>` and `/v1/<facet>/<plugin>`), never by a relative path out of its own folder; the base's
// code imports no plugin (`/v1/testing`'s helpers excepted: tests never reload); `package.json` maps the four contract
// patterns and no plugin's folder takes a facet's name; contract files are `.ts`. A test imports its own plugin's files
// (the base's tests: `src/`), `/v1*` and the shared helpers under `test/`; the imports past that it still makes are
// pinned (`api-surface-tests.json`, by file and target) until `/v1/testing` offers what they need: the list may only
// shrink, and an entry no test makes any more goes from it.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** This checkout's `apps/p4`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The base's entry points for plugins (`/v1/testing` may reach into plugins: tests never reload). */
const ENTRIES = ["index", "server", "worker", "web"].map((name) => `src/api/v1/${name}.ts`);

/** The base's files `/v1/testing` serves that run built-in plugins' code in a test's process. */
const TESTING_ONLY = new Set(["src/api/v1/testing.ts", "src/api/v1/test-harness.ts"]);

/** Every `.ts` and `.tsx` file under `dir` (relative to `apps/p4`), `node_modules` and `dist` left out. */
function sources(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(join(APP, dir), { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules" && entry.name !== "dist") out.push(...sources(path));
		} else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(path);
	}
	return out;
}

/** Whether `path` (relative to `apps/p4`) is test code: under a `test/` folder, a `.test.ts`, the spec's fixture. */
function isTest(path: string): boolean {
	return /(^|\/)test\//.test(path) || /\.test\.tsx?$/.test(path) || /(^|\/)spec\/fixture\//.test(path);
}

/** `text` without its comments, strings and template literals kept whole (an import written in a comment is none). */
function withoutComments(text: string): string {
	let out = "";
	let i = 0;
	while (i < text.length) {
		const c = text[i]!;
		const next = text[i + 1];
		if (c === "/" && next === "/") {
			while (i < text.length && text[i] !== "\n") i++;
		} else if (c === "/" && next === "*") {
			const end = text.indexOf("*/", i + 2);
			i = end === -1 ? text.length : end + 2;
		} else if (c === '"' || c === "'" || c === "`") {
			const start = i++;
			while (i < text.length && text[i] !== c) i += text[i] === "\\" ? 2 : 1;
			out += text.slice(start, ++i);
		} else {
			out += c;
			i++;
		}
	}
	return out;
}

/** The module specifiers `text` imports or re-exports from (static, side-effect and dynamic imports). */
function specifiers(text: string): string[] {
	const code = withoutComments(text);
	const found: string[] = [];
	for (const match of code.matchAll(/\b(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']/g)) found.push(match[1]!);
	for (const match of code.matchAll(/\bimport\s*["']([^"']+)["']/g)) found.push(match[1]!);
	for (const match of code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) found.push(match[1]!);
	return found;
}

/** The files `file` (relative to `apps/p4`) reaches by relative path, relative to `apps/p4`. */
function relativeTargets(file: string): string[] {
	return specifiers(readFileSync(join(APP, file), "utf8"))
		.filter((spec) => spec.startsWith("."))
		.map((spec) => relative(APP, resolve(APP, dirname(file), spec)));
}

/** The tests' imports past their own plugin, `/v1*` and `test/`, as `<file> -> <target>`: may only shrink. */
const PINNED: readonly string[] = JSON.parse(readFileSync(join(APP, "test/api-surface-tests.json"), "utf8"));

/** The plugin folder `path` (relative to `apps/p4`) is in, or `undefined` outside `plugins/`. */
function pluginOf(path: string): string | undefined {
	return path.match(/^plugins\/([^/]+)\//)?.[1];
}

describe("p4's public API", () => {
	it("the base's entry points export the base's own files and packages, never a plugin's file", () => {
		const outside = ENTRIES.flatMap((entry) =>
			relativeTargets(entry)
				.filter((target) => !target.startsWith("src/"))
				.map((target) => `${entry} -> ${target}`),
		);
		assert.deepEqual(outside, []);
	});

	it("a plugin's production code reaches another plugin and the base only through /v1*", () => {
		const crossings = sources("plugins")
			.filter((file) => !isTest(file) && pluginOf(file) !== undefined)
			.flatMap((file) =>
				relativeTargets(file)
					.filter((target) => pluginOf(target) !== pluginOf(file))
					.map((target) => `${file} -> ${target}`),
			);
		assert.deepEqual(crossings, []);
	});

	it("the base's code imports no plugin, but for /v1/testing's helpers", () => {
		const crossings = sources("src")
			.filter((file) => !TESTING_ONLY.has(file))
			.flatMap((file) =>
				relativeTargets(file)
					.filter((target) => target.startsWith("plugins/"))
					.map((target) => `${file} -> ${target}`),
			);
		assert.deepEqual(crossings, []);
	});

	it("a test imports past its own plugin, /v1* and test/ only where the pinned list says, which only shrinks", () => {
		const tests = [...sources("plugins"), ...sources("test")].filter(isTest);
		const crossings = tests.flatMap((file) => {
			const own = pluginOf(file);
			return relativeTargets(file)
				.filter((target) =>
					own === undefined
						? target.startsWith("plugins/")
						: pluginOf(target) !== own && !target.startsWith("test/"),
				)
				.map((target) => `${file} -> ${target}`);
		});
		const made = new Set(crossings);
		assert.deepEqual(
			crossings.filter((crossing) => !PINNED.includes(crossing)),
			[],
			"a test's new import past its own plugin: use /v1* or a shared test/ helper",
		);
		assert.deepEqual(
			PINNED.filter((crossing) => !made.has(crossing)),
			[],
			"pinned imports no test makes any more: take them off the list",
		);
	});

	it("package.json maps the four contract patterns, and no plugin's folder takes a facet's name", () => {
		const exports = JSON.parse(readFileSync(join(APP, "package.json"), "utf8")).exports as Record<
			string,
			{ readonly source: string }
		>;
		assert.deepEqual(
			["./v1/*", "./v1/server/*", "./v1/worker/*", "./v1/web/*"].map((pattern) => exports[pattern]?.source),
			[
				"./plugins/*/contract.ts",
				"./plugins/*/contract.server.ts",
				"./plugins/*/contract.worker.ts",
				"./plugins/*/contract.web.ts",
			],
		);
		// `/v1/web` is the base's entry: a plugin named `web` would be shadowed by it, and so for each facet and testing.
		for (const name of ["server", "worker", "web", "testing"]) {
			assert.equal(existsSync(join(APP, "plugins", name)), false, `plugins/${name}`);
		}
	});

	it("contract files are .ts", () => {
		const plugins = readdirSync(join(APP, "plugins")).filter((name) =>
			statSync(join(APP, "plugins", name)).isDirectory(),
		);
		const tsx = plugins.flatMap((name) =>
			readdirSync(join(APP, "plugins", name)).filter((file) => /^contract(\.[a-z]+)?\.tsx$/.test(file)),
		);
		assert.deepEqual(tsx, []);
	});
});
