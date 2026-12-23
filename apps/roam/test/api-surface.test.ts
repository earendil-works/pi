// Pi Roam's public API holds its boundaries (target §2, "Entry points"): the base's entry points (`/v1`, `/v1/server`,
// `/v1/worker`, `/v1/web`) export the base's own names and packages, never a plugin's file; a built-in plugin's
// production code reaches another plugin and the base only through `@earendil-works/pi-roam/v1*` (another plugin's API is
// its contract files, `/v1/<plugin>` and `/v1/<facet>/<plugin>`), never by a relative path out of its own folder; the
// base's code imports no plugin and no plugin file is in its static graph (the files only `/v1/testing` and
// `/v1/testing/page` reach excepted: tests never reload); `package.json` maps the four contract patterns and no
// plugin's folder takes a facet's name; contract files are `.ts`, a facet's holding only that facet's part. The API's
// files beside its eight entry files sit in folders by the host that loads them (`shared/`, `server/`, `worker/`,
// `web/`, `testing/`): a host's folder is reached from no other host's start nor `/v1` (but through an entry point a
// start loads only for its names: the server's `/v1/worker`), and it and `shared/` import no other host's folder or
// entry point. An import counts by a relative path and by the base's own package name (resolved
// through its exports), types included. A plugin's test imports its own plugin's files, `/v1*` (`/v1/testing` included)
// and the shared helpers under `test/`; a test under `test/` (the base's, and those helpers) imports no plugin's file.
// A test plugin (`test/plugins/<name>/`, bundled as a plugin is) reaches nothing the base's entry points reach by path,
// through a shared helper neither: it would bundle a second instance of a module every plugin shares through `/v1*`. A
// page component (a `.tsx` file, a `contract.web.ts`) neither imports nor calls `withTicks`: its rights are its hold's
// `held.can`. No file a plugin's page facet reaches names `BACKGROUND_CONTEXT`: page code calls through `useAction`.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseAst } from "rolldown/parseAst";

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The base's entry points for plugins (`/v1/testing` may reach into plugins: tests never reload). */
const ENTRIES = ["index", "server", "worker", "web", "web-kit"].map((name) => `src/api/v1/${name}.ts`);

/** Where the base's code starts: its entry points, each process's entry, the page's entry. */
const PRODUCTION = [
	...ENTRIES,
	...["bin", "server", "worker", "supervisor", "codemode-worker", "minimum-node"].map((name) => `src/${name}.ts`),
	"src/web/page.tsx",
];

/** Pi Roam's package name: its own imports by it resolve through `package.json`'s exports. */
const PACKAGE = "@earendil-works/pi-roam";

/** `package.json`'s exports of modules, each subpath (or pattern) to its source file (the config bases are files). */
const EXPORTS: Readonly<Record<string, { readonly source: string }>> = Object.fromEntries(
	Object.entries(
		JSON.parse(readFileSync(join(APP, "package.json"), "utf8")).exports as Record<
			string,
			string | { readonly source: string }
		>,
	).filter((entry): entry is [string, { readonly source: string }] => typeof entry[1] === "object"),
);

/** Every `.ts`, `.tsx` and `.d.ts` file under `dir` (relative to `apps/roam`), `node_modules` and `dist` left out. */
function sources(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(join(APP, dir), { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules" && entry.name !== "dist") out.push(...sources(path));
		} else if (/\.tsx?$/.test(entry.name)) out.push(path);
	}
	return out;
}

/** Whether `path` (relative to `apps/roam`) is test code: under a `test/` folder, a `.test.ts`, the spec's fixture. */
function isTest(path: string): boolean {
	return /(^|\/)test\//.test(path) || /\.test\.tsx?$/.test(path) || /(^|\/)spec\/fixture\//.test(path);
}

/** A module `text` names: its specifier, and whether it re-exports from it (`export … from`). */
type ModuleRef = { readonly specifier: string; readonly reexport: boolean };

