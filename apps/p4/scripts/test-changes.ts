// What a change needs tested (`scripts/test.ts --changed`, the landing gates): from the files a git range changes,
// which of p4's browser test files run, and whether Chord's suite runs, each with why. The non-browser files and the
// page stand-ins always run.
// - Browser files: all of them when the range changes the base (`src/`, which holds `/v1*` and its testing helpers),
//   Chord, Durable, p4's shared test code (`test/` but its test files, `test/plugins/`) or p4's dependencies (its
//   `package.json`, the lockfile); else the browser files of each plugin the range changes, its own (`plugins/<p>/test/`)
//   and every one that imports that plugin's code (through relative imports or `@earendil-works/p4/v1/<p>`, followed
//   through the files they import), and a browser file the range changes itself. Never the hot-swap probe's files
//   (`test/hot-swap-*.test.ts`, minutes each): the whole suite runs them (testing.md "Hot swap").
// - Chord's suite: when the range changes `packages/chord`, a workspace package Chord depends on (its `package.json`'s
//   dependencies, peer and dev dependencies, followed through theirs), or the lockfile.
//
//   node scripts/test-changes.ts chord [--range <a..b>]   exit 0: Chord's suite runs, 1: it doesn't; prints why

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** The repository's root and p4's folder in it. */
const REPO = fileURLToPath(new URL("../../..", import.meta.url));
const P4 = join(REPO, "apps", "p4");

/**
 * Which browser files a range runs: all of them (but the hot-swap probe's, `perChange`), or some, each with why; `why`
 * names what decided.
 */
export type BrowserSelection =
	| { readonly kind: "all"; readonly why: string }
	| { readonly kind: "some"; readonly files: ReadonlyMap<string, string> };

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

/** Changes under these run every browser file: the base, Chord, Durable, p4's dependencies. */
const EVERYTHING = [
	/^apps\/p4\/src\//,
	/^packages\/chord\//,
	/^packages\/durable\//,
	/^apps\/p4\/package\.json$/,
	/^package-lock\.json$/,
];

/** The hot-swap probe's browser files (its lanes and controls, minutes each): only the whole suite runs them. */
const WHOLE_SUITE_ONLY = /^test\/hot-swap-[^/]*\.test\.ts$/;

/** Whether a change's selection may take browser file `file` (a path relative to apps/p4): all but the probe's. */
export function perChange(file: string): boolean {
	return !WHOLE_SUITE_ONLY.test(file);
}

/**
 * The browser files (paths relative to apps/p4) that `changed` (repository paths) runs, with why; `source` reads a file
 * of apps/p4 by its path there (undefined when there is none).
 */
export function browserSelection(
	changed: readonly string[],
	browserFiles: readonly string[],
	source: (path: string) => string | undefined,
): BrowserSelection {
	const everything = changed.find((file) => EVERYTHING.some((pattern) => pattern.test(file)) || sharedTestCode(file));
	if (everything !== undefined) return { kind: "all", why: `${everything} changed` };
	const plugins = new Set(
		changed.flatMap((file) => /^apps\/p4\/plugins\/([^/]+)\//.exec(file)?.[1] ?? []).filter((name) => name !== ""),
	);
	const files = new Map<string, string>();
	const direct = new Map<string, readonly string[]>();
	for (const file of browserFiles.filter(perChange)) {
		const own = /^plugins\/([^/]+)\/test\//.exec(file)?.[1];
		if (changed.includes(`apps/p4/${file}`)) files.set(file, "changed");
		else if (own !== undefined && plugins.has(own)) files.set(file, `its plugin ${own} changed`);
		else {
			const via = importsOf(file, source, direct).find((imported) => plugins.has(pluginOf(imported) ?? ""));
			if (via !== undefined) files.set(file, `imports ${via} (plugin ${pluginOf(via)} changed)`);
		}
	}
	return { kind: "some", files };
}

/** Whether `file` (a repository path) is p4's shared test code: under `test/`, but not a test file itself. */
function sharedTestCode(file: string): boolean {
	return file.startsWith("apps/p4/test/") && !/\.test\.tsx?$/.test(file);
}

/** The plugin a file of apps/p4 belongs to (`plugins/<p>/…`), or undefined. */
function pluginOf(file: string): string | undefined {
	return /^plugins\/([^/]+)\//.exec(file)?.[1];
}

/**
 * Every file of p4's plugins and shared test code `file` imports, followed through theirs: relative imports, and p4's
 * plugin contracts by their package name (`@earendil-works/p4/v1/<p>`, `/v1/server/<p>`, `/v1/worker/<p>`,
 * `/v1/web/<p>`). The base (`src/`, the `/v1…` entry points) is not followed: a change there runs every browser file
 * anyway. `direct` keeps each file's own imports across calls.
 */
export function importsOf(
	file: string,
	source: (path: string) => string | undefined,
	direct: Map<string, readonly string[]> = new Map(),
): string[] {
	const seen = new Set<string>();
	const pending = [file];
	while (pending.length > 0) {
		const next = pending.pop() ?? "";
		const targets = direct.get(next) ?? ownImports(next, source(next) ?? "");
		direct.set(next, targets);
		for (const target of targets) {
			if (seen.has(target)) continue;
			seen.add(target);
			pending.push(target);
		}
	}
	seen.delete(file);
	return [...seen];
}

/** The files of p4's plugins and shared test code that `file`'s `text` imports itself. */
function ownImports(file: string, text: string): string[] {
	return [...text.matchAll(/(?:from|import)\s*["']([^"']+)["']/g)].flatMap((match) => {
		const target = resolveImport(file, match[1]);
		return target !== undefined && (target.startsWith("plugins/") || target.startsWith("test/")) ? [target] : [];
	});
}

/** A plugin contract's file by its package subpath (`package.json` "exports"). */
const CONTRACTS: Readonly<Record<string, string>> = {
	"": "contract.ts",
	server: "contract.server.ts",
	worker: "contract.worker.ts",
	web: "contract.web.ts",
};

/** The base's own entry points under `@earendil-works/p4/v1/`, which are no plugin's. */
const BASE_ENTRIES = new Set(["server", "worker", "web", "web/kit", "testing", "testing/page", "testing/register"]);

/** `specifier` imported by `from` (both of apps/p4) as a path of apps/p4, or undefined when it is no file of p4's. */
function resolveImport(from: string, specifier: string): string | undefined {
	if (specifier.startsWith(".")) return relative(P4, resolve(P4, dirname(from), specifier));
	const subpath = /^@earendil-works\/p4\/v1\/(.+)$/.exec(specifier)?.[1];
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
