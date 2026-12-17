// Whether a restart would start (`ServerRuntime.startCheck`): a checkout's server restarts on the files on disk now,
// which a person or an agent may have changed without installing or building. On 2026-12-15 a checkout of a newer main
// without `npm ci` and `npm run build` was restarted: the new base imported a pi-ai `dist/` file only a build makes, and
// the server died before it served. The control plugin's restart and `pi-roam restart` refuse such a checkout, saying
// what to run, and the old server keeps running. Three checks, each exact for what it guards:
//
// - **Installed:** `package-lock.json`'s packages against what npm installed (`node_modules/.package-lock.json`, which
//   every `npm ci` and `npm install` writes): each entry with the same version, source, integrity and link, none more
//   or fewer, but for an optional package npm skips on this system (only in the lockfile).
// - **Built:** each file of a workspace package's `dist/` that the server's or the workers' base loads (Chord's scan of
//   their static import graphs, `nodeBaseInputs`) is not older than its source in the package's `src/`. Every
//   package's build rewrites all of its outputs (`tsc -p`, pi-ai's model data copied), so an output older than its
//   source is a source written since the last build. A dist that still loads but runs old code beside new base code
//   is the subtle version of the incident: only this check sees it.
// - **Loads:** the server's command with `--version`, and the workers' entry, each in a child process with the flags
//   and the Node a start uses: every module of their static graphs resolves, links and evaluates as at a start (a file
//   missing, an export gone, a syntax error, a throw at a module's top); then the command prints its version, and the
//   worker, without an IPC channel, runs nothing.
//
// None of them sees a failure of the start's own steps (a store, a migration, a port): the supervisor starts the same
// command again, bounded (`supervisor.ts`). A release is never checked: its code changes only by an upgrade.

import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, relative, sep } from "node:path";
import { type Context, withAbortSignal } from "@earendil-works/chord/context";
import { nodeBaseInputs, processConditions } from "@earendil-works/chord/surfaces";
import { BASE_RECORD_MS } from "./base-code.ts";

/**
 * Whether a restart would start: ready; or not, with each problem and what to run for it (the checkout), or each
 * problem of the device policy the start would refuse (its file, place and reason: the server's own check).
 */
export type StartCheck =
	| { readonly kind: "ready" }
	| { readonly kind: "unbuilt"; readonly problems: readonly string[] }
	| { readonly kind: "policy"; readonly problems: readonly string[] };

/** A Node process a start runs: its entry and Node's flags. */
export type NodeEntry = { readonly entry: string; readonly execArgv: readonly string[] };

/** The checkout a restart starts: its root (`package-lock.json`, `node_modules`), the server's command, the workers'. */
export type Checkout = { readonly root: string; readonly server: NodeEntry; readonly worker: NodeEntry };

/**
 * Checks that `checkout` would start (see the file's head): its lockfile installed, the dists its bases load built
 * since their sources, and both entries loading; a release (`undefined`) is ready. The checks run together, bounded
 * by `context` and `BASE_RECORD_MS` (the scans' deadline): past it the answer is not ready, saying so.
 */
export async function startCheck(checkout: Checkout | undefined, context: Context): Promise<StartCheck> {
	if (checkout === undefined) return { kind: "ready" };
	const deadline = AbortSignal.timeout(BASE_RECORD_MS);
	const bounded = withAbortSignal(deadline, context);
	try {
		const [installed, server, worker] = await Promise.all([
			installedProblems(checkout.root),
			entryChecked("the server's code", checkout.server, ["--version"], checkout.root, bounded),
			entryChecked("the workers' code", checkout.worker, [], checkout.root, bounded),
		]);
		const built = await builtProblems(new Set([...server.files, ...worker.files]), checkout.root);
		const problems = [...installed, ...built, ...server.problems, ...worker.problems];
		return problems.length === 0 ? { kind: "ready" } : { kind: "unbuilt", problems };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		const why = deadline.aborted ? `took longer than ${BASE_RECORD_MS / 1000} s` : String(error);
		return { kind: "unbuilt", problems: [`could not check that the checkout at ${checkout.root} starts: ${why}`] };
	}
}