/**
 * The modules `text` (the source of `name`, a `.ts`, `.tsx` or `.d.ts` file) names, read from its syntax tree: static
 * imports and re-exports (`import type` and `export type` among them), dynamic imports whose argument is a literal (a
 * string, or a template with no substitutions), `import("…")` types and `import x = require("…")`. Text that merely
 * spells an import (a comment, a string, a fixture's source) names none.
 */
function moduleRefs(text: string, name: string): ModuleRef[] {
	const found: ModuleRef[] = [];
	const literal = (node: unknown): string | undefined => {
		const value = node as {
			type?: string;
			value?: unknown;
			expressions?: unknown[];
			quasis?: { value: { cooked: string } }[];
		};
		if (value?.type === "Literal" && typeof value.value === "string") return value.value;
		if (value?.type === "TemplateLiteral" && value.expressions?.length === 0) return value.quasis?.[0]?.value.cooked;
		return undefined;
	};
	const visit = (node: unknown): void => {
		if (Array.isArray(node)) {
			for (const child of node) visit(child);
			return;
		}
		if (node === null || typeof node !== "object") return;
		const each = node as { type?: string; source?: unknown; expression?: unknown };
		const reexport = each.type === "ExportNamedDeclaration" || each.type === "ExportAllDeclaration";
		if (
			reexport ||
			each.type === "ImportDeclaration" ||
			each.type === "ImportExpression" ||
			each.type === "TSImportType"
		) {
			const specifier = literal(each.source);
			if (specifier !== undefined) found.push({ specifier, reexport });
		} else if (each.type === "TSExternalModuleReference") {
			const specifier = literal(each.expression);
			if (specifier !== undefined) found.push({ specifier, reexport: false });
		}
		for (const value of Object.values(node)) if (typeof value === "object") visit(value);
	};
	visit(parseAst(text, { lang: name.endsWith(".tsx") ? "tsx" : "ts" }, name));
	return found;
}

/** Whether `text` (the source of `name`) imports `withTicks` or calls it (by its name or as a member), from its syntax tree. */
function namesWithTicks(text: string, name: string): boolean {
	let found = false;
	const isWithTicks = (node: unknown): boolean => {
		const value = node as { type?: string; name?: unknown; property?: unknown };
		if (value?.type === "Identifier") return value.name === "withTicks";
		return value?.type === "MemberExpression" && isWithTicks(value.property);
	};
	const visit = (node: unknown): void => {
		if (found || node === null || typeof node !== "object") return;
		if (Array.isArray(node)) {
			for (const child of node) visit(child);
			return;
		}
		const each = node as { type?: string; imported?: unknown; callee?: unknown };
		if (each.type === "ImportSpecifier" && isWithTicks(each.imported)) found = true;
		else if (each.type === "CallExpression" && isWithTicks(each.callee)) found = true;
		for (const value of Object.values(node)) if (typeof value === "object") visit(value);
	};
	visit(parseAst(text, { lang: name.endsWith(".tsx") ? "tsx" : "ts" }, name));
	return found;
}

/**
 * Whether `text` (the source of `name`) names `BACKGROUND_CONTEXT` anywhere in its code (an import, a use, a member of
 * a namespace), from its syntax tree: a comment or a string spelling it names nothing.
 */
function namesBackgroundContext(text: string, name: string): boolean {
	let found = false;
	const visit = (node: unknown): void => {
		if (found || node === null || typeof node !== "object") return;
		if (Array.isArray(node)) {
			for (const child of node) visit(child);
			return;
		}
		const each = node as { type?: string; name?: unknown };
		if (each.type === "Identifier" && each.name === "BACKGROUND_CONTEXT") found = true;
		for (const value of Object.values(node)) if (typeof value === "object") visit(value);
	};
	visit(parseAst(text, { lang: name.endsWith(".tsx") ? "tsx" : "ts" }, name));
	return found;
}

