// What a change needs tested (`scripts/test.ts --changed`, the landing gates): from the files a git range changes,
// which of Pi Roam's browser test files run, and whether Chord's suite runs, each with why. The non-browser files and
// the page stand-ins always run.
// - Browser files: all of them for a change to the base (except the page stand-ins), Chord, Durable, the browser
//   harness, the test runner or Pi Roam's dependencies; else a changed browser file, each changed plugin's own files
//   and every browser file importing a changed plugin or test helper (also through another file). Test plugins count by
//   the folders a test loads as well as by imports. The three hot-swap lanes, instead,
//   run only for a change to hot swap itself (testing.md "Hot swap").
// - Chord's suite: when the range changes `packages/chord`, a workspace package Chord depends on (its `package.json`'s
//   dependencies, peer and dev dependencies, followed through theirs), or the lockfile.
//
//   node scripts/test-changes.ts chord [--range <a..b>]   exit 0: Chord's suite runs, 1: it doesn't; prints why

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** The repository's root. */
const REPO = fileURLToPath(new URL("../../..", import.meta.url));

/** Each selected browser file and why. A reason shared by every file but the hot-swap lanes prints just once. */
export type BrowserSelection = {
	readonly files: ReadonlyMap<string, string>;
	readonly allExceptLanes: string | undefined;
};

/**
 * The files (repository paths) a range changes. Without `range`: from the merge base with origin/main to the working
 * tree, uncommitted and untracked files included (a developer's run); with one (`a..b`), what git diffs for it.
 */
export function changedFiles(range: string | undefined): string[] {
	const git = (...args: string[]): string => execFileSync("git", args, { cwd: REPO, encoding: "utf8" });
	const lines = (text: string): string[] => text.split("\n").filter((line) => line !== "");
	if (range !== undefined) return lines(git("diff", "--name-only", range));
	const base = git("merge-base", "origin/main", "HEAD").trim();
	return [
		...new Set([
			...lines(git("diff", "--name-only", base)),
			...lines(git("ls-files", "--others", "--exclude-standard")),
		]),
	];
}

/** Every ordinary browser file uses the base, Chord, Durable, the browser harness and the runner, not jsdom. */
const EVERYTHING = [
	/^apps\/roam\/src\/(?!api\/v1\/testing\/page\/)/,
	/^apps\/roam\/test\/browser[^/]*\.ts$/,
	/^apps\/roam\/scripts\/test(-changes|-plan|-temp)?\.ts$/,
	/^packages\/chord\//,
	/^packages\/durable\//,
	/^apps\/roam\/package\.json$/,
	/^package-lock\.json$/,
];

/** The three expensive lanes over the built-ins. The probe's controls are an ordinary browser file. */
const HOT_SWAP_LANE = /^apps\/roam\/test\/hot-swap-(together|idle|alone)\.test\.ts$/;

/** Changes to hot swap itself, independent of the ordinary browser rules (even a run of every other file). */
const HOT_SWAP = [
	// The base: facet kinds and hosts, discovery and selection, apply and delivery, page remount.
	/^apps\/roam\/src\/(app|server|worker|root-set|repository-discovery|observed-plugins)\.ts$/,
	/^apps\/roam\/src\/(plugin-(selection|manifest|files|switches)|selection-hook|required-plugins|captured-identity)\.ts$/,
	/^apps\/roam\/src\/(applying|apply-records|applied-plugins|base-code(-changes)?|delivery|plugin-changes|recheck)\.ts$/,
	/^apps\/roam\/src\/web\/(page\.tsx|(page-facet|web-modules)\.ts)$/,
	/^apps\/roam\/src\/api\/v1\/(shared\/control|web\/remount|testing\/(facet-cache|plugin-facet))\.ts$/,
	// Chord: build and evaluation, host staging and reload, scripts published to the page and shipped to workers.
	/^packages\/chord\/src\/node\/plugins\//,
	/^packages\/chord\/src\/host\/(facet|host|staging|reload-cycle|old-work|readiness|object|attempt)\.ts$/,
	/^packages\/chord\/src\/node\/surfaces\/(current|published|served|surface-build|web)\.ts$/,
	/^packages\/chord\/src\/surfaces\/(client|loaded|registered|reloads|scripts)\.ts$/,
	/^packages\/chord\/src\/web\/(page|scripts|styles)\.ts$/,
	/^packages\/chord\/src\/node\/workers\/(control|runs)\.ts$/,
	// The session runner, the probe, its test plugins and the lanes' shared helper.
	/^apps\/roam\/plugins\/runner\//,
	/^apps\/roam\/src\/api\/v1\/testing\/hot-swap\//,
	/^apps\/roam\/test\/plugins\/hot-swap-[^/]+\//,
	/^apps\/roam\/test\/hot-swap-built-ins\.ts$/,
	HOT_SWAP_LANE,
];