/**
 * One entry's checks, together: the files its static graph loads (Chord's scan) and whether it loads, its problems
 * naming `what`. A graph the scan cannot read (a missing export, a syntax error) is one Node cannot load either: the
 * load's error says why; a scan failing on a graph that loads is a problem of its own (its dists go unchecked).
 */
async function entryChecked(
	what: string,
	node: NodeEntry,
	args: readonly string[],
	root: string,
	context: Context,
): Promise<{ readonly problems: readonly string[]; readonly files: readonly string[] }> {
	const conditions = processConditions(node.execArgv, process.env.NODE_OPTIONS);
	const [scan, problems] = await Promise.all([
		nodeBaseInputs(node.entry, conditions, context).then(
			(inputs) => ({ kind: "scanned" as const, files: [...inputs.keys()] }),
			(error: unknown) => {
				context.abortSignal?.throwIfAborted();
				return { kind: "failed" as const, error };
			},
		),
		loadProblems(what, node, args, root, context),
	]);
	if (scan.kind === "scanned") return { problems, files: scan.files };
	return {
		problems: problems.length > 0 ? problems : [`could not read what ${what} loads: ${scan.error}`],
		files: [],
	};
}

/** The lockfile entry's fields an install must match. */
const INSTALLED_FIELDS = ["version", "resolved", "integrity", "link"] as const;

/**
 * How many differing packages a problem names: a lockfile update may change hundreds, and the fix is the same command;
 * the count says how many.
 */
const NAMED_PACKAGES = 3;