/**
 * The files of a plugin's page facet naming `BACKGROUND_CONTEXT`: those `web.tsx` and `contract.web.ts` in `folder`
 * reach by relative import, tests aside, each read through `read` (a file's source, `undefined` where none is).
 */
function pagesNamingBackground(folder: string, read: (file: string) => string | undefined): string[] {
	const reached = new Set<string>();
	const queue = ["web.tsx", "contract.web.ts"].map((root) => join(folder, root));
	const named: string[] = [];
	for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
		if (reached.has(file) || isTest(file)) continue;
		reached.add(file);
		const text = read(file);
		if (text === undefined) continue;
		if (namesBackgroundContext(text, file)) named.push(file);
		for (const spec of specifiers(text, file))
			if (spec.startsWith(".") && /\.tsx?$/.test(spec)) queue.push(join(dirname(file), spec));
	}
	return named.sort();
}

/** The module specifiers `text` (the source of `name`) imports or re-exports from (see `moduleRefs`). */
function specifiers(text: string, name = "test.ts"): string[] {
	return moduleRefs(text, name).map(({ specifier }) => specifier);
}

/** Each file's specifiers, read once per run (the cases walk the same files again and again). */
const SPECIFIERS = new Map<string, readonly string[]>();

/** The module specifiers of `file` (relative to `apps/roam`). */
function specifiersOf(file: string): readonly string[] {
	let found = SPECIFIERS.get(file);
	if (found === undefined) {
		found = specifiers(readFileSync(join(APP, file), "utf8"), file);
		SPECIFIERS.set(file, found);
	}
	return found;
}

/** The files `file` (relative to `apps/roam`) reaches by relative path, relative to `apps/roam`. */
function relativeTargets(file: string): string[] {
	return specifiersOf(file)
		.filter((spec) => spec.startsWith("."))
		.map((spec) => relative(APP, resolve(APP, dirname(file), spec)));
}

/**
 * The source file an import of Pi Roam's own package names (`@earendil-works/pi-roam/v1/markdown-documents`), else
 * `undefined`.
 */
function ownPackageTarget(spec: string): string | undefined {
	if (spec !== PACKAGE && !spec.startsWith(`${PACKAGE}/`)) return undefined;
	const subpath = `.${spec.slice(PACKAGE.length)}`;
	const exact = EXPORTS[subpath];
	if (exact !== undefined) return exact.source.slice(2);
	for (const [pattern, { source }] of Object.entries(EXPORTS)) {
		const [before, after] = pattern.split("*") as [string, string | undefined];
		if (after === undefined || !subpath.startsWith(before) || !subpath.endsWith(after)) continue;
		// One folder's name: `./v1/server/markdown-documents` is the `./v1/server/*` pattern's, not `./v1/*`'s.
		const name = subpath.slice(before.length, subpath.length - after.length);
		if (!name.includes("/")) return source.slice(2).replace("*", name);
	}
	return undefined;
}

/** The files `file` reaches by relative path and by Pi Roam's own package name, relative to `apps/roam`. */
function targets(file: string): string[] {
	return [...relativeTargets(file), ...specifiersOf(file).flatMap((spec) => ownPackageTarget(spec) ?? [])];
}

/**
 * Every TypeScript file `roots` reach through `targets`, the roots included; `skipped` names imports not followed (a
 * file to the one target of it the walk leaves out).
 */
function reachable(roots: readonly string[], skipped: ReadonlyMap<string, string> = new Map()): Set<string> {
	const reached = new Set<string>();
	const queue = [...roots];
	for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
		if (reached.has(file)) continue;
		reached.add(file);
		for (const target of targets(file))
			if (/\.tsx?$/.test(target) && !reached.has(target) && skipped.get(file) !== target) queue.push(target);
	}
	return reached;
}

/** The base's static graph: every file its production code reaches. */
const BASE_GRAPH = reachable(PRODUCTION);

