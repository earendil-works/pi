// The git backend against a real repository (`backend.ts`): a branch's stack from where it left `main`, the working
// copy first while it has changes; the files and the patch of all changes, one commit and the uncommitted ones alone
// (an untracked file as added); a range end that is no commit refused; a folder outside any repository.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { NEW_FOLDER_FILES } from "@earendil-works/pi-roam/v1/vcs";
import { GIT_BACKEND, WORKING } from "../backend.ts";

/** Runs git in `cwd` with a fixed author, so the test needs no configuration of the machine's. */
function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, {
		cwd,
		encoding: "utf8",
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "Ann",
			GIT_AUTHOR_EMAIL: "ann@example.com",
			GIT_COMMITTER_NAME: "Ann",
			GIT_COMMITTER_EMAIL: "ann@example.com",
			GIT_CONFIG_NOSYSTEM: "1",
		},
	});
}

describe("the git backend", () => {
	let root: FolderPath;
	let outside: string;
	const env = new NodeExecutionEnv({ cwd: "/" });

	before(async () => {
		// Placed as the backend places it: the temporary folder through its links (macOS's /var is /private/var).
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-git-")));
		outside = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-not-git-")));
		root = dir as FolderPath;
		git(dir, "init", "-q", "-b", "main");
		await writeFile(join(dir, "a.txt"), "one\ntwo\nthree\n");
		git(dir, "add", "-A");
		git(dir, "commit", "-qm", "Base");
		git(dir, "switch", "-qc", "topic");
		await writeFile(join(dir, "a.txt"), "one\n2\nthree\n");
		git(dir, "commit", "-qam", "Change two");
		await writeFile(join(dir, "b.txt"), "bee\n");
		git(dir, "add", "-A");
		git(dir, "commit", "-qm", "Add b");
		await writeFile(join(dir, "a.txt"), "one\n2\nthree\nfour\n");
		await writeFile(join(dir, "new.txt"), "fresh\n");
	});

	after(async () => {
		await rm(root, { recursive: true, force: true });
		await rm(outside, { recursive: true, force: true });
	});

	it("finds a repository's root, and none outside one", async () => {
		assert.equal(await GIT_BACKEND.root(env, root, context), root);
		assert.equal(await GIT_BACKEND.root(env, outside as FolderPath, context), undefined);
	});

	it("reads the stack from the working copy back to where the branch left main", async () => {
		const stack = await GIT_BACKEND.stack(env, root, context);
		assert.equal(stack.branch, "topic");
		assert.equal(stack.base?.name, "main");
		assert.deepEqual(
			stack.revisions.map((revision) => (revision.kind === "working" ? WORKING : revision.title)),
			[WORKING, "Add b", "Change two"],
		);
	});

	it("lists all changes, the untracked file as added", async () => {
		const stack = await GIT_BACKEND.stack(env, root, context);
		const range = { from: stack.revisions.at(-1)!.revision, to: WORKING };
		const { files } = await GIT_BACKEND.files(env, root, range, undefined, context);
		assert.deepEqual(
			files.map(({ path, status, additions, deletions }) => [path, status, additions, deletions]),
			[
				["a.txt", "modified", 2, 1],
				["b.txt", "added", 1, 0],
				["new.txt", "added", 1, 0],
			],
		);
	});

	it("diffs one commit against the one before it", async () => {
		const stack = await GIT_BACKEND.stack(env, root, context);
		const changeTwo = stack.revisions.find((revision) => revision.title === "Change two")!.revision;
		const range = { from: changeTwo, to: changeTwo };
		const { files } = await GIT_BACKEND.files(env, root, range, undefined, context);
		assert.deepEqual(
			files.map((file) => file.path),
			["a.txt"],
		);
		const patch = await GIT_BACKEND.patch(env, root, range, { path: "a.txt", previous: undefined }, false, context);
		assert.match(patch.text, /^-two$/m);
		assert.match(patch.text, /^\+2$/m);
		assert.doesNotMatch(patch.text, /four/);
	});

	it("diffs the uncommitted changes alone, an untracked file against nothing", async () => {
		const range = { from: WORKING, to: WORKING };
		const { files } = await GIT_BACKEND.files(env, root, range, undefined, context);
		assert.deepEqual(
			files.map((file) => file.path),
			["a.txt", "new.txt"],
		);
		const fresh = await GIT_BACKEND.patch(env, root, range, { path: "new.txt", previous: undefined }, false, context);
		assert.match(fresh.text, /^new file mode/m);
		assert.match(fresh.text, /^\+fresh$/m);
		const whole = await GIT_BACKEND.patch(env, root, range, { path: "a.txt", previous: undefined }, true, context);
		assert.match(whole.text, /^ one$/m);
		assert.match(whole.text, /^\+four$/m);
	});

	it("lists a new folder of many files as one entry, its files on asking for the folder", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-git-folders-")));
		try {
			git(dir, "init", "-q", "-b", "main");
			await mkdir(join(dir, "src"));
			await writeFile(join(dir, "src", "a.ts"), "one\n");
			git(dir, "add", "-A");
			git(dir, "commit", "-qm", "Base");
			// A new folder of generated output, two levels deep, a few files beside it, and an edit.
			await mkdir(join(dir, "out", "run"), { recursive: true });
			for (let at = 0; at < NEW_FOLDER_FILES; at++) await writeFile(join(dir, "out", "run", `${at}.json`), "{}\n");
			await writeFile(join(dir, "out", "README.md"), "runs\n");
			await writeFile(join(dir, "src", "b.ts"), "new\n");
			await writeFile(join(dir, "src", "a.ts"), "one\ntwo\n");
			const range = { from: WORKING, to: WORKING };
			const top = await GIT_BACKEND.files(env, dir as FolderPath, range, undefined, context);
			assert.deepEqual(
				top.files.map((file) => [file.path, file.additions]),
				[
					["src/a.ts", 1],
					["src/b.ts", 1],
				],
			);
			assert.deepEqual(top.folders, [{ path: "out", files: NEW_FOLDER_FILES + 1 }]);
			const inner = await GIT_BACKEND.files(env, dir as FolderPath, range, "out", context);
			assert.deepEqual(
				inner.files.map((file) => file.path),
				["out/README.md"],
			);
			assert.deepEqual(inner.folders, [{ path: "out/run", files: NEW_FOLDER_FILES }]);
			// Committed, the folder is new in the commit's range too; in a folder that existed before, it is no entry.
			git(dir, "add", "-A");
			git(dir, "commit", "-qm", "Runs");
			const head = git(dir, "rev-parse", "HEAD").trim();
			const commit = await GIT_BACKEND.files(env, dir as FolderPath, { from: head, to: head }, undefined, context);
			assert.deepEqual(commit.folders, [{ path: "out", files: NEW_FOLDER_FILES + 1 }]);
			for (let at = 0; at < NEW_FOLDER_FILES; at++)
				await writeFile(join(dir, "out", "run", `more-${at}.json`), "{}\n");
			const more = await GIT_BACKEND.files(env, dir as FolderPath, range, undefined, context);
			assert.deepEqual(more.folders, []);
			assert.equal(more.files.length, NEW_FOLDER_FILES);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("refuses a range end that is no commit", async () => {
		await assert.rejects(
			GIT_BACKEND.files(env, root, { from: "--output=x", to: WORKING }, undefined, context),
			/no revision/,
		);
		await assert.rejects(
			GIT_BACKEND.files(env, root, { from: "abcdef12", to: WORKING }, undefined, context),
			/no revision/,
		);
	});
});
