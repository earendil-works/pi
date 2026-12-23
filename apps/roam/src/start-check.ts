// Whether a restart would start (`ServerRuntime.startCheck`, `pi-roam restart`). A checkout moved to a newer commit
// without `npm ci` and `npm run build` may import built files that are missing or old. Rather than lose the running
// server, the control plugin and `pi-roam restart` refuse the restart and say what to run. Four checks:
//
// - **Installed:** `package-lock.json`'s packages against what npm installed (`node_modules/.package-lock.json`, which
//   every `npm ci` and `npm install` writes): each entry with the same version, source, integrity and link, none more
//   or fewer, but for an optional package npm skips on this system (only in the lockfile). The comparison
//   (`notInstalled`, over `npmLockAt`'s reads) is also what Apply accepts a folder plugin's install by
//   (`accepted-installs.ts`).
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
// - **Unchanged:** a graph input or lockfile written (`editedSince`) or removed while the check ran means try again:
//   the loads may have read other bytes than the scans.
//
// Nothing freezes a checkout between the check and the start. If an edit after the check or a failed start step
// (a store, a migration, a port) still kills the server, its supervisor retries (`supervisor.ts`). A release skips the
// checkout check: its code changes only by an upgrade.

import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, relative, sep } from "node:path";
import { awaitWithContext, type Context, withAbortSignal, withCancel } from "@earendil-works/chord/context";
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
export async function startCheck(checkout: Checkout | undefined, context: Context): Promise<StartCheck> {
	context.abortSignal?.throwIfAborted();
	if (checkout === undefined) return { kind: "ready" };
	return checked(checkout, [serverLoad(checkout), workerLoad(checkout)], context);
}

/** As `startCheck`, for what `pi-roam restart` starts: a new supervisor besides the server and the workers. */
export async function commandStartCheck(checkout: Checkout | undefined, context: Context): Promise<StartCheck> {
	context.abortSignal?.throwIfAborted();
	if (checkout === undefined) return { kind: "ready" };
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
 * past it the answer is not ready, saying so): the wait ends at either, also on a read still pending, and nothing new
 * starts after; one failing ends the others, their children killed.
 */
async function checked(checkout: Checkout, loads: readonly Load[], context: Context): Promise<StartCheck> {
	const deadline = AbortSignal.timeout(BASE_RECORD_MS);
	const run = withCancel(withAbortSignal(deadline, context));
	try {
		const problems = await awaitWithContext(problemsOf(checkout, loads, run.context), run.context);
		// Never ready once the caller left or the deadline passed, also when every read answered before.
		run.context.abortSignal?.throwIfAborted();
		return problems.length === 0 ? { kind: "ready" } : { kind: "unbuilt", problems };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		const why = deadline.aborted ? `took longer than ${BASE_RECORD_MS / 1000} s` : String(error);
		return { kind: "unbuilt", problems: [`could not check that the checkout at ${checkout.root} starts: ${why}`] };
	} finally {
		run.cancel();
	}
}

/** The problems of `checkout` with `loads` (see the file's head), each phase starting only while `context` lives. */
async function problemsOf(checkout: Checkout, loads: readonly Load[], context: Context): Promise<string[]> {
	// From the next millisecond: a file written just before carries a time within this one (file times are finer than
	// `Date.now()`), and the children read nothing that soon.
	const since = Date.now() + 1;
	const [installed, ...entries] = await Promise.all([
		installedProblems(checkout.root, context),
		...loads.map((load) => entryChecked(load, checkout.root, context)),
	]);
	context.abortSignal?.throwIfAborted();
	const read = new Map(entries.flatMap(({ inputs }) => [...inputs]));
	const built = await builtProblems([...read.keys()], checkout.root, context);
	context.abortSignal?.throwIfAborted();
	const edited = await changedDuring(read, installed.read, since);
	return [...edited, ...installed.problems, ...built, ...entries.flatMap(({ problems }) => problems)];
}

/**
 * Scan each entry before loading it. Otherwise a file removed after Node read it but before the scan resolved it
 * could escape both checks: an unresolved package leaves no input to check at the end. Even when the scan fails,
 * load the entry for Node's diagnostic. A failed scan alone is a problem too: the built files go unchecked.
 */
async function entryChecked(
	{ what, node, args }: Load,
	root: string,
	context: Context,
): Promise<{ readonly problems: readonly string[]; readonly inputs: ReadonlyMap<string, string> }> {
	const conditions = processConditions(node.execArgv, process.env.NODE_OPTIONS);
	const scanning = nodeBaseInputs(node.entry, conditions, context).then(
		(inputs) => ({ kind: "scanned" as const, inputs }),
		(error: unknown) => ({ kind: "failed" as const, error }),
	);
	const scan = await scanning;
	context.abortSignal?.throwIfAborted();
	const problems = await loadProblems(what, node, args, root, context);
	if (scan.kind === "scanned") return { problems, inputs: scan.inputs };
	return {
		problems: problems.length > 0 ? problems : [`could not read what ${what} loads: ${scan.error}`],
		inputs: new Map(),
	};
}

/** A file's hash as Chord records its bytes (SHA-256, hex); a static import that didn't resolve has a marker. */
const BYTES_HASH = /^[0-9a-f]{64}$/;

/**
 * One problem naming the files written or removed during the check: the import graphs in `scanned` and the lockfiles
 * the check read. Like base-code.ts, use `editedSince` for writes.
 */