/** What the base's entry points reach: one instance per host, which every plugin shares through `/v1*`. */
const SHARED = reachable(ENTRIES);

/** Every file `roots` reach by relative path (what a bundle of them takes in), the roots included. */
function reachableByPath(roots: readonly string[]): Set<string> {
	const reached = new Set<string>();
	const queue = [...roots];
	for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
		if (reached.has(file)) continue;
		reached.add(file);
		for (const target of relativeTargets(file))
			if (/\.tsx?$/.test(target) && !reached.has(target)) queue.push(target);
	}
	return reached;
}

/**
 * The base's files only `/v1/testing` and `/v1/testing/page` reach (their helpers, which run built-in plugins' code in
 * a test's process): what `testing.ts` and `testing-page.ts` import, and the test plugins they name by their folders
 * (`TEST_MODEL_PROVIDER`, `TEST_PLACES`).
 */
const TESTING_ONLY = new Set(
	[...reachable(["src/api/v1/testing.ts", "src/api/v1/testing-page.ts", ...sources("src/api/v1/testing")])].filter(
		(file) => file.startsWith("src/") && !BASE_GRAPH.has(file),
	),
);

/**
 * The API's host folders (`src/api/v1/<host>/`: the files only that host loads), each with where its host starts: its
 * entry point and its process's or page's entry. A folder no file needs yet (`server/`) is absent.
 */
const HOSTS: Readonly<Record<string, readonly string[]>> = {
	server: ["src/api/v1/server.ts", "src/server.ts"],
	worker: ["src/api/v1/worker.ts", "src/worker.ts", "src/codemode-worker.ts"],
	web: ["src/api/v1/web.ts", "src/api/v1/web-kit.ts", "src/web/page.tsx"],
};

/**
 * A host's start importing another host's entry point only to read its names, never calling into it: the server loads
 * `/v1/worker` whole (`NAMED_MODULES` in `src/server.ts`), so its builds of the worker facets read the names from the
 * module instead of bundling it to read them (about 180 ms at the first worker start after each server start, for
 * about 8 MB loaded once). Each is a file to the entry point it imports so.
 */
const NAMES_ONLY: ReadonlyMap<string, string> = new Map([["src/server.ts", "src/api/v1/worker.ts"]]);

/** The files of the API's folder `name` (`src/api/v1/<name>/`), none while it is absent. */
function apiFolder(name: string): string[] {
	return existsSync(join(APP, "src/api/v1", name)) ? sources(`src/api/v1/${name}`) : [];
}

/**
 * The plugin folder `path` (relative to `apps/roam`) is in: a built-in's (`markdown-documents`) or a recipe's (`docs/recipes/rc-team`,
 * a plugin a third party copies); `undefined` outside them.
 */
