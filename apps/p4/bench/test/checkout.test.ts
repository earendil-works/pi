// The compare's checkouts (`bench/compare/checkout.ts`), on small real git repositories shaped as this one (a root
// `package.json` whose `build` only notes where it ran, a lockfile, `packages/` and `apps/p4/`), each case with its
// own repository and temporary directory: the base's scratch worktree is made beside the checkout and built; used
// again without a build; moved to a commit that changed only `apps/` without a build, to one that changed `packages/`
// with a build and no `npm ci`, to one that changed the lockfile with both; made again and built when removed by hand;
// and another worktree's registration whose path is missing survives (no prune). The head is built when its packages
// changed (tracked or untracked), not otherwise. The lock is refused while a compare holds it, taken over from a
// compare that died, and released. `describeHead` marks a dirty tree.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	describeHead,
	exists,
	lockCompare,
	prepareBase,
	prepareHead,
	repositoryOf,
	scratchOf,
} from "../compare/checkout.ts";

const run = promisify(execFile);

/** The module under test, as another process imports it. */
const CHECKOUT = fileURLToPath(new URL("../compare/checkout.ts", import.meta.url));

/** A lockfile with no dependencies, as `npm` writes it. */
const LOCK = {
	name: "fake",
	version: "1.0.0",
	lockfileVersion: 3,
	requires: true,
	packages: { "": { name: "fake", version: "1.0.0" } },
};

/** The case's directory (the repository's parent, so its scratch sibling goes with it) and the temporary one before. */
let parent: string;
const savedTmp = process.env.TMPDIR;

beforeEach(async () => {
	parent = await realpath(await mkdtemp(join(tmpdir(), "p4-bench-checkout-")));
	// The compare's state (its lock and logs) goes to the temporary directory: the case's own.
	process.env.TMPDIR = join(parent, "tmp");
	await mkdir(process.env.TMPDIR);
});

afterEach(async () => {
	if (savedTmp === undefined) delete process.env.TMPDIR;
	else process.env.TMPDIR = savedTmp;
	await rm(parent, { recursive: true, force: true });
});

/** `git` with `args` in `cwd`, as a person who commits. */
async function git(cwd: string, ...args: string[]): Promise<string> {
	const { stdout } = await run("git", ["-c", "user.name=Bench", "-c", "user.email=bench@example.com", ...args], {
		cwd,
	});
	return stdout.trim();
}

/** Writes `files` (paths relative to `repo`) and commits them all; answers the commit. */
async function commit(repo: string, files: Record<string, string>): Promise<string> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(join(repo, path, ".."), { recursive: true });
		await writeFile(join(repo, path), text);
	}
	await git(repo, "add", ".");
	await git(repo, "commit", "--quiet", "-m", "change");
	return git(repo, "rev-parse", "HEAD");
}

/** A repository shaped as this one in the case's directory, with one commit. */
async function fakeRepo(): Promise<string> {
	const repo = join(parent, "repo");
	await mkdir(repo);
	await git(repo, "init", "--quiet");
	// Each build notes the directory it ran in, in the case's directory.
	const build = `node -e "require('fs').appendFileSync('${join(parent, "builds")}', process.cwd() + '\\n')"`;
	await commit(repo, {
		"package.json": JSON.stringify({ name: "fake", version: "1.0.0", scripts: { build } }),
		"package-lock.json": JSON.stringify(LOCK),
		".gitignore": "node_modules\n",
		"packages/one/index.ts": "export const one = 1;\n",
		"apps/p4/bench/skeleton.ts": "// a bench\n",
	});
	return repo;
}

/** The directories the builds ran in, in order. */
async function builds(): Promise<string[]> {
	const text = await readFile(join(parent, "builds"), "utf8").catch(() => "");
	return text.split("\n").filter((line) => line !== "");
}

/** Puts a marker into `root`'s `node_modules`, which `npm ci` removes. */
async function mark(root: string): Promise<string> {
	const marker = join(root, "node_modules", "marker");
	await writeFile(marker, "");
	return marker;
}

/** A log that keeps what it is told. */
function logged(): { readonly lines: string[]; readonly log: (line: string) => void } {
	const lines: string[] = [];
	return { lines, log: (line) => lines.push(line) };
}

