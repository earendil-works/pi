// The machine-paths guard (`npm run check:machine-paths`, part of `npm run check`): code that takes a machine's path
// apart by the server's own rules, or mints a placed folder by hand, is how two spellings of one folder get stored. It
// reports, per file and line:
// - `node:path` (`path`, `posix`, `win32`) imported in a file a plugin's page or worker facet loads (its contracts,
//   `web.tsx`, `worker.ts` and what they import by relative path): a machine path there is another machine's, so only
//   `/v1`'s `full-paths.ts` takes it apart;
// - `.split("/")`, `.startsWith("/")`, `.endsWith("/")` or `.lastIndexOf("/")` on a path-named value (`path`, `folder`,
//   `dir`, `cwd`, `home`, `root`, and names ending so): the rules a path's spelling picks do (`full-paths.ts`);
// - `as FolderPath` or `str<FolderPath` outside `src/api/v1/`: a `FolderPath` is minted only by `placedFolder`, and a
//   column stores `FolderColumn`.
// Tests are left out: they spell the paths they check, and so is `full-paths.ts`, the rules themselves. A line that is
// none of these (a plugin's folder name, a URL's path, a worker's own data folder on the server's machine) says why in
// a comment holding `machine-paths:`, on it or right above it.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The app's folder (its `plugins/` and `src/` are checked), or the one the first argument names (the guard's test). */
const APP = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), ".."));

/** One finding: where, which rule, the line. */
type Finding = { readonly file: string; readonly line: number; readonly rule: string; readonly text: string };

const findings: Finding[] = [];

/** Checks the app's sources, prints what it found, and fails when it found anything. */
function main(): void {
	const sources = [...filesIn(join(APP, "plugins")), ...filesIn(join(APP, "src"))];
	for (const file of sources) checkFile(file);
	for (const file of facetFiles()) checkPathImport(file);
	for (const { file, line, rule, text } of findings) console.log(`${shown(file)}:${line}: ${rule}: ${text.trim()}`);
	if (findings.length > 0) {
		console.log(`check:machine-paths: ${findings.length} finding(s); docs/plugins.md §7, "Store only placed paths"`);
		process.exit(1);
	}
}

/** `file` relative to the app, its names joined by `/` on every system (the report reads alike everywhere). */
function shown(file: string): string {
	return relative(APP, file).replaceAll(sep, "/");
}

/** The TypeScript files below `dir`, tests and fixtures left out. */
function filesIn(dir: string): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== "test" && entry.name !== "node_modules" && entry.name !== "vendor")
				found.push(...filesIn(path));
		} else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) found.push(path);
	}
	return found;
}

/** A string method called with `"/"` on a value whose name says it is a path. */
const PATH_SPLIT = /([A-Za-z_$][\w$]*)(?:\(\))?\??\.(split|startsWith|endsWith|lastIndexOf)\(\s*(["'`])\/\3\s*\)/g;

/** Names a path-holding value goes by (the last name before the call). */
const PATH_NAME = /(?:path|folder|dir|cwd|home|root)s?$/i;

/** A placed folder minted by hand: a cast to the brand, or a schema of it. */
const MINT = /\bas FolderPath\b|\bstr<FolderPath\b/;

/** The rules themselves: they take paths apart by each system's spelling. */
const RULES = join("src", "api", "v1", "shared", "full-paths.ts");

/** The rules every source file is held to: path splits, and minting outside `/v1`. */
function checkFile(file: string): void {
	const where = relative(APP, file);
	if (where === RULES) return;
	const inV1 = where.startsWith(join("src", "api", "v1"));
	const lines = readFileSync(file, "utf8").split("\n");
	lines.forEach((text, at) => {
		if (isComment(text) || exempt(lines, at)) return;
		for (const match of text.matchAll(PATH_SPLIT)) {
			if (PATH_NAME.test(match[1]!)) findings.push({ file, line: at + 1, rule: `${match[2]}("/") on a path`, text });
		}
		if (!inV1 && MINT.test(text)) findings.push({ file, line: at + 1, rule: "a FolderPath minted by hand", text });
	});
}

/** The marker of a line that says why it is no machine path (on it, or a comment line right above it). */
const EXEMPT = "machine-paths:";

/** Whether line `at` of `lines` is exempted by its marker. */
function exempt(lines: readonly string[], at: number): boolean {
	return lines[at]!.includes(EXEMPT) || (at > 0 && isComment(lines[at - 1]!) && lines[at - 1]!.includes(EXEMPT));
}

/** Whether `text` is a comment line (a doc comment's or a `//` line). */
function isComment(text: string): boolean {
	return /^\s*(?:\/\/|\*|\/\*\*)/.test(text);
}

/** `node:path` and its flavours as an import's source. */
const NODE_PATH = /from\s+["'](?:node:)?path(?:\/(?:posix|win32))?["']/;

/** Reports `file`'s import of `node:path`. */
function checkPathImport(file: string): void {
	const lines = readFileSync(file, "utf8").split("\n");
	lines.forEach((text, at) => {
		if (NODE_PATH.test(text) && !exempt(lines, at))
			findings.push({ file, line: at + 1, rule: "node:path in a page or worker facet", text });
	});
}

/** The plugins' files a page or a worker loads: each plugin's contracts and page and worker entries, and what they import. */
function facetFiles(): Set<string> {
	const reached = new Set<string>();
	const plugins = join(APP, "plugins");
	for (const plugin of readdirSync(plugins, { withFileTypes: true })) {
		if (!plugin.isDirectory()) continue;
		for (const entry of ["contract.ts", "contract.web.ts", "contract.worker.ts", "web.tsx", "web.ts", "worker.ts"])
			visit(join(plugins, plugin.name, entry), reached);
	}
	return reached;
}

/** A relative import's source. */
const RELATIVE_IMPORT = /(?:from|import)\s+["'](\.{1,2}\/[^"']+)["']/g;

/** Adds `file` and every file it imports by relative path to `reached`. */
function visit(file: string, reached: Set<string>): void {
	if (reached.has(file)) return;
	let source: string;
	try {
		source = readFileSync(file, "utf8");
	} catch {
		// An entry a plugin doesn't have.
		return;
	}
	reached.add(file);
	for (const match of source.matchAll(RELATIVE_IMPORT)) {
		const target = resolve(dirname(file), match[1]!);
		if (/\.tsx?$/.test(target)) visit(target, reached);
	}
}

main();
