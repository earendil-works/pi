// Git as a version control backend (`VcsBackend`): a repository's stack is its branch's commits since it left the
// default branch, newest first, after the working copy (staged, unstaged and untracked changes together, the entry
// `working`) while it has changes. A range's diff goes from the commit before its oldest end (the repository's empty
// tree before a root commit; `HEAD` before the working copy) to its newest end (the work tree for `working`).

import { appendedPath, type Context, epochNow, type FolderPath, invalid } from "@earendil-works/p4/v1";
import type { ExecutionEnv } from "@earendil-works/p4/v1/server";
import { placedFolder } from "@earendil-works/p4/v1/server";
import type { VcsBackend } from "@earendil-works/p4/v1/server/vcs";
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
} from "@earendil-works/p4/v1/vcs";
import { changedFiles, LOG_FORMAT, logRevisions, nameStatus, numStats } from "./git-parse.ts";
import { Git } from "./git-run.ts";
import { messages } from "./messages.ts";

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
	files: (env, root, range, context) => filesOf(env, new Git(env, root), root, range, context),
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

/** The files `range` changed in repository `root`, with the untracked ones when it ends at the working copy. */
async function filesOf(
	env: ExecutionEnv,
	git: Git,
	root: FolderPath,
	range: VcsRange,
	context: Context,
): Promise<ChangedFiles> {
	const { before, after } = await endsOf(git, range, context);
	const ends = after === undefined ? [before] : [before, after];
	const [statuses, counts, untracked] = await Promise.all([
		git.must(
			["diff", "--no-ext-diff", "--no-textconv", "-M", "--name-status", "-z", ...ends, "--"],
			8 * 1024 * 1024,
			context,
		),
		git.must(
			["diff", "--no-ext-diff", "--no-textconv", "-M", "--numstat", "-z", ...ends, "--"],
			8 * 1024 * 1024,
			context,
		),
		after === undefined
			? git.must(["ls-files", "--others", "--exclude-standard", "-z"], 8 * 1024 * 1024, context)
			: undefined,
	]);
	const tracked = changedFiles(nameStatus(statuses.stdout), numStats(counts.stdout));
	const added = untracked === undefined ? [] : await untrackedFiles(env, root, untracked.stdout, context);
	const files = [...tracked, ...added].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
	return { files: files.slice(0, FILES_MAX), cut: files.length > FILES_MAX || statuses.cut || counts.cut };
}

/** Untracked files whose lines are counted: past it, an untracked file shows 0 added lines until opened. */
const COUNTED_MAX = 200;

/** The largest untracked file whose lines are counted. */
const COUNTED_BYTES = 1024 * 1024;

/** The untracked files `ls-files -z` printed, as added files with their lines counted (the first `COUNTED_MAX`). */
async function untrackedFiles(
	env: ExecutionEnv,
	root: FolderPath,
	stdout: string,
	context: Context,
): Promise<ChangedFile[]> {
	const paths = stdout.split("\0").filter((path) => path !== "");
	return Promise.all(
		paths.map(async (path, index): Promise<ChangedFile> => {
			const file: ChangedFile = { path, status: "added", additions: 0, deletions: 0, binary: false };
			if (index >= COUNTED_MAX) return file;
			// The root is placed, so it has a system to join by.
			const full = appendedPath(root, path)!;
			const info = await env.fileInfo(full, context);
			if (!info.ok || info.value.kind !== "file" || info.value.size > COUNTED_BYTES) return file;
			const text = await env.readTextFile(full, context);
			if (!text.ok) return file;
			if (text.value.includes("\0")) return { ...file, binary: true };
			return { ...file, additions: lineCount(text.value) };
		}),
	);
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
