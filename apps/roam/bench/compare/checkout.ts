// The checkouts `bench:compare` runs (ERNDL-1288): the base ref in a scratch worktree beside the comparing checkout
// (`<checkout>-bench-base`, visible and removed with the checkout's own worktree), moved to the ref's commit, which it
// is used only while it is this repository's own detached worktree with no change of any file; what a bench run needs
// built in a checkout (the packages' `dist`: Pi Roam runs from source, but pi-ai has no source exports), built again
// only when the checkout's commit or any of its files changed; and the locks that let one compare at a time use a
// checkout.

import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/chord/context";
import { type ProcessLock, processLock } from "@earendil-works/chord/workers/child";
import { outputOf, runProcess } from "./process.ts";

/** A checkout's commit and its `apps/roam` directory. */
export type Checkout = { readonly sha: string; readonly dir: string };

/**
 * Takes the compare lock of each of `paths` (the checkouts and directories a compare uses: a side directory as
 * `checkoutOf` maps it), or throws naming the first another compare holds. A lock is the kernel's (Chord's
 * `processLock`: an abstract socket on Linux), named by the path's canonical form, so neither the temporary directory
 * nor how the path was spelled matters, and it ends with its holder. The returned function releases them.
 */
export async function lockCheckouts(paths: readonly string[]): Promise<() => Promise<void>> {
	const held: ProcessLock[] = [];
	const release = async () => {
		for (const lock of held.splice(0)) await lock.release();
	};
	try {
		// Two paths of one checkout (a head and a base directory both in it) take its lock once.
		const names = new Map<string, string>();
		for (const path of paths) names.set(`pi-roam-bench-compare:${await canonical(path)}`, path);
		for (const [name, path] of names) {
			// A held lock is refused at once: a compare does not wait for another.
			const refused = withAbortSignal(AbortSignal.timeout(1), BACKGROUND_CONTEXT);
			held.push(
				await processLock(name, refused).catch((error: unknown) => {
					throw new Error(`bench: another compare uses ${path}; one at a time`, { cause: error });
				}),
			);
		}
	} catch (error) {
		await release();
		throw error;
	}
	return release;
}

