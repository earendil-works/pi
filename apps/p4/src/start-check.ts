// Whether a restart would start (`ServerRuntime.startCheck`, `pi-roam restart`): a checkout's server restarts on the files
// on disk now. A checkout moved to a newer commit without `npm ci` and `npm run build` imports built files that are
// missing or old, and restarted, its server dies before it serves. The control plugin's restart and `pi-roam restart` refuse
// such a checkout, saying what to run, and the old server keeps running. Three checks, each exact for what it guards:
//
// - **Installed:** `package-lock.json`'s packages against what npm installed (`node_modules/.package-lock.json`, which
//   every `npm ci` and `npm install` writes): each entry with the same version, source, integrity and link, none more
//   or fewer, but for an optional package npm skips on this system (only in the lockfile).
// - **Built:** each file of a workspace package's `dist/` that a started process's base loads (Chord's scan of its
//   static import graph, `nodeBaseInputs`) is not older than its source in the package's `src/`. Every package's
//   build rewrites all of its outputs (`tsc -p`, pi-ai's model data copied), so an output older than its source is a
//   source written since the last build. A dist that still loads but runs old code beside new base code is only seen
//   here.
// - **Loads:** each entry in a child process with the flags and the Node a start uses (the server's command with
//   `--version`, the workers' entry, and for `pi-roam restart` the supervisor's, which it replaces too): every module of
//   their static graphs resolves, links and evaluates as at a start (a file missing, an export gone, a syntax error, a
//   throw at a module's top); then the command prints its version, and the worker (without an IPC channel) and the
//   supervisor (without arguments) run nothing.
//
// A file of those graphs or a lockfile written while the check ran (base-code.ts's rule, `editedSince`) makes it
// refuse, saying to try again: the loads may have read other bytes than the scans. An edit after the check is not
// covered: a checkout is not frozen between the check and the start. What no check sees (an edit then, a start step
// failing: a store, a migration, a port) the supervisor meets with bounded tries (`supervisor.ts`). A release is never
// checked: its code changes only by an upgrade.

import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, relative, sep } from "node:path";
import { type Context, withAbortSignal, withCancel } from "@earendil-works/chord/context";
import { editedSince, nodeBaseInputs, processConditions } from "@earendil-works/chord/surfaces";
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

/**
 * The checkout a restart starts: its root (`package-lock.json`, `node_modules`), the server's command, the workers'
 * entry, and the supervisor's (`pi-roam restart` starts a new one).
 */
export type Checkout = {
	readonly root: string;
	readonly server: NodeEntry;
	readonly worker: NodeEntry;
	readonly supervisor: NodeEntry;
};

/**
 * Checks that the server's restart would start on `checkout` (see the file's head): the server and the workers, under
 * the supervisor that runs now; a release (`undefined`) is ready. Rejects with `context`'s reason once it ended.
 */
export function startCheck(checkout: Checkout | undefined, context: Context): Promise<StartCheck> {
	if (checkout === undefined) return Promise.resolve({ kind: "ready" });
	return checked(checkout, [serverLoad(checkout), workerLoad(checkout)], context);
}

/** As `startCheck`, for what `pi-roam restart` starts: a new supervisor besides the server and the workers. */
export function commandStartCheck(checkout: Checkout | undefined, context: Context): Promise<StartCheck> {
	if (checkout === undefined) return Promise.resolve({ kind: "ready" });
	const supervisor = { what: "the supervisor's code", node: checkout.supervisor, args: [] };
	return checked(checkout, [serverLoad(checkout), workerLoad(checkout), supervisor], context);
}

/** An entry to load and scan: what the problems call it, how it starts, and the arguments that make it run nothing. */
type Load = { readonly what: string; readonly node: NodeEntry; readonly args: readonly string[] };

/** The server's command, with `--version`. */
function serverLoad(checkout: Checkout): Load {
	return { what: "the server's code", node: checkout.server, args: ["--version"] };
}

/** The workers' entry. */
function workerLoad(checkout: Checkout): Load {
	return { what: "the workers' code", node: checkout.worker, args: [] };
}

/**
 * Runs the checks of `checkout` with `loads` together, bounded by `context` and `BASE_RECORD_MS` (the scans' deadline:
 * past it the answer is not ready, saying so); one failing ends the others, their children killed.
 */
async function checked(checkout: Checkout, loads: readonly Load[], context: Context): Promise<StartCheck> {
	// From the next millisecond: a file written just before carries a time within this one (file times are finer than
	// `Date.now()`), and the children read nothing that soon.
	const since = Date.now() + 1;
	const deadline = AbortSignal.timeout(BASE_RECORD_MS);
	const run = withCancel(withAbortSignal(deadline, context));
	try {
		const [installed, ...entries] = await Promise.all([
			installedProblems(checkout.root, run.context),
			...loads.map((load) => entryChecked(load, checkout.root, run.context)),
		]);
		const read = new Map(entries.flatMap(({ inputs }) => [...inputs]));
		const built = await builtProblems([...read.keys()], checkout.root, run.context);
		const edited = editedDuring(read, lockfiles(checkout.root), since);
		// Never ready once the caller left or the deadline passed, also when every child answered before.
		run.context.abortSignal?.throwIfAborted();
		const problems = [...edited, ...installed, ...built, ...entries.flatMap(({ problems }) => problems)];
		return problems.length === 0 ? { kind: "ready" } : { kind: "unbuilt", problems };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		const why = deadline.aborted ? `took longer than ${BASE_RECORD_MS / 1000} s` : String(error);
		return { kind: "unbuilt", problems: [`could not check that the checkout at ${checkout.root} starts: ${why}`] };
	} finally {
		run.cancel();
	}
}