/**
 * The browser files (paths relative to apps/roam) that `changed` (repository paths) runs, with why; `source` reads a file
 * of apps/roam by its path there (undefined when there is none).
 */
export function browserSelection(
	changed: readonly string[],
	browserFiles: readonly string[],
	source: (path: string) => string | undefined,
): BrowserSelection {
	const everything = changed.find((file) => EVERYTHING.some((pattern) => pattern.test(file)));
	const allExceptLanes = everything === undefined ? undefined : `${everything} changed`;
	const hotSwap = changed.find((file) => HOT_SWAP.some((pattern) => pattern.test(file)));
	const plugins = new Set(
		changed.flatMap((file) => /^apps\/roam\/plugins\/([^/]+)\//.exec(file)?.[1] ?? []).filter((name) => name !== ""),
	);
	const helpers = changedHelpers(changed);
	const files = new Map<string, string>();
	const direct = new Map<string, readonly string[]>();
	for (const file of browserFiles) {
		const path = `apps/roam/${file}`;
		if (HOT_SWAP_LANE.test(path)) {
			if (hotSwap !== undefined) files.set(file, `hot swap: ${hotSwap} changed`);
			continue;
		}
		const why = allExceptLanes ?? reason(file, path);
		if (why !== undefined) files.set(file, why);
	}
	return { files, allExceptLanes };

	function reason(file: string, path: string): string | undefined {
		if (changed.includes(path)) return "changed";
		const own = /^plugins\/([^/]+)\/test\//.exec(file)?.[1];
		if (own !== undefined && plugins.has(own)) return `its plugin ${own} changed`;
		// A shared helper may offer many test plugins. Their folders matter for test code changes, but a
		// browser file doesn't import every built-in used by every test plugin it could load.
		if (plugins.size > 0) {
			for (const via of importsOf(file, source, direct)) {
				const plugin = /^plugins\/([^/]+)\//.exec(via)?.[1];
				if (plugin !== undefined && plugins.has(plugin)) return `imports ${via} (plugin ${plugin} changed)`;
			}
		}
		if (helpers.size > 0) {
			for (const via of importsOf(file, source, direct, "test plugins too")) {
				const why = helpers.get(via);
				if (why !== undefined) return why;
			}
		}
		return undefined;
	}
}

/** A helper is imported by file. A test plugin can also be loaded by folder, taking every file in it. */
function changedHelpers(changed: readonly string[]): Map<string, string> {
	const helpers = new Map<string, string>();
	for (const path of changed) {
		if (!path.startsWith("apps/roam/")) continue;
		const file = path.slice("apps/roam/".length);
		if (!file.startsWith("test/") && !file.startsWith("src/api/v1/testing/page/")) continue;
		helpers.set(file, `imports ${file} (changed)`);
		const folder = /^test\/plugins\/[^/]+\//.exec(file)?.[0];
		if (folder !== undefined) helpers.set(folder, `loads ${folder} (${file} changed)`);
	}
	return helpers;
}

/**
 * Every file of Pi Roam's plugins and shared test code `file` imports, followed through theirs: relative imports,
 * plugin contracts by package name, optionally the test plugins loaded by folder. Of the base only the stand-ins are
 * followed: a change elsewhere runs every ordinary browser file anyway. `direct` keeps each file's own imports across
 * calls.
 */
export function importsOf(
	file: string,
	source: (path: string) => string | undefined,
	direct: Map<string, readonly string[]> = new Map(),
	follow: "imports" | "test plugins too" = "imports",
): string[] {
	const seen = new Set<string>();
	const pending = [file];
	while (pending.length > 0) {
		const next = pending.pop() ?? "";
		const targets = direct.get(next) ?? ownImports(next, source);
		direct.set(next, targets);
		for (const target of targets) {
			if (seen.has(target) || (follow === "imports" && target.endsWith("/"))) continue;
			seen.add(target);
			pending.push(target);
		}
	}
	seen.delete(file);
	return [...seen];
}

/** A test plugin loaded by folder brings its facets' imports with it (including helpers outside the folder). */
const FACETS = ["server.ts", "worker.ts", "web.ts", "web.tsx"];

/** A file's own imports and the folders it passes to a test server. */
function ownImports(file: string, source: (path: string) => string | undefined): string[] {
	if (file.endsWith("/")) {
		return [file, `${file}src/`].flatMap((root) => FACETS.flatMap((facet) => ownImports(root + facet, source)));
	}
	const text = source(file);
	if (text === undefined) return [];
	const targets: string[] = [];
	for (const [, specifier] of text.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)) {
		const target = resolveImport(file, specifier);
		if (target !== undefined && /^(plugins\/|test\/|src\/api\/v1\/testing(-page\.ts$|\/page\/))/.test(target))
			targets.push(target);
	}
	// Literal folders, relative to `apps/roam` or (new URL(..., import.meta.url)) to the file. A trailing slash marks a
	// folder in the graph. The hot-swap controls build the URL in testPlugin, passing just the folder's name.
	for (const [, path] of text.matchAll(/["']((?:\.{1,2}\/)*(?:test\/)?plugins\/[\w-]+)\/?["']/g)) {
		const folder = /^(\.\/)?test\//.test(path) ? posix.normalize(path) : posix.join(posix.dirname(file), path);
		if (folder.startsWith("test/plugins/")) targets.push(`${folder}/`);
	}
	for (const [, name] of text.matchAll(/\btestPlugin\(["']([\w-]+)["']\)/g)) targets.push(`test/plugins/${name}/`);
	return targets;
}

/** A plugin contract's file by its package subpath (`package.json` "exports"). */
const CONTRACTS: Readonly<Record<string, string>> = {
	"": "contract.ts",
	server: "contract.server.ts",
	worker: "contract.worker.ts",
	web: "contract.web.ts",
};

/** The base's own entry points under `@earendil-works/pi-roam/v1/`, which are no plugin's. */
const BASE_ENTRIES = new Set(["server", "worker", "web", "web/kit", "testing", "testing/register"]);

/**
 * `specifier` imported by `from` (both of apps/roam) as a path of apps/roam, or undefined when it is no file of
 * Pi Roam's.
 */
function resolveImport(from: string, specifier: string): string | undefined {
	if (specifier.startsWith(".")) return posix.join(posix.dirname(from), specifier);
	if (specifier === "@earendil-works/pi-roam/v1/testing/page") return "src/api/v1/testing-page.ts";
	const subpath = /^@earendil-works\/pi-roam\/v1\/(.+)$/.exec(specifier)?.[1];
	if (subpath === undefined || BASE_ENTRIES.has(subpath)) return undefined;
	const [first, second] = subpath.split("/");
	return second === undefined ? `plugins/${first}/${CONTRACTS[""]}` : `plugins/${second}/${CONTRACTS[first]}`;
}

/**
 * Whether `changed` runs Chord's suite, with why: a change of Chord, of a workspace package it depends on (followed
 * through theirs), or of the lockfile.
 */
export function chordSuite(changed: readonly string[]): { readonly run: boolean; readonly why: string } {
	const folders = workspaceFolders();
	const watched = [
		"packages/chord/",
		...dependencyFolders("@earendil-works/chord", folders).map((folder) => `${folder}/`),
	];
	const hit = changed.find(
		(file) => file === "package-lock.json" || watched.some((folder) => file.startsWith(folder)),
	);
	return hit === undefined
		? { run: false, why: `nothing under ${watched.join(", ")} or package-lock.json changed` }
		: { run: true, why: `${hit} changed` };
}

/** The workspace packages by name: their folders (repository paths) and their workspace dependencies' names. */
function workspaceFolders(): Map<string, { readonly folder: string; readonly dependencies: readonly string[] }> {
	const packages = new Map<string, { folder: string; dependencies: string[] }>();
	for (const entry of readdirSync(join(REPO, "packages"))) {
		const folder = `packages/${entry}`;
		let manifest: { name: string; dependencies?: object; peerDependencies?: object; devDependencies?: object };
		try {
			manifest = JSON.parse(readFileSync(join(REPO, folder, "package.json"), "utf8"));
		} catch {
			continue;
		}
		const names = [manifest.dependencies, manifest.peerDependencies, manifest.devDependencies].flatMap((each) =>
			Object.keys(each ?? {}),
		);
		packages.set(manifest.name, { folder, dependencies: names });
	}
	return packages;
}

/** The folders of the workspace packages `name` depends on, followed through theirs. */
function dependencyFolders(
	name: string,
	packages: Map<string, { readonly folder: string; readonly dependencies: readonly string[] }>,
): string[] {
	const found = new Set<string>();
	const pending = [...(packages.get(name)?.dependencies ?? [])];
	while (pending.length > 0) {
		const next = pending.pop() ?? "";
		const known = packages.get(next);
		if (known === undefined || found.has(known.folder)) continue;
		found.add(known.folder);
		pending.push(...known.dependencies);
	}
	return [...found].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const { values, positionals } = parseArgs({ allowPositionals: true, options: { range: { type: "string" } } });
	if (positionals[0] !== "chord") {
		console.error("usage: node scripts/test-changes.ts chord [--range <a..b>]");
		process.exit(2);
	}
	const { run, why } = chordSuite(changedFiles(values.range));
	console.log(`Chord's suite ${run ? "runs" : "is skipped"}: ${why}`);
	process.exit(run ? 0 : 1);
}
