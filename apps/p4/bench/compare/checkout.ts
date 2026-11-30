// The checkouts `bench:compare` runs (ERNDL-1288): the base ref in a scratch worktree beside the comparing checkout
// (`<checkout>-bench-base`, visible and removed with the checkout's own worktree, D257), moved to the ref's commit;
// what a bench run needs built in a checkout (the packages' `dist`: p4 runs from source, but pi-ai has no source
// exports), built only when what the build reads changed; and the lock that lets one compare at a time use a
// checkout's scratch worktree and build its head.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { onEnd, runProcess } from "./process.ts";

/** A checkout's commit and its `apps/p4` directory. */
export type Checkout = { readonly sha: string; readonly dir: string };

/** `ref` of the repository at `repo` checked out in its scratch worktree and built; says what it does to `log`. */
export async function prepareBase(repo: string, ref: string, log: (line: string) => void): Promise<Checkout> {
	const sha = (await git(repo, ["rev-parse", "--verify", `${ref}^{commit}`])).trim();
	const root = scratchOf(repo);
	if (!(await exists(root))) {
		log(`base: making the scratch worktree ${root}`);
		// `--force` takes over this path's registration when the worktree was removed by hand; never `worktree prune`,
		// which would drop every other checkout's registration whose path is missing too.
		await git(repo, ["worktree", "add", "--force", "--detach", root, sha]);
	}
	await git(root, ["checkout", "--detach", "--quiet", sha]);
	const state = await buildState(root);
	if (state.kind === "stale") {
		const logFile = await startBuild(root, `base at ${sha.slice(0, 10)}`, log);
		// A person's head installs itself; the scratch installs when its lockfile changed.
		if (state.was?.lock !== state.now.lock) {
			await run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], root, logFile);
		}
		await build(root, state.now, logFile);
	}
	return { sha, dir: join(root, "apps", "p4") };
}

/** Builds the repository at `repo` as it is, uncommitted changes included, when what its build reads changed. */
export async function prepareHead(repo: string, log: (line: string) => void): Promise<void> {
	const state = await buildState(repo);
	if (state.kind === "stale") await build(repo, state.now, await startBuild(repo, "head", log));
}

/**
 * Takes the compare lock of `key` (the checkout whose scratch worktree and build the compare uses, or the head
 * directory a compare of two directories runs), held until the returned function runs or the compare ends; throws when
 * a running compare holds it. The lock of a compare that died without releasing it (its pid gone) is taken over.
 */
export function lockCompare(key: string): () => void {
	const lock = join(stateOf(key), "lock");
	mkdirSync(dirname(lock), { recursive: true });
	for (;;) {
		try {
			writeFileSync(lock, String(process.pid), { flag: "wx" });
			return onEnd(() => rmSync(lock, { force: true }));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
		const holder = Number(readFileSync(lock, "utf8"));
		// An empty file: a compare taking the lock this moment has not written its pid yet.
		if (!Number.isInteger(holder) || holder <= 0 || alive(holder)) {
			throw new Error(`bench: a compare of ${key} is running (pid ${holder}, lock ${lock}); one at a time`);
		}
		rmSync(lock, { force: true });
	}
}

/** The commit checked out at `repo`, with ` + changes` when its working tree has changes (untracked files too). */
export async function describeHead(repo: string): Promise<string> {
	const sha = (await git(repo, ["rev-parse", "HEAD"])).trim();
	const changed = (await git(repo, ["status", "--porcelain"])).trim();
	return changed === "" ? sha : `${sha} + changes`;
}

/** The root of the repository (or worktree) holding `dir`. */
export async function repositoryOf(dir: string): Promise<string> {
	return (await git(dir, ["rev-parse", "--show-toplevel"])).trim();
}

/** The scratch worktree of the checkout at `repo`: its sibling, `<repo>-bench-base`. */
export function scratchOf(repo: string): string {
	return `${repo}-bench-base`;
}

/** Whether `path` exists. */
export async function exists(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false,
	);
}

/**
 * Where the compares of `key` keep their lock and build logs: a directory of the temporary directory named after
 * `key` (none of it is code a bench runs, so the temporary directory's slower lookups, `performance.md`, do not matter).
 */
function stateOf(key: string): string {
	return join(tmpdir(), `p4-bench-compare-${createHash("sha256").update(key).digest("hex").slice(0, 12)}`);
}