/**
 * One entry's checks, together: the files its static graph loads (Chord's scan, with their hashes) and whether it
 * loads, its problems naming it. A graph the scan cannot read (a missing export, a syntax error) is one Node cannot
 * load either: the load's error says why; a scan failing on a graph that loads is a problem of its own (its dists go
 * unchecked).
 */
async function entryChecked(
	{ what, node, args }: Load,
	root: string,
	context: Context,
): Promise<{ readonly problems: readonly string[]; readonly inputs: ReadonlyMap<string, string> }> {
	const conditions = processConditions(node.execArgv, process.env.NODE_OPTIONS);
	const [scan, problems] = await Promise.all([
		nodeBaseInputs(node.entry, conditions, context).then(
			(inputs) => ({ kind: "scanned" as const, inputs }),
			(error: unknown) => {
				context.abortSignal?.throwIfAborted();
				return { kind: "failed" as const, error };
			},
		),
		loadProblems(what, node, args, root, context),
	]);
	if (scan.kind === "scanned") return { problems, inputs: scan.inputs };
	return {
		problems: problems.length > 0 ? problems : [`could not read what ${what} loads: ${scan.error}`],
		inputs: new Map(),
	};
}

/** The lockfiles at `root`: the one the checkout asks for, the one npm wrote when it installed. */
function lockfiles(root: string): { readonly wanted: string; readonly installed: string } {
	return { wanted: join(root, "package-lock.json"), installed: join(root, "node_modules", ".package-lock.json") };
}

/**
 * The files among `read` (the scanned graphs, with their hashes) and the lockfiles written since `since` (`editedSince`,
 * base-code.ts's rule), as one problem saying to try again.
 */
function editedDuring(
	read: ReadonlyMap<string, string>,
	locks: { readonly wanted: string; readonly installed: string },
	since: number,
): string[] {
	// A lockfile has no hash here: any text no file's hash is stands for it.
	const files = new Map([...read, [locks.wanted, ""], [locks.installed, ""]]);
	const marked = editedSince(files, since);
	const edited = [...files].filter(([path, hash]) => marked.get(path) !== hash).map(([path]) => path);
	if (edited.length === 0) return [];
	return [`files changed while the check ran (${listed(edited)}): try again once they are written`];
}

/** The lockfile entry's fields an install must match. */
const INSTALLED_FIELDS = ["version", "resolved", "integrity", "link"] as const;

/** What differs between `root`'s `package-lock.json` and what npm installed, as one problem naming `npm ci`. */
async function installedProblems(root: string, context: Context): Promise<string[]> {
	const fix = `run \`npm ci --ignore-scripts\` in ${root}`;
	const locks = lockfiles(root);
	const wanted = await lockedPackages(locks.wanted, context);
	if (wanted === undefined) return [`no package-lock.json in ${root}`];
	const installed = await lockedPackages(locks.installed, context);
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
	const names = differing.map((path) => path.replace(/^.*node_modules\//, ""));
	return [`the installed packages differ from package-lock.json (${listed(names)}): ${fix}`];
}

/** A lockfile entry, as far as the check reads it. */
type LockedPackage = Partial<Record<"optional" | (typeof INSTALLED_FIELDS)[number], unknown>>;

/** The `packages` of npm's lockfile at `path`, by their path; `undefined` when there is none. */
async function lockedPackages(path: string, context: Context): Promise<Map<string, LockedPackage> | undefined> {
	const read = context.abortSignal === undefined ? {} : { signal: context.abortSignal };
	const text = await readFile(path, { encoding: "utf8", ...read }).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (text === undefined) return undefined;
	// A trust boundary: a file npm wrote; a lockfile without packages has none.
	const packages = (JSON.parse(text) as { readonly packages?: Readonly<Record<string, LockedPackage>> }).packages;
	return new Map(Object.entries(packages ?? {}));
}

/**
 * The built files among `files` (what the started processes' bases load) that are older than their sources, as one
 * problem naming `npm run build` in `root` and the first few of them.
 */
async function builtProblems(files: readonly string[], root: string, context: Context): Promise<string[]> {
	const stale = await Promise.all(
		files.map(async (file) => {
			context.abortSignal?.throwIfAborted();
			const source = await sourceOf(file);
			if (source === undefined) return undefined;
			const [built, written] = await Promise.all([modified(file), modified(source)]);
			return built !== undefined && written !== undefined && built < written ? file : undefined;
		}),
	);
	const named = stale.filter((file) => file !== undefined).map((file) => relative(root, file));
	if (named.length === 0) return [];
	return [`built files are older than their sources (${listed(named)}): run \`npm run build\` in ${root}`];
}

/**
 * How many names a problem lists: a lockfile update or a pull may change hundreds, and the fix is the same command;
 * the count says how many more.
 */
const NAMED_AT_MOST = 3;

/** `names` for a problem: "a, b, c" or "a, b, c, 4 more". */
function listed(names: readonly string[]): string {
	const more = names.length > NAMED_AT_MOST ? `, ${names.length - NAMED_AT_MOST} more` : "";
	return names.slice(0, NAMED_AT_MOST).join(", ") + more;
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
 * Loads `node`'s entry in a child process with its flags and `args`, killed at once (`SIGKILL`: a throwaway load has
 * nothing to close, and may trap `SIGTERM`) at `context`'s abort: none when it exits 0, else one problem naming `what`,
 * the exit and its error, and the commands that rebuild the checkout at `root`.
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
		killSignal: "SIGKILL",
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
