// Git as a version control backend (`VcsBackend`): a repository's stack is its branch's commits since it left the
// default branch, newest first, after the working copy (staged, unstaged and untracked changes together, the entry
// `working`) while it has changes. A range's diff goes from the commit before its oldest end (the repository's empty
// tree before a root commit; `HEAD` before the working copy) to its newest end (the work tree for `working`). A folder
// the range made with many files (generated output, a copied tree) is one entry in place of its files
// (`new-folders.ts`).

import { appendedPath, type Context, epochNow, type FolderPath, invalid } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { placedFolder } from "@earendil-works/pi-roam/v1/server";
import type { VcsBackend } from "@earendil-works/pi-roam/v1/server/vcs";
import {
	type ChangedFile,
	type ChangedFiles,
	FILES_MAX,
	type FilePatch,
	PATCH_MAX,
	type Revision,
	STACK_MAX,
	type Stack,
	type VcsRange,
} from "@earendil-works/pi-roam/v1/vcs";
import { changedFiles, LOG_FORMAT, logRevisions, nameStatus, numStats } from "./git-parse.ts";
import { Git } from "./git-run.ts";
import { messages } from "./messages.ts";
import { grouped, innermostOf, newFolderCandidates, underAny } from "./new-folders.ts";

/** The working copy's revision id: not a commit, so no hash can be it. */
export const WORKING = "working";

/** The git backend. */
export const GIT_BACKEND: VcsBackend = {
	name: "git",
	priority: 0,
	root: async (env, folder, context) => {
		const out = await new Git(env, folder).run(["rev-parse", "--show-toplevel"], 64 * 1024, context);
		if (out.exitCode !== 0) return undefined;
		const placed = await placedFolder(env, out.stdout.trim(), context);
		return placed.ok ? placed.value : undefined;
	},
	stack: (env, root, context) => stackOf(new Git(env, root), root, context),
	files: (env, root, range, folder, context) => filesOf(env, new Git(env, root), root, range, folder, context),
	patch: (env, root, range, file, full, context) => patchOf(new Git(env, root), range, file, full, context),
};

/** The candidates for a repository's default branch after `origin/HEAD`, in order. */
const BASE_CANDIDATES = ["origin/main", "origin/master", "main", "master"];

/** Repository `root`'s stack (see the file's head). */
async function stackOf(git: Git, root: FolderPath, context: Context): Promise<Stack> {
	const [branchOut, head, dirty] = await Promise.all([
		git.run(["symbolic-ref", "--quiet", "--short", "HEAD"], 4096, context),
		git.run(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], 4096, context),
		git.run(["status", "--porcelain", "-z", "--untracked-files=normal"], 1, context),
	]);
	const branch = branchOut.exitCode === 0 ? branchOut.stdout.trim() : "";
	const working: Revision[] =
		dirty.stdout.length > 0
			? [{ revision: WORKING, kind: "working", short: "", title: "", author: "", at: epochNow() }]
			: [];
	if (head.exitCode !== 0) return { root, backend: "git", branch, base: null, revisions: working, cut: false };
	const base = await baseOf(git, branch, context);
	const span = base === null ? ["HEAD"] : [`${base.revision}..HEAD`];
	const log = await git.must(
		["log", LOG_FORMAT, "-n", String(STACK_MAX + 1), ...span, "--"],
		4 * 1024 * 1024,
		context,
	);
	const commits = logRevisions(log.stdout);
	const cut = commits.length > STACK_MAX;
	return { root, backend: "git", branch, base, revisions: [...working, ...commits.slice(0, STACK_MAX)], cut };
}

/**
 * Where the branch left the default branch: the default branch's name (`origin/HEAD`'s, else the first of
 * `BASE_CANDIDATES` that exists) and the merge base with it; none without one.
 */
async function baseOf(
	git: Git,
	branch: string,
	context: Context,
): Promise<{ readonly name: string; readonly revision: string } | null> {
	const origin = await git.run(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], 4096, context);
	const named = origin.exitCode === 0 ? [origin.stdout.trim()] : [];
	for (const name of [...named, ...BASE_CANDIDATES]) {
		// The branch is no base of itself: on a local `main` alone, its review reaches back through its history.
		if (name === branch) continue;
		const exists = await git.run(["rev-parse", "--verify", "--quiet", `${name}^{commit}`], 4096, context);
		if (exists.exitCode !== 0) continue;
		const merge = await git.run(["merge-base", "HEAD", name], 4096, context);
		if (merge.exitCode !== 0) continue;
		return { name, revision: merge.stdout.trim() };
	}
	return null;
}