/** What a checkout's last build was made from: the key of what the build reads, and the lockfile it installed. */
type Stamp = { readonly key: string; readonly lock: string };

/** Whether a checkout is built as it is now, or what its last build was made from and what it holds now. */
type BuildState =
	| { readonly kind: "built" }
	| { readonly kind: "stale"; readonly was: Stamp | undefined; readonly now: Stamp };

/**
 * The build state of the checkout at `root`, by its stamp. The stamp lives in `node_modules`, so `npm ci` and a
 * worktree removed by hand take it along.
 */
async function buildState(root: string): Promise<BuildState> {
	const was = await readFile(stampFileOf(root), "utf8").then(
		// The stamp this module wrote.
		(text) => JSON.parse(text) as Stamp,
		() => undefined,
	);
	const now = await stampOf(root);
	return was?.key === now.key ? { kind: "built" } : { kind: "stale", was, now };
}

/** Where the stamp of the checkout at `root` lives. */
function stampFileOf(root: string): string {
	return join(root, "node_modules", ".bench", "built");
}

/**
 * Starts a build of the checkout at `root` (`name` in `log`): removes its stamp, so a build that fails half way is
 * made again; answers the build's log file.
 */
async function startBuild(root: string, name: string, log: (line: string) => void): Promise<string> {
	const logFile = join(stateOf(root), "build.log");
	await mkdir(dirname(logFile), { recursive: true });
	log(`${name}: building ${root} (log: ${logFile})`);
	await rm(stampFileOf(root), { force: true });
	return logFile;
}

/** Builds the checkout at `root` (the packages' `dist`) and stamps it with `stamp`. */
async function build(root: string, stamp: Stamp, logFile: string): Promise<void> {
	await run("npm", ["run", "build"], root, logFile);
	await mkdir(dirname(stampFileOf(root)), { recursive: true });
	await writeFile(stampFileOf(root), JSON.stringify(stamp));
}

/**
 * The stamp of the checkout at `root` as it is now: the root build reads `packages/` and the lockfile, so the key
 * covers their committed trees, their uncommitted changes and the untracked files under `packages/` (with contents).
 */
async function stampOf(root: string): Promise<Stamp> {
	const [packages, lock] = (await git(root, ["rev-parse", "HEAD:packages", "HEAD:package-lock.json"]))
		.trim()
		.split("\n");
	const hash = createHash("sha256").update(`${packages}\n${lock}\n`);
	hash.update(await git(root, ["diff", "HEAD", "--binary", "--", "packages", "package-lock.json"]));
	const untracked = (await git(root, ["ls-files", "--others", "--exclude-standard", "-z", "--", "packages"]))
		.split("\0")
		.filter((path) => path !== "")
		.toSorted();
	for (const path of untracked) hash.update(`\0${path}\0`).update(await readFile(join(root, path)));
	const lockFile = await readFile(join(root, "package-lock.json"));
	return { key: hash.digest("hex"), lock: createHash("sha256").update(lockFile).digest("hex") };
}

/** Whether a process `pid` runs (one of another user counts: signalling it is refused, not unknown). */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

/** `git` with `args` in `cwd`: its standard output. */
function git(cwd: string, args: readonly string[]): Promise<string> {
	return run("git", args, cwd);
}

/** How long one step of a build (`npm ci`, `npm run build`, a git command) may take before it is stopped. */
const STEP_LIMIT_MS = 20 * 60_000;

/**
 * Runs `command` in `cwd` with this Node first on the `PATH` (`npm` included) and answers its standard output; with
 * `logFile`, both outputs are appended there. Throws with the output's tail when it fails or runs out of time.
 */
async function run(command: string, args: readonly string[], cwd: string, logFile?: string): Promise<string> {
	const env = { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}` };
	const finished = await runProcess(command, args, {
		cwd,
		env,
		limitMs: STEP_LIMIT_MS,
		...(logFile === undefined ? {} : { logFile }),
	});
	if (finished.kind === "exited" && finished.code === 0) return finished.stdout;
	const how = finished.kind === "exited" ? `failed (${finished.code})` : "ran out of time";
	throw new Error(`bench: ${command} ${args.join(" ")} in ${cwd} ${how}:\n${finished.tail}`);
}