/** What differs between `root`'s `package-lock.json` and what npm installed, as one problem naming `npm ci`. */
async function installedProblems(root: string): Promise<string[]> {
	const fix = `run \`npm ci --ignore-scripts\` in ${root}`;
	const wanted = await lockedPackages(join(root, "package-lock.json"));
	if (wanted === undefined) return [`no package-lock.json in ${root}`];
	const installed = await lockedPackages(join(root, "node_modules", ".package-lock.json"));
	if (installed === undefined) return [`nothing installed in ${root} (no node_modules/.package-lock.json): ${fix}`];
	const differing: string[] = [];
	for (const [path, entry] of wanted) {
		if (path === "") continue;
		const has = installed.get(path);
		if (has === undefined ? entry.optional !== true : INSTALLED_FIELDS.some((field) => entry[field] !== has[field]))
			differing.push(path);
	}
	for (const path of installed.keys()) if (!wanted.has(path)) differing.push(path);
	if (differing.length === 0) return [];
	const named = differing.slice(0, NAMED_PACKAGES).map((path) => path.replace(/^.*node_modules\//, ""));
	const more = differing.length > NAMED_PACKAGES ? `, ${differing.length - NAMED_PACKAGES} more` : "";
	return [`the installed packages differ from package-lock.json (${named.join(", ")}${more}): ${fix}`];
}

/** A lockfile entry, as far as the check reads it. */
type LockedPackage = { readonly optional?: unknown } & {
	readonly [field in (typeof INSTALLED_FIELDS)[number]]?: unknown;
};

/** The `packages` of npm's lockfile at `path`, by their path; `undefined` when there is none. */
async function lockedPackages(path: string): Promise<Map<string, LockedPackage> | undefined> {
	const text = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (text === undefined) return undefined;
	// A trust boundary: a file npm wrote; a lockfile without packages has none.
	const packages = (JSON.parse(text) as { readonly packages?: Readonly<Record<string, LockedPackage>> }).packages;
	return new Map(Object.entries(packages ?? {}));
}

/**
 * The built files among `files` (what the server's and the workers' bases load) that are older than their sources, as
 * one problem naming `npm run build` in `root` and the first of them.
 */
async function builtProblems(files: ReadonlySet<string>, root: string): Promise<string[]> {
	const stale: string[] = [];
	for (const file of files) {
		const source = await sourceOf(file);
		if (source === undefined) continue;
		const [built, written] = await Promise.all([modified(file), modified(source)]);
		if (built !== undefined && written !== undefined && built < written) stale.push(file);
	}
	if (stale.length === 0) return [];
	const named = stale.slice(0, NAMED_PACKAGES).map((file) => relative(root, file));
	const more = stale.length > NAMED_PACKAGES ? `, ${stale.length - NAMED_PACKAGES} more` : "";
	return [`built files are older than their sources (${named.join(", ")}${more}): run \`npm run build\` in ${root}`];
}

/** The sources a built file's extension comes from, in the order a package's build prefers them. */
const SOURCE_EXTENSIONS: Readonly<Record<string, readonly string[]>> = {
	".js": [".ts", ".tsx", ".js"],
	".mjs": [".mts", ".mjs"],
	".cjs": [".cts", ".cjs"],
};

/**
 * The source of `file` when it lies in a package's `dist/` (a folder beside the package's `package.json` and `src/`):
 * the file of the same path in `src/`, a script's TypeScript first; `undefined` for any other file or one with no
 * source there.
 */
async function sourceOf(file: string): Promise<string | undefined> {
	for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
		if (!dir.endsWith(`${sep}dist`)) continue;
		const pkg = dirname(dir);
		if ((await modified(join(pkg, "package.json"))) === undefined) continue;
		const path = join(pkg, "src", relative(dir, file));
		const extension = extname(path);
		const stem = path.slice(0, path.length - extension.length);
		for (const each of SOURCE_EXTENSIONS[extension] ?? [extension]) {
			if ((await modified(stem + each)) !== undefined) return stem + each;
		}
		return undefined;
	}
	return undefined;
}

/** When the file at `path` was last written; `undefined` when there is none. */
async function modified(path: string): Promise<number | undefined> {
	return stat(path).then(
		({ mtimeMs }) => mtimeMs,
		() => undefined,
	);
}

/**
 * Loads `node`'s entry in a child process with its flags and `args`, killed at `context`'s abort: none when it exits
 * 0, else one problem naming `what`, the exit and its error, and the commands that rebuild the checkout at `root`.
 */
async function loadProblems(
	what: string,
	node: NodeEntry,
	args: readonly string[],
	root: string,
	context: Context,
): Promise<string[]> {
	const child = spawn(process.execPath, [...node.execArgv, node.entry, ...args], {
		stdio: ["ignore", "ignore", "pipe"],
		...(context.abortSignal === undefined ? {} : { signal: context.abortSignal }),
		windowsHide: true,
	});
	const chunks: Buffer[] = [];
	child.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
	const ended = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
		child.once("error", reject);
		child.once("close", (code, signal) => resolve({ code, signal }));
	});
	if (ended.code === 0) return [];
	const exit = ended.signal === null ? `exited with ${ended.code}` : `ended by ${ended.signal}`;
	return [
		`${what} does not load (${node.entry} ${exit}): ${errorOf(Buffer.concat(chunks).toString("utf8"))}; ` +
			`run \`npm ci --ignore-scripts\` and \`npm run build\` in ${root}`,
	];
}

/** The first line of an error Node printed (`Error [ERR_MODULE_NOT_FOUND]: Cannot find module …`). */
const ERROR_LINE = /^[A-Za-z]*(?:Error|Exception)\b[^:]*: /;

/**
 * The error in a failed load's `stderr`: from its error's first line up to its stack (Node prints a code frame above
 * it, the stack and the error's fields below); else every line that is not a stack frame.
 */
function errorOf(stderr: string): string {
	const lines = stderr.split("\n").filter((line) => line.trim() !== "");
	const first = lines.findIndex((line) => ERROR_LINE.test(line));
	if (first === -1) return lines.filter((line) => !/^\s+at /.test(line)).join("\n");
	const end = lines.findIndex((line, at) => at > first && /^\s+at |^\s*\{$|^Node\.js v/.test(line));
	return lines.slice(first, end === -1 ? undefined : end).join("\n");
}