async function changedDuring(
	scanned: ReadonlyMap<string, string>,
	locks: readonly string[],
	since: number,
): Promise<string[]> {
	// A lockfile isn't hashed: use a value distinct from every hash and Chord's markers.
	const files = new Map([...scanned, ...locks.map((path) => [path, ""] as const)]);
	const marked = editedSince(files, since);
	const changed = await Promise.all(
		[...files].map(async ([path, hash]) => {
			if (marked.get(path) !== hash) return path;
			// `editedSince` leaves the hash alone if stat fails. A file we read must still be there.
			const wasRead = hash === "" || BYTES_HASH.test(hash);
			return wasRead && (await modified(path)) === undefined ? path : undefined;
		}),
	);
	const named = changed.filter((path) => path !== undefined);
	if (named.length === 0) return [];
	return [`files changed while the check ran (${listed(named)}): try again once they are written`];
}

/**
 * What differs between `root`'s `package-lock.json` and what npm installed, as one problem naming `npm ci`, and the
 * lockfiles it read.
 */
async function installedProblems(
	root: string,
	context: Context,
): Promise<{ readonly problems: readonly string[]; readonly read: readonly string[] }> {
	const fix = `run \`npm ci --ignore-scripts\` in ${root}`;
	const locks = { wanted: join(root, "package-lock.json"), installed: installedLockPath(root) };
	const wanted = await npmLockAt(locks.wanted, context);
	if (wanted === undefined) return { problems: [`no package-lock.json in ${root}`], read: [] };
	context.abortSignal?.throwIfAborted();
	const installed = await npmLockAt(locks.installed, context);
	if (installed === undefined) {
		const problem = `nothing installed in ${root} (no node_modules/.package-lock.json): ${fix}`;
		return { problems: [problem], read: [locks.wanted] };
	}
	const read = [locks.wanted, locks.installed];
	const differing = notInstalled(wanted.packages ?? new Map(), installed.packages ?? new Map());
	if (differing.length === 0) return { problems: [], read };
	const names = differing.map((path) => path.replace(/^.*node_modules\//, ""));
	return { problems: [`the installed packages differ from package-lock.json (${listed(names)}): ${fix}`], read };
}

/** A lockfile npm wrote: its `lockfileVersion`, and its `packages` by path (`undefined` when it has none, as npm 6's). */
export type NpmLock = {
	readonly version: unknown;
	readonly packages: ReadonlyMap<string, LockedPackage> | undefined;
};

/** A lockfile entry (a trust boundary: a file npm wrote): what an install matches, its dependency fields. */
export type LockedPackage = Readonly<Record<string, unknown>>;

/** Where npm records what it installed in `root` (every `npm ci` and `npm install` writes it): its hidden lockfile. */
export function installedLockPath(root: string): string {
	return join(root, "node_modules", ".package-lock.json");
}

/**
 * npm's lockfile at `path`; `undefined` when there is none. Rejects when it can't be read or isn't JSON, and at
 * `context`'s abort.
 */
export async function npmLockAt(path: string, context: Context): Promise<NpmLock | undefined> {
	const read = context.abortSignal === undefined ? {} : { signal: context.abortSignal };
	const text = await readFile(path, { encoding: "utf8", ...read }).catch((error: NodeJS.ErrnoException) => {
		if (error.code === "ENOENT") return undefined;
		throw error;
	});
	if (text === undefined) return undefined;
	// A trust boundary: a file npm wrote (or anyone); a value that is no object has neither field.
	const value = JSON.parse(text) as { readonly lockfileVersion?: unknown; readonly packages?: unknown } | null;
	const packages = value?.packages;
	return {
		version: value?.lockfileVersion,
		packages:
			typeof packages === "object" && packages !== null
				? new Map(Object.entries(packages as Readonly<Record<string, LockedPackage>>))
				: undefined,
	};
}

/** The lockfile entry's fields an install must match. */
const INSTALLED_FIELDS = ["version", "resolved", "integrity", "link"] as const;

/**
 * The paths of the packages `wanted` (a `package-lock.json`'s) lists that npm did not install as listed there
 * (`installed`, its hidden lockfile's): another version, source, integrity or link, or none but for an optional one
 * npm skips on this system; and those installed that `wanted` doesn't list.
 */
export function notInstalled(
	wanted: ReadonlyMap<string, LockedPackage>,
	installed: ReadonlyMap<string, LockedPackage>,
): string[] {
	const differing: string[] = [];
	for (const [path, entry] of wanted) {
		if (path === "") continue;
		const has = installed.get(path);
		if (has === undefined ? entry.optional !== true : INSTALLED_FIELDS.some((field) => entry[field] !== has[field]))
			differing.push(path);
	}
	for (const path of installed.keys()) if (!wanted.has(path)) differing.push(path);
	return differing;
}

/**
 * The built files among `files` (what the started processes' bases load) that are older than their sources, as one
 * problem naming `npm run build` in `root` and the first few of them.
 */
async function builtProblems(files: readonly string[], root: string, context: Context): Promise<string[]> {
	const stale = await Promise.all(
		files.map(async (file) => {
			const source = await sourceOf(file, context);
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
async function sourceOf(file: string, context: Context): Promise<string | undefined> {
	for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
		if (!dir.endsWith(`${sep}dist`)) continue;
		const pkg = dirname(dir);
		const manifest = await modified(join(pkg, "package.json"));
		context.abortSignal?.throwIfAborted();
		if (manifest === undefined) continue;
		const path = join(pkg, "src", relative(dir, file));
		const extension = extname(path);
		const stem = path.slice(0, path.length - extension.length);
		for (const each of SOURCE_EXTENSIONS[extension] ?? [extension]) {
			const time = await modified(stem + each);
			context.abortSignal?.throwIfAborted();
			if (time !== undefined) return stem + each;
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