/** The ends of a range's diff: the tree before it, and its newest commit (none: the work tree). */
type DiffEnds = { readonly before: string; readonly after: string | undefined };

/** A commit's id as a range names it: hexadecimal, so no argument of git's reads it as an option. */
const COMMIT_ID = /^[0-9a-f]{4,64}$/;

/** The ends of `range`'s diff (see the file's head); refused for an end that names no commit. */
async function endsOf(git: Git, { from, to }: VcsRange, context: Context): Promise<DiffEnds> {
	for (const end of [from, to]) if (end !== WORKING && !COMMIT_ID.test(end)) throw badRevision(end);
	const after = to === WORKING ? undefined : to;
	const before = from === WORKING ? "HEAD" : `${from}^`;
	const found = await git.run(["rev-parse", "--verify", "--quiet", `${before}^{commit}`], 4096, context);
	if (found.exitCode === 0) return { before: found.stdout.trim(), after };
	// The commit before a root commit (or before the working copy of a repository without one): the empty tree.
	if (from !== WORKING) {
		const exists = await git.run(["rev-parse", "--verify", "--quiet", `${from}^{commit}`], 4096, context);
		if (exists.exitCode !== 0) throw badRevision(from);
	}
	const empty = await git.must(["hash-object", "-t", "tree", "/dev/null"], 4096, context);
	return { before: empty.stdout.trim(), after };
}

/**
 * The files `range` changed in repository `root` (`folder`: under it alone), with the untracked ones when it ends at
 * the working copy, a new folder of many files as one entry.
 */
async function filesOf(
	env: ExecutionEnv,
	git: Git,
	root: FolderPath,
	range: VcsRange,
	folder: string | undefined,
	context: Context,
): Promise<ChangedFiles> {
	const { before, after } = await endsOf(git, range, context);
	const ends = after === undefined ? [before] : [before, after];
	const paths = folder === undefined ? [] : [folder];
	const [statuses, counts, untracked] = await Promise.all([
		git.must(
			["diff", "--no-ext-diff", "--no-textconv", "-M", "--name-status", "-z", ...ends, "--", ...paths],
			8 * 1024 * 1024,
			context,
		),
		git.must(
			["diff", "--no-ext-diff", "--no-textconv", "-M", "--numstat", "-z", ...ends, "--", ...paths],
			8 * 1024 * 1024,
			context,
		),
		after === undefined
			? git.must(["ls-files", "--others", "--exclude-standard", "-z", "--", ...paths], 8 * 1024 * 1024, context)
			: undefined,
	]);
	const tracked = changedFiles(nameStatus(statuses.stdout), numStats(counts.stdout));
	const fresh = untracked === undefined ? [] : untracked.stdout.split("\0").filter((path) => path !== "");
	const all = [...tracked, ...fresh.map((path): ChangedFile => ({ ...ADDED, path }))];
	const shown = grouped(all, await newFolders(git, before, all, folder, context));
	const files = await counted(env, root, shown.files, new Set(fresh), context);
	files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
	return {
		files: files.slice(0, FILES_MAX),
		folders: shown.folders.slice(0, FILES_MAX),
		cut: files.length > FILES_MAX || shown.folders.length > FILES_MAX || statuses.cut || counts.cut,
	};
}

/** An untracked file before its lines are counted. */
const ADDED: Omit<ChangedFile, "path"> = { status: "added", additions: 0, deletions: 0, binary: false };

/**
 * The topmost folders under `within` that tree `before` has none of, among those holding at least `NEW_FOLDER_FILES`
 * of `files`, all added (`newFolderCandidates`), with their counts. Asked depth by depth from the top: `ls-tree` given
 * a folder and one inside it answers the inner one alone, and a new folder's inner ones need no asking.
 */
async function newFolders(
	git: Git,
	before: string,
	files: readonly ChangedFile[],
	within: string | undefined,
	context: Context,
): Promise<ReadonlyMap<string, number>> {
	const byDepth = newFolderCandidates(files, within);
	const found = new Map<string, number>();
	for (const candidates of byDepth) {
		const asked = [...candidates.keys()].filter((path) => !underAny(path, found));
		if (asked.length === 0) continue;
		const out = await git.must(
			["ls-tree", "-d", "--name-only", "-z", before, "--", ...asked],
			4 * 1024 * 1024,
			context,
		);
		const existed = new Set(out.stdout.split("\0"));
		for (const path of asked) if (!existed.has(path)) found.set(path, candidates.get(path)!);
	}
	return innermostOf(found, byDepth);
}