function pluginOf(path: string): string | undefined {
	return path.match(/^plugins\/([^/]+)\//)?.[1] ?? path.match(/^(docs\/recipes\/[^/]+)\//)?.[1];
}

describe("Pi Roam's public API", () => {
	it("reads imports from the syntax tree: each import form counts, an import written in a string or template is none", () => {
		assert.deepEqual(specifiers('export type { PlaceRow } from "../../src/things/contract.server.ts";'), [
			"../../src/things/contract.server.ts",
		]);
		assert.deepEqual(
			specifiers(
				[
					'import type { A } from "./a.ts";',
					'const b = await import("./b.ts");',
					'import "./c.ts";',
					"export const readDocuments = () => import(`../../markdown-documents/contract.ts`);",
					'export * from "./d.ts";',
					'type E = typeof import("./e.ts");',
					'import f = require("./f.ts");',
				].join("\n"),
			).sort(),
			["../../markdown-documents/contract.ts", "./a.ts", "./b.ts", "./c.ts", "./d.ts", "./e.ts", "./f.ts"],
		);
		assert.deepEqual(
			specifiers(
				'export const source = `import { DocumentKind } from "../../markdown-documents/contract.ts";`;\n' +
					"const line = \"import { x } from '../x.ts'\";\n" +
					// biome-ignore lint/suspicious/noTemplateCurlyInString: a template's source, as text
					'const nested = `${`import y from "../y.ts"`} ${"from \'../z.ts\'"}`;\n' +
					"// import z from '../z.ts';",
			),
			[],
		);
		// A declaration file is scanned as any other.
		assert.ok(sources("src").some((file) => file.endsWith(".d.ts")));
	});

	it("the base's entry points export the base's own files and packages, never a plugin's file", () => {
		const outside = ENTRIES.flatMap((entry) =>
			targets(entry)
				.filter((target) => !target.startsWith("src/"))
				.map((target) => `${entry} -> ${target}`),
		);
		assert.deepEqual(outside, []);
	});

	it("the API's host folders: each reached from its own host only, importing no other host's file", () => {
		const loose = readdirSync(join(APP, "src/api/v1"), { withFileTypes: true })
			.filter((entry) => !entry.isDirectory())
			.map((entry) => entry.name);
		assert.deepEqual(loose.sort(), [
			"index.ts",
			"server.ts",
			"testing-component.ts",
			"testing-page.ts",
			"testing-register.ts",
			"testing.ts",
			"web-kit.ts",
			"web.ts",
			"worker.ts",
		]);
		// An exception that no longer imports is dropped, not kept as a hole in the rule.
		const stale = [...NAMES_ONLY]
			.filter(([file, entry]) => !targets(file).includes(entry))
			.map(([file, entry]) => `${file} no longer imports ${entry}`);
		const crossings = Object.keys(HOSTS).flatMap((host) => {
			const own = new Set(apiFolder(host));
			const others = Object.entries(HOSTS).flatMap(([name, starts]) => (name === host ? [] : starts));
			// `/v1` (`index.ts`) is every host's: it reaches no host's folder either.
			return ["src/api/v1/index.ts", ...others].flatMap((start) =>
				[...reachable([start], NAMES_ONLY)]
					.filter((file) => own.has(file))
					.map((file) => `${start} reaches ${file}`),
			);
		});
		const imports = ["shared", ...Object.keys(HOSTS)].flatMap((folder) =>
			apiFolder(folder).flatMap((file) =>
				relativeTargets(file)
					.filter((target) =>
						Object.keys(HOSTS).some(
							(host) =>
								host !== folder &&
								(target.startsWith(`src/api/v1/${host}/`) || target === `src/api/v1/${host}.ts`),
						),
					)
					.map((target) => `${file} -> ${target}`),
			),
		);
		assert.deepEqual([...stale, ...crossings, ...imports], []);
	});

	it("a plugin's production code reaches another plugin and the base only through /v1*", () => {
		const crossings = [...sources("plugins"), ...sources("docs/recipes")]
			.filter((file) => !isTest(file) && pluginOf(file) !== undefined)
			.flatMap((file) =>
				relativeTargets(file)
					.filter((target) => pluginOf(target) !== pluginOf(file))
					.map((target) => `${file} -> ${target}`),
			);
		assert.deepEqual(crossings, []);
	});

	it("external sign-ins in Auth and MCP do not import Providers", () => {
		const imports = [...sources("plugins/auth"), ...sources("plugins/mcp")]
			.filter((file) => !isTest(file))
			.flatMap((file) =>
				targets(file)
					.filter((target) => pluginOf(target) === "providers")
					.map((target) => `${file} -> ${target}`),
			);
		assert.deepEqual(imports, []);
	});

	it("the base's code imports no plugin, but for /v1/testing's helpers", () => {
		const crossings = sources("src")
			.filter((file) => !isTest(file) && !TESTING_ONLY.has(file))
			.flatMap((file) =>
				targets(file)
					.filter((target) => target.startsWith("plugins/"))
					.map((target) => `${file} -> ${target}`),
			);
		assert.deepEqual(crossings, []);
	});

	it("no plugin file is in the base's static graph; /v1/testing's helpers are outside it", () => {
		assert.deepEqual(
			[...BASE_GRAPH].filter((file) => !file.startsWith("src/")),
			[],
		);
		// The helpers that run built-in plugins' code: kept out of the base by what reaches them, not by a list.
		assert.ok(TESTING_ONLY.has("src/api/v1/testing.ts"));
		assert.ok(TESTING_ONLY.has("src/api/v1/testing/test-harness.ts"));
		assert.ok(TESTING_ONLY.has("src/api/v1/testing/page/page-stand-ins.ts"));
	});

	it("a plugin's test (a recipe's too) imports its own files, /v1* and test/; a test under test/ imports no plugin's file", () => {
		const tests = [...sources("plugins"), ...sources("docs/recipes"), ...sources("test")].filter(isTest);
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
		assert.deepEqual(
			crossings,
			[],
			"an import past a test's own plugin: use /v1*, /v1/testing or a shared test/ helper",
		);
	});

	it("a test plugin bundles no file the base's entry points share: it takes them through /v1*", () => {
		// A plugin is bundled with what it imports by path (through a shared test/ helper too): a module `/v1*` shares
		// would be a second instance in it, state and all (a page host no page binds).
		const folders = readdirSync(join(APP, "test/plugins"), { withFileTypes: true }).filter((entry) =>
			entry.isDirectory(),
		);
		// Each import into the shared code, where the bundle steps into it.
		const copies = folders.flatMap(({ name }) =>
			[...reachableByPath(sources(`test/plugins/${name}`))]
				.filter((file) => !SHARED.has(file))
				.flatMap((file) =>
					relativeTargets(file)
						.filter((target) => SHARED.has(target))
						.map((target) => `${file} -> ${target}`),
				),
		);
		assert.deepEqual(copies, [], "a test plugin's import of the base's shared code: take it from /v1*");
	});

	it("package.json maps the four contract patterns, and no plugin's folder takes a facet's name or the kit's", () => {
		assert.deepEqual(
			["./v1/*", "./v1/server/*", "./v1/worker/*", "./v1/web/*"].map((pattern) => EXPORTS[pattern]?.source),
			[
				"./plugins/*/contract.ts",
				"./plugins/*/contract.server.ts",
				"./plugins/*/contract.worker.ts",
				"./plugins/*/contract.web.ts",
			],
		);
		// `/v1/web` is the base's entry: a plugin named `web` would be shadowed by it, and so for each facet and
		// testing; `/v1/web/kit`, the page kit, takes `kit` under `/v1/web/`.
		for (const name of ["server", "worker", "web", "testing", "kit"]) {
			assert.equal(existsSync(join(APP, "plugins", name)), false, `plugins/${name}`);
		}
	});

	it("a facet's contract re-exports nothing of the plugin's shared contract: importers take those from /v1/<plugin>", () => {
		const facets = sources("plugins").filter((file) => /^plugins\/[^/]+\/contract\.[a-z]+\.ts$/.test(file));
		const reexporting = facets.filter((file) =>
			moduleRefs(readFileSync(join(APP, file), "utf8"), file).some(
				({ specifier, reexport }) => reexport && specifier === "./contract.ts",
			),
		);
		assert.deepEqual(reexporting, []);
	});

	it("a page component neither imports nor calls withTicks: it reads its rights from the hold's held.can", () => {
		// A component's rights are the hold's snapshot per grant (`held.can.<tick>`), new when the grant changes; a
		// reference narrowed with `withTicks` stays the same object, so a memo keeps the old rights. Page logic in plain
		// `.ts` files outside a contract (a drop's checks over a held reference) may still narrow.
		const pages = [...sources("src"), ...sources("plugins")].filter(
			(file) => !isTest(file) && (file.endsWith(".tsx") || /(^|\/)contract\.web\.ts$/.test(file)),
		);
		const offenders = pages.filter((file) => namesWithTicks(readFileSync(join(APP, file), "utf8"), file));
		assert.deepEqual(
			offenders,
			[],
			`read rights from \`held.can.<tick>\` in these, not withTicks: ${offenders.join(", ")}`,
		);
	});

	it("a component or stand-in test sits beside no `.ts` twin of its name: `x.component.test.tsx`, never `x.test.tsx` by `x.test.ts`", () => {
		// TypeScript takes `x.test.ts` and `x.test.tsx` for one module and drops the second from the program, so a
		// component test beside a browser test of its name went unchecked.
		const tests = [...sources("src"), ...sources("plugins"), ...sources("test"), ...sources("docs/recipes")];
		const all = new Set(tests);
		const twins = tests.filter((file) => file.endsWith(".test.tsx") && all.has(file.replace(/\.tsx$/, ".ts")));
		assert.deepEqual(
			twins,
			[],
			`name these \`<name>.component.test.tsx\` (a stand-in \`<name>.stand-ins.test.tsx\`): ${twins.join(", ")}`,
		);
	});

	it("a plugin's page code names no BACKGROUND_CONTEXT: it calls through useAction, whose call gives the context", () => {
		// Every file the page facet reaches counts, a `.ts` helper as much as a component: a call made under the
		// background context outlives the screen and reaches no `action.error`. The base's own hooks under `src/`
		// (`usePagedHold`'s `more`, the held store, page slots, `useAction` itself) are the one exception (page.md).
		const folders = [
			...readdirSync(join(APP, "plugins")).map((name) => `plugins/${name}`),
			...readdirSync(join(APP, "docs/recipes")).map((name) => `docs/recipes/${name}`),
		].filter((folder) => statSync(join(APP, folder)).isDirectory());
		const read = (file: string) => (existsSync(join(APP, file)) ? readFileSync(join(APP, file), "utf8") : undefined);
		const offenders = folders.flatMap((folder) => pagesNamingBackground(folder, read));
		assert.deepEqual(
			offenders,
			[],
			`call through useAction's run in these, not BACKGROUND_CONTEXT: ${offenders.join(", ")}`,
		);
	});

	it("the BACKGROUND_CONTEXT case walks the page facet's graph: a .ts helper counts, a server file does not", () => {
		const files: Readonly<Record<string, string>> = {
			"plugins/fx/web.tsx": 'import { Pane } from "./pane.tsx";\nexport const web = Pane;',
			"plugins/fx/pane.tsx": 'import { load } from "./load.ts";\nexport const Pane = () => load();',
			"plugins/fx/load.ts":
				'import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";\nexport const load = () => BACKGROUND_CONTEXT;',
			"plugins/fx/contract.web.ts": "// BACKGROUND_CONTEXT in a comment names nothing\nexport const token = 1;",
			"plugins/fx/server.ts":
				'import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";\nexport const ctx = BACKGROUND_CONTEXT;',
			"plugins/fx/test/web.test.tsx": 'import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";',
			"plugins/fy/web.tsx": 'import { ctx } from "./server.ts";\nexport const web = ctx;',
			"plugins/fy/server.ts":
				'import * as v1 from "@earendil-works/pi-roam/v1";\nexport const ctx = v1.BACKGROUND_CONTEXT;',
			"plugins/fz/server.ts": 'import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";',
		};
		const read = (file: string) => files[file];
		assert.deepEqual(pagesNamingBackground("plugins/fx", read), ["plugins/fx/load.ts"]);
		// A server file the page reaches is page code too, named through a namespace or not.
		assert.deepEqual(pagesNamingBackground("plugins/fy", read), ["plugins/fy/server.ts"]);
		assert.deepEqual(pagesNamingBackground("plugins/fz", read), []);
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