describe("the base's scratch worktree", () => {
	it("is made beside the checkout, installed and built", async () => {
		const repo = await fakeRepo();
		const sha = await git(repo, "rev-parse", "HEAD");
		const { lines, log } = logged();
		const checkout = await prepareBase(repo, "HEAD", log);
		assert.deepEqual(checkout, { sha, dir: join(`${repo}-bench-base`, "apps", "p4") });
		assert.equal(scratchOf(repo), `${repo}-bench-base`);
		assert.deepEqual(await builds(), [`${repo}-bench-base`]);
		assert.ok(await exists(join(`${repo}-bench-base`, "node_modules")));
		assert.ok(lines.some((line) => line.includes("making the scratch worktree")));
	});

	it("is used again without a build", async () => {
		const repo = await fakeRepo();
		await prepareBase(repo, "HEAD", logged().log);
		const { lines, log } = logged();
		await prepareBase(repo, "HEAD", log);
		assert.equal((await builds()).length, 1);
		assert.deepEqual(lines, []);
	});

	it("moves to a commit that changed only apps/ without a build", async () => {
		const repo = await fakeRepo();
		await prepareBase(repo, "HEAD", logged().log);
		const sha = await commit(repo, { "apps/p4/bench/runner.ts": "// another bench\n" });
		const checkout = await prepareBase(repo, "HEAD", logged().log);
		assert.equal(checkout.sha, sha);
		assert.ok(await exists(join(checkout.dir, "bench", "runner.ts")));
		assert.equal((await builds()).length, 1);
	});

	it("builds a commit that changed packages/ without installing, and installs one that changed the lockfile", async () => {
		const repo = await fakeRepo();
		await prepareBase(repo, "HEAD", logged().log);
		const marker = await mark(scratchOf(repo));
		await commit(repo, { "packages/one/index.ts": "export const one = 2;\n" });
		await prepareBase(repo, "HEAD", logged().log);
		assert.equal((await builds()).length, 2);
		assert.ok(await exists(marker), "npm ci ran");
		await commit(repo, { "package-lock.json": JSON.stringify({ ...LOCK, version: "1.0.1" }) });
		await prepareBase(repo, "HEAD", logged().log);
		assert.equal((await builds()).length, 3);
		assert.ok(!(await exists(marker)), "npm ci did not run");
	});

	it("is made again and built when removed by hand", async () => {
		const repo = await fakeRepo();
		await prepareBase(repo, "HEAD", logged().log);
		await rm(scratchOf(repo), { recursive: true, force: true });
		const checkout = await prepareBase(repo, "HEAD", logged().log);
		assert.ok(await exists(join(checkout.dir, "bench", "skeleton.ts")));
		assert.equal((await builds()).length, 2);
	});

	it("leaves another worktree's registration whose path is missing alone (round 1's prune case)", async () => {
		const repo = await fakeRepo();
		const other = join(parent, "other");
		await git(repo, "worktree", "add", "--quiet", "--detach", other, "HEAD");
		await rm(other, { recursive: true, force: true });
		await prepareBase(repo, "HEAD", logged().log);
		assert.ok((await git(repo, "worktree", "list", "--porcelain")).includes(`worktree ${other}`));
	});
});

describe("the head", () => {
	it("is built when its packages changed, tracked or untracked, and not otherwise", async () => {
		const repo = await fakeRepo();
		await run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: repo });
		await prepareHead(repo, logged().log);
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).length, 1);
		await writeFile(join(repo, "apps", "p4", "bench", "skeleton.ts"), "// edited\n");
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).length, 1);
		await writeFile(join(repo, "packages", "one", "index.ts"), "export const one = 3;\n");
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).length, 2);
		await writeFile(join(repo, "packages", "one", "new.ts"), "export const two = 2;\n");
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).length, 3);
		await writeFile(join(repo, "packages", "one", "new.ts"), "export const two = 3;\n");
		await prepareHead(repo, logged().log);
		assert.deepEqual(await builds(), [repo, repo, repo, repo]);
	});

	it("is described with its commit, marked when its tree has changes", async () => {
		const repo = await fakeRepo();
		const sha = await git(repo, "rev-parse", "HEAD");
		assert.equal(await describeHead(repo), sha);
		await writeFile(join(repo, "apps", "p4", "bench", "untracked.ts"), "// new\n");
		assert.equal(await describeHead(repo), `${sha} + changes`);
		assert.equal(await repositoryOf(join(repo, "apps", "p4")), repo);
	});
});

describe("the lock", () => {
	it("is refused while a compare holds it, taken over from one that died, and released", async () => {
		const key = join(parent, "repo");
		const script = `import { lockCompare } from ${JSON.stringify(CHECKOUT)}; lockCompare(${JSON.stringify(key)}); console.log("locked"); setInterval(() => {}, 1000);`;
		const holder = spawn(process.execPath, ["--input-type=module", "--conditions=source", "-e", script], {
			stdio: ["ignore", "pipe", "inherit"],
		});
		try {
			await new Promise<void>((resolve) => holder.stdout.on("data", () => resolve()));
			assert.throws(() => lockCompare(key), new RegExp(`a compare of ${key} is running \\(pid ${holder.pid}`));
		} finally {
			const exited = new Promise((resolve) => holder.once("exit", resolve));
			// SIGKILL: no cleanup runs, the lock stays with a dead pid in it.
			holder.kill("SIGKILL");
			await exited;
		}
		const release = lockCompare(key);
		assert.throws(() => lockCompare(key), /is running/);
		release();
		lockCompare(key)();
	});
});