/** `ref` of the repository at `repo` checked out in its scratch worktree and built; says what it does to `log`. */
export async function prepareBase(repo: string, ref: string, log: (line: string) => void): Promise<Checkout> {
	const sha = (await git(repo, ["rev-parse", "--verify", `${ref}^{commit}`])).trim();
	const root = scratchOf(repo);
	const made = await lstat(root).then(
		() => true,
		() => false,
	);
	if (made) {
		await ownScratch(repo, root);
	} else {
		log(`base: making the scratch worktree ${root}`);
		// `--force` takes over this path's registration when the worktree was removed by hand; never `worktree prune`,
		// which would drop every other checkout's registration whose path is missing too.
		await git(repo, ["worktree", "add", "--force", "--detach", root, sha]);
	}
	await git(root, ["checkout", "--detach", "--quiet", sha]);
	const was = await stampOf(root);
	// The scratch has no change of any file (`ownScratch`): its commit and lockfile are all a build reads.
	const now: Stamp = { key: sha, lock: await lockfileHash(root) };
	if (was?.key !== now.key) {
		const logFile = await startBuild(root, `base at ${sha.slice(0, 10)}`, log);
		if (was?.lock !== now.lock) {
			await runChecked("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], root, logFile);
		}
		await runChecked("npm", ["run", "build"], root, logFile);
		await unchangedBy("its build", root);
		await stamp(root, now);
	}
	return { sha, dir: join(root, "apps", "roam") };
}

/** Builds the repository at `repo` as it is, uncommitted changes included, when its commit or a file changed. */
export async function prepareHead(repo: string, log: (line: string) => void): Promise<void> {
	if ((await stampOf(repo))?.key === (await headKey(repo))) return;
	const logFile = await startBuild(repo, "head", log);
	await runChecked("npm", ["run", "build"], repo, logFile);
	// What the build regenerated is part of the checkout it leaves: the key is taken after it.
	await stamp(repo, { key: await headKey(repo), lock: await lockfileHash(repo) });
}

/** The commit checked out at `repo`, with ` + changes` when its working tree has changes (untracked files too). */
export async function describeHead(repo: string): Promise<string> {
	const sha = (await git(repo, ["rev-parse", "HEAD"])).trim();
	const changed = (await git(repo, ["status", "--porcelain", "--untracked-files=all"])).trim();
	return changed === "" ? sha : `${sha} + changes`;
}

/** The root of the repository (or worktree) holding `dir`. */
export async function repositoryOf(dir: string): Promise<string> {
	return (await git(dir, ["rev-parse", "--show-toplevel"])).trim();
}

/**
 * What a compare locks for the side directory `dir`: the checkout that holds it when `dir` is a checkout's `apps/roam`
 * (so `--head <repo>/apps/roam` and the default head, or `--base <scratch>/apps/roam` and the ref's scratch, lock the
 * same), else `dir` itself (a directory prepared apart, as the compare's tests' fixtures).
 */
export async function checkoutOf(dir: string): Promise<string> {
	const top = await outputOf("git", ["rev-parse", "--show-toplevel"], { cwd: dir, limitMs: STEP_LIMIT_MS });
	if (top.finished.kind !== "exited" || top.finished.code !== 0) return dir;
	const root = top.stdout.trim();
	// A checkout with no `apps/roam` (a fixture in another project's repository) holds no Pi Roam side.
	const app = await realpath(join(root, "apps", "roam")).catch(() => undefined);
	return app === (await canonical(dir)) ? root : dir;
}

/** The scratch worktree of the checkout at `repo`: its sibling, `<repo>-bench-base`. */
export function scratchOf(repo: string): string {
	return `${repo}-bench-base`;
}

/** `path` with every symbolic link resolved; for a path not made yet, its parent's resolved and its own name. */
async function canonical(path: string): Promise<string> {
	return realpath(path).catch(async () => join(await realpath(dirname(path)), basename(path)));
}

/**
 * Throws unless the path `root` is the repository `repo`'s own scratch: not a symbolic link (an alias could lead to
 * another worktree, which the checkout would then move), the worktree `repo` registered for that very path
 * (`occupiedByScratch`: not a clone, another worktree moved there or another repository's checkout), detached, not
 * sparse (files of its commit missing on disk would pass a clean status), and with no change of any file, tracked or
 * untracked (a local edit would survive the checkout and be measured as the commit). Nothing is discarded: the error
 * says how to look and how to have it made again.
 */
async function ownScratch(repo: string, root: string): Promise<void> {
	const remake = `remove it (git -C ${repo} worktree remove --force ${root}) to have it made again`;
	if ((await lstat(root)).isSymbolicLink()) {
		throw new Error(`bench: ${root} is a symbolic link, not this repository's scratch worktree; remove the link`);
	}
	if (!(await occupiedByScratch(repo, root))) {
		throw new Error(
			`bench: ${root} is not this repository's scratch worktree (not the worktree registered for this path); move ` +
				`it aside, then the compare makes the scratch again`,
		);
	}
	const branch = await outputOf("git", ["symbolic-ref", "-q", "HEAD"], { cwd: root });
	if (branch.finished.kind === "exited" && branch.finished.code === 0) {
		throw new Error(
			`bench: ${root} has a branch checked out (${branch.stdout.trim()}), not a detached commit; ${remake}`,
		);
	}
	const skipped = (await git(root, ["ls-files", "-t"])).split("\n").some((line) => line.startsWith("S "));
	if (skipped) throw new Error(`bench: ${root} is a sparse checkout: files of its commit are not on disk; ${remake}`);
	await unchangedBy("someone", root);
}

/**
 * Whether the checkout at the path `root` is the worktree of `repo` registered for that very path: its own git
 * directory is one of `repo`'s worktree directories, and that registration points back to `root`'s `.git`. A
 * registration outlives a scratch removed by hand, so a path that a registration names may hold another checkout (a
 * clone, another worktree moved there); only the occupant's own git directory tells. A directory inside another
 * worktree finds that worktree's git directory, whose registration points back elsewhere.
 */
async function occupiedByScratch(repo: string, root: string): Promise<boolean> {
	const asked = await outputOf("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, limitMs: STEP_LIMIT_MS });
	if (asked.finished.kind !== "exited" || asked.finished.code !== 0) return false;
	const gitDir = await realpath(asked.stdout.trim());
	const common = await realpath(
		await git(repo, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).then((text) => text.trim()),
	);
	const inThisRepository = dirname(gitDir) === join(common, "worktrees");
	// The registration's pointer back to its worktree's `.git` file, as git wrote it: absolute, or relative to the
	// registration's directory (`worktree.useRelativePaths`, Git 2.48 and later).
	const back = await readFile(join(gitDir, "gitdir"), "utf8").then(
		(text) => realpath(resolve(gitDir, text.trim())).catch(() => undefined),
		() => undefined,
	);
	const pointsBack = back === join(await realpath(root), ".git");
	return inThisRepository && pointsBack;
}

/** Throws unless the checkout at `root` has no change of any file, tracked or untracked; `by` names the culprit. */
async function unchangedBy(by: string, root: string): Promise<void> {
	const changed = (await git(root, ["status", "--porcelain", "--untracked-files=all"])).trim();
	if (changed === "") return;
	throw new Error(
		`bench: the scratch worktree ${root} has changes made by ${by}, so it is no longer its commit; the compare never ` +
			`discards them: look (git -C ${root} status), then remove it (git worktree remove --force ${root}) to have ` +
			`it made again:\n${changed}`,
	);
}

/**
 * The key of the checkout at `repo` as it is now, for its head build: its commit, the diff of every tracked file
 * against it, and every untracked file not ignored, with its contents. Any change of a file the build may read
 * (sources, the root `package.json`, `tsconfig.base.json`, `scripts/`) changes it.
 */
async function headKey(repo: string): Promise<string> {
	const hash = createHash("sha256").update(`${(await git(repo, ["rev-parse", "HEAD"])).trim()}\n`);
	hash.update(await git(repo, ["diff", "HEAD", "--binary"]));
	const untracked = (await git(repo, ["ls-files", "--others", "--exclude-standard", "-z"]))
		.split("\0")
		.filter((path) => path !== "")
		.toSorted();
	for (const path of untracked) hash.update(`\0${path}\0`).update(await readFile(join(repo, path)));
	return hash.digest("hex");
}

/** What a checkout's last build was made from: the key of what it held, and the lockfile it was installed from. */
type Stamp = { readonly key: string; readonly lock: string };

/** Where the stamp of the checkout at `root` lives: in `node_modules`, which `npm ci` and a removed worktree remove. */
function stampFileOf(root: string): string {
	return join(root, "node_modules", ".bench", "built");
}

/** The stamp of the checkout at `root`'s last build, if it has one. */
function stampOf(root: string): Promise<Stamp | undefined> {
	return readFile(stampFileOf(root), "utf8").then(
		// The stamp this module wrote.
		(text) => JSON.parse(text) as Stamp,
		() => undefined,
	);
}

/** Stamps the checkout at `root` as built from `value`. */
async function stamp(root: string, value: Stamp): Promise<void> {
	await mkdir(dirname(stampFileOf(root)), { recursive: true });
	await writeFile(stampFileOf(root), JSON.stringify(value));
}

/** The hash of the checkout at `root`'s lockfile. */
async function lockfileHash(root: string): Promise<string> {
	return createHash("sha256")
		.update(await readFile(join(root, "package-lock.json")))
		.digest("hex");
}

/**
 * Starts a build of the checkout at `root` (`name` in `log`): removes its stamp, so a build that fails half way is
 * made again; answers the build's log file.
 */
async function startBuild(root: string, name: string, log: (line: string) => void): Promise<string> {
	const logFile = join(
		tmpdir(),
		`pi-roam-bench-build-${createHash("sha256").update(root).digest("hex").slice(0, 12)}.log`,
	);
	log(`${name}: building ${root} (log: ${logFile})`);
	await rm(stampFileOf(root), { force: true });
	return logFile;
}

/** `git` with `args` in `cwd`: its standard output. */
async function git(cwd: string, args: readonly string[]): Promise<string> {
	const { finished, stdout } = await outputOf("git", args, { cwd, env: withNode(), limitMs: STEP_LIMIT_MS });
	checked("git", args, cwd, finished);
	return stdout;
}

/** How long one step of a build (`npm ci`, `npm run build`, a git command) may take before it is stopped. */
const STEP_LIMIT_MS = 20 * 60_000;

/** Runs `command` in `cwd` with its output appended to `logFile`; throws with its output's tail unless it succeeded. */
async function runChecked(command: string, args: readonly string[], cwd: string, logFile: string): Promise<void> {
	checked(
		command,
		args,
		cwd,
		await runProcess(command, args, { cwd, env: withNode(), logFile, limitMs: STEP_LIMIT_MS }),
	);
}

/** The environment with this Node first on the `PATH` (`npm` included). */
function withNode(): NodeJS.ProcessEnv {
	return { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}` };
}

/** Throws with the tail of `command`'s output unless it `finished` with exit code 0. */
function checked(
	command: string,
	args: readonly string[],
	cwd: string,
	finished: Awaited<ReturnType<typeof runProcess>>,
): void {
	if (finished.kind === "exited" && finished.code === 0) return;
	const how = finished.kind === "exited" ? `failed (${finished.code})` : "ran out of time";
	throw new Error(`bench: ${command} ${args.join(" ")} in ${cwd} ${how}:\n${finished.tail}`);
}