/** Untracked files whose lines are counted: past it, an untracked file shows 0 added lines until opened. */
const COUNTED_MAX = 200;

/** The largest untracked file whose lines are counted. */
const COUNTED_BYTES = 1024 * 1024;

/** How many untracked files are read at once: each read is a call to the machine, of up to `COUNTED_BYTES`. */
const COUNTED_AT_ONCE = 8;

/**
 * `files` with the lines of the first `COUNTED_MAX` of them that are `untracked` counted (git counts the tracked
 * ones), read `COUNTED_AT_ONCE` at a time.
 */
async function counted(
	env: ExecutionEnv,
	root: FolderPath,
	files: readonly ChangedFile[],
	untracked: ReadonlySet<string>,
	context: Context,
): Promise<ChangedFile[]> {
	const result = [...files];
	const reads = result.flatMap((file, index) => (untracked.has(file.path) ? [index] : [])).slice(0, COUNTED_MAX);
	let next = 0;
	const reader = async () => {
		for (let at = next++; at < reads.length; at = next++) {
			const index = reads[at]!;
			result[index] = await withLines(env, root, result[index]!, context);
		}
	};
	await Promise.all(Array.from({ length: Math.min(COUNTED_AT_ONCE, reads.length) }, reader));
	return result;
}

/** Untracked file `file` with its lines counted, or as it is when it is no small text file. */
async function withLines(
	env: ExecutionEnv,
	root: FolderPath,
	file: ChangedFile,
	context: Context,
): Promise<ChangedFile> {
	// The root is placed, so it has a system to join by.
	const full = appendedPath(root, file.path)!;
	const info = await env.fileInfo(full, context);
	if (!info.ok || info.value.kind !== "file" || info.value.size > COUNTED_BYTES) return file;
	const text = await env.readTextFile(full, context);
	if (!text.ok) return file;
	if (text.value.includes("\0")) return { ...file, binary: true };
	return { ...file, additions: lineCount(text.value) };
}

/** How many lines `text` has as a diff counts them (a last line without a newline counts). */
function lineCount(text: string): number {
	if (text === "") return 0;
	let count = 0;
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count++;
	return text.endsWith("\n") ? count : count + 1;
}

/** As many context lines as any file has: the whole file. */
const WHOLE_FILE = "--unified=1000000000";

/** File `file`'s patch for `range`; an untracked file's against nothing. */
async function patchOf(
	git: Git,
	range: VcsRange,
	file: { readonly path: string; readonly previous: string | undefined },
	full: boolean,
	context: Context,
): Promise<FilePatch> {
	const { before, after } = await endsOf(git, range, context);
	const context_ = full ? WHOLE_FILE : "--unified=3";
	const flags = ["--no-color", "--no-ext-diff", "--no-textconv", "-M", context_];
	if (after === undefined) {
		const untracked = await git.must(
			["ls-files", "--others", "--exclude-standard", "-z", "--", file.path],
			64 * 1024,
			context,
		);
		if (untracked.stdout !== "") {
			// `--no-index` exits 1 when the files differ: that is its answer, not a failure.
			const out = await git.run(["diff", "--no-index", ...flags, "--", "/dev/null", file.path], PATCH_MAX, context);
			if (out.exitCode > 1)
				throw invalid("args", `git diff: ${out.stderr}`, { message: messages.message("failed", out.stderr) });
			return { text: out.stdout, cut: out.cut };
		}
	}
	const ends = after === undefined ? [before] : [before, after];
	const paths = file.previous === undefined ? [file.path] : [file.previous, file.path];
	const out = await git.must(["diff", ...flags, ...ends, "--", ...paths], PATCH_MAX, context);
	return { text: out.cut ? out.stdout.slice(0, out.stdout.lastIndexOf("\n") + 1) : out.stdout, cut: out.cut };
}

/** The refusal of a range end that is no revision of the repository. */
function badRevision(revision: string) {
	return invalid("args", `git: ${revision} is no revision of this repository`, {
		message: messages.message("badRevision"),
	});
}
