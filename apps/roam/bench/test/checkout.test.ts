// The compare's checkouts (`bench/compare/checkout.ts`), on small real git repositories shaped as this one (a root
// `package.json` whose `build` runs a tracked `build.cjs` that notes where it ran and its version, a lockfile,
// `packages/` and `apps/roam/`), each case with its own repository and temporary directory. The base's scratch worktree
// is made beside the checkout and built; used again without a build; moved to a new commit and built, installed only
// when the lockfile changed; made again and built when removed by hand; refused, and left as it is, when a file in it
// changed (tracked or untracked), when the path holds a plain directory or an ordinary checkout, is an alias of
// another worktree, holds a clone, another worktree moved or another repository's worktree made at the path a stale
// registration names (each keeps its commit, nothing built) or became sparse, when the scratch has a branch, and when
// its build changed its committed files; used again when its registration points back by a relative path, as Git 2.48
// writes it; another worktree's registration whose path is missing survives (no prune). A side directory that is
// a checkout's `apps/roam` maps to that checkout, any other to itself (one in another project's repository too). The head
// is built when its commit or any file changed, the build script outside `packages/` included, and not otherwise. The
// lock is the kernel's: refused while another process holds it, whatever that process's temporary directory or the
// path's spelling, taken once for a checkout named twice, and free once its holder died. `describeHead` marks a dirty
// tree.

import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	checkoutOf,
	describeHead,
	lockCheckouts,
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
	parent = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-bench-checkout-")));
	// The builds' logs go to the temporary directory: the case's own.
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

/**
 * The build script of the repositories: notes the directory it ran in and its `version` in the case's directory, and,
 * with `writes`, writes that tracked file as a generator would.
 */
function buildScript(version: string, writes?: string): string {
	const note = `require("fs").appendFileSync(${JSON.stringify(join(parent, "builds"))}, process.cwd() + " ${version}\\n");`;
	return writes === undefined ? note : `${note}\nrequire("fs").writeFileSync(${JSON.stringify(writes)}, "generated");`;
}

/** A repository shaped as this one in the case's directory, with one commit; its build runs `build.cjs`. */
async function fakeRepo(build = buildScript("A")): Promise<string> {
	const repo = join(parent, "repo");
	await mkdir(repo);
	await git(repo, "init", "--quiet");
	await commit(repo, {
		"package.json": JSON.stringify({ name: "fake", version: "1.0.0", scripts: { build: "node build.cjs" } }),
		"package-lock.json": JSON.stringify(LOCK),
		"build.cjs": build,
		".gitignore": "node_modules\n",
		"packages/one/index.ts": "export const one = 1;\n",
		"apps/roam/bench/skeleton.ts": "// a bench\n",
	});
	return repo;
}

/** Whether `path` exists. */
function exists(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false,
	);
}

/** The builds that ran, in order: the directory each ran in and its version. */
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
		assert.deepEqual(checkout, { sha, dir: join(`${repo}-bench-base`, "apps", "roam") });
		assert.equal(scratchOf(repo), `${repo}-bench-base`);
		assert.deepEqual(await builds(), [`${repo}-bench-base A`]);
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

	it("moves to a new commit and builds it, installing only when the lockfile changed", async () => {
		const repo = await fakeRepo();
		await prepareBase(repo, "HEAD", logged().log);
		const marker = await mark(scratchOf(repo));
		const sha = await commit(repo, { "build.cjs": buildScript("B") });
		const checkout = await prepareBase(repo, "HEAD", logged().log);
		assert.equal(checkout.sha, sha);
		assert.equal((await builds()).at(-1), `${scratchOf(repo)} B`);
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

	it("is refused, and left as it is, when a file in it changed, tracked or untracked", async () => {
		const repo = await fakeRepo();
		await prepareBase(repo, "HEAD", logged().log);
		const bench = join(scratchOf(repo), "apps", "roam", "bench", "skeleton.ts");
		await writeFile(bench, "// altered\n");
		await assert.rejects(prepareBase(repo, "HEAD", logged().log), /has changes made by someone/);
		assert.equal(await readFile(bench, "utf8"), "// altered\n");
		await git(scratchOf(repo), "checkout", "--", ".");
		await writeFile(join(scratchOf(repo), "apps", "roam", "bench", "extra.ts"), "// untracked\n");
		await assert.rejects(prepareBase(repo, "HEAD", logged().log), /has changes made by someone/);
	});

	it("is refused when the path holds a plain directory or an ordinary checkout, or the scratch has a branch", async () => {
		const repo = await fakeRepo();
		await mkdir(scratchOf(repo));
		await assert.rejects(prepareBase(repo, "HEAD", logged().log), /is not this repository's scratch worktree/);
		await git(scratchOf(repo), "init", "--quiet");
		await assert.rejects(prepareBase(repo, "HEAD", logged().log), /is not this repository's scratch worktree/);
		await rm(scratchOf(repo), { recursive: true, force: true });
		await prepareBase(repo, "HEAD", logged().log);
		await git(scratchOf(repo), "switch", "--quiet", "-c", "mine");
		await assert.rejects(prepareBase(repo, "HEAD", logged().log), /has a branch checked out/);
	});

	it("is refused when its build changed its committed files", async () => {
		const repo = await fakeRepo(buildScript("A", "packages/one/index.ts"));
		await assert.rejects(prepareBase(repo, "HEAD", logged().log), /has changes made by its build/);
	});

	it("leaves another worktree's registration whose path is missing alone (no prune)", async () => {
		const repo = await fakeRepo();
		const other = join(parent, "other");
		await git(repo, "worktree", "add", "--quiet", "--detach", other, "HEAD");
		await rm(other, { recursive: true, force: true });
		await prepareBase(repo, "HEAD", logged().log);
		assert.ok((await git(repo, "worktree", "list", "--porcelain")).includes(`worktree ${other}`));
	});
});

describe("the scratch's identity", () => {
	it("is refused when the path is an alias of another worktree, which keeps its commit", async () => {
		const repo = await fakeRepo();
		const first = await git(repo, "rev-parse", "HEAD");
		await commit(repo, { "build.cjs": buildScript("B") });
		const other = join(parent, "other");
		await git(repo, "worktree", "add", "--quiet", "--detach", other, first);
		await symlink(other, scratchOf(repo));
		await assert.rejects(prepareBase(repo, "HEAD", logged().log), /is a symbolic link/);
		assert.equal(await git(other, "rev-parse", "HEAD"), first);
	});

	it("is refused when another checkout occupies the path its registration names, which keeps its commit", async () => {
		// A scratch removed by hand leaves its registration; a clone, another worktree moved there, or another repository's
		// worktree made there, is not the scratch.
		for (const occupant of ["clone", "moved worktree", "another repository's worktree"] as const) {
			const repo = await fakeRepo();
			const first = await git(repo, "rev-parse", "HEAD");
			await prepareBase(repo, "HEAD", logged().log);
			await commit(repo, { "build.cjs": buildScript("B") });
			await rm(scratchOf(repo), { recursive: true, force: true });
			if (occupant === "clone") {
				await git(parent, "clone", "--quiet", repo, scratchOf(repo));
				await git(scratchOf(repo), "checkout", "--quiet", "--detach", first);
			} else if (occupant === "moved worktree") {
				const other = join(parent, "other");
				await git(repo, "worktree", "add", "--quiet", "--detach", other, first);
				await rename(other, scratchOf(repo));
			} else {
				// A clone's own worktree made right at the path: its registration points back to it, in another repository.
				const clone = join(parent, "clone");
				await git(parent, "clone", "--quiet", repo, clone);
				await git(clone, "worktree", "add", "--quiet", "--detach", scratchOf(repo), first);
			}
			const built = (await builds()).length;
			await assert.rejects(
				prepareBase(repo, "HEAD", logged().log),
				/not the worktree registered for this path\); move it aside/,
			);
			assert.equal(await git(scratchOf(repo), "rev-parse", "HEAD"), first, occupant);
			assert.equal((await builds()).length, built, occupant);
			await rm(parent, { recursive: true, force: true });
			await mkdir(join(parent, "tmp"), { recursive: true });
		}
	});

	it("is used again when its registration points back by a relative path", async () => {
		// Git 2.48 and later with `worktree.useRelativePaths` write the registration's `gitdir` relative to its own
		// directory. The host's git may be older, so the case writes that pointer as such a git would.
		const repo = await fakeRepo();
		await prepareBase(repo, "HEAD", logged().log);
		const registration = await git(scratchOf(repo), "rev-parse", "--absolute-git-dir");
		await writeFile(join(registration, "gitdir"), `${relative(registration, join(scratchOf(repo), ".git"))}\n`);
		const { lines, log } = logged();
		await prepareBase(repo, "HEAD", log);
		assert.deepEqual(lines, []);
		assert.equal((await builds()).length, 1);
	});

	it("is refused when it became a sparse checkout, a file of its commit missing on disk", async () => {
		const repo = await fakeRepo();
		await prepareBase(repo, "HEAD", logged().log);
		await git(
			scratchOf(repo),
			"sparse-checkout",
			"set",
			"--no-cone",
			"/package.json",
			"/package-lock.json",
			"/build.cjs",
		);
		assert.equal(await git(scratchOf(repo), "status", "--porcelain", "--untracked-files=all"), "");
		await assert.rejects(prepareBase(repo, "HEAD", logged().log), /is a sparse checkout/);
	});
});

describe("a side directory's checkout", () => {
	it("is the checkout holding it when it is the checkout's apps/roam, else the directory itself", async () => {
		const repo = await fakeRepo();
		assert.equal(await checkoutOf(join(repo, "apps", "roam")), repo);
		assert.equal(await checkoutOf(join(repo, "apps")), join(repo, "apps"));
		const alone = join(parent, "alone");
		await mkdir(alone);
		assert.equal(await checkoutOf(alone), alone);
		// A directory in another project's repository, one with no `apps/`, is itself.
		const project = join(parent, "project");
		await mkdir(join(project, "side"), { recursive: true });
		await git(project, "init", "--quiet");
		assert.equal(await checkoutOf(join(project, "side")), join(project, "side"));
	});
});

describe("the head", () => {
	it("is built when its commit or any file changed, the build script included, and not otherwise", async () => {
		const repo = await fakeRepo();
		await run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: repo });
		await prepareHead(repo, logged().log);
		await prepareHead(repo, logged().log);
		assert.deepEqual(await builds(), [`${repo} A`]);
		// The build script, outside `packages/`, changed: the new one runs.
		await writeFile(join(repo, "build.cjs"), buildScript("B"));
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).at(-1), `${repo} B`);
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).length, 2);
		await writeFile(join(repo, "apps", "roam", "bench", "new.ts"), "// untracked\n");
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).length, 3);
		await writeFile(join(repo, "apps", "roam", "bench", "new.ts"), "// changed\n");
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).length, 4);
		await git(repo, "add", ".");
		await git(repo, "commit", "--quiet", "-m", "committed");
		await prepareHead(repo, logged().log);
		assert.equal((await builds()).length, 5);
	});

	it("is described with its commit, marked when its tree has changes", async () => {
		const repo = await fakeRepo();
		const sha = await git(repo, "rev-parse", "HEAD");
		assert.equal(await describeHead(repo), sha);
		await writeFile(join(repo, "apps", "roam", "bench", "untracked.ts"), "// new\n");
		assert.equal(await describeHead(repo), `${sha} + changes`);
		assert.equal(await repositoryOf(join(repo, "apps", "roam")), repo);
	});
});

describe("the lock", () => {
	it("is refused while another process holds it, whatever its temporary directory or the path's spelling", async () => {
		const repo = await fakeRepo();
		const script = `import { lockCheckouts } from ${JSON.stringify(CHECKOUT)}; await lockCheckouts([${JSON.stringify(repo)}]); console.log("locked"); setInterval(() => {}, 1000);`;
		const holder = spawn(process.execPath, ["--input-type=module", "--conditions=source", "-e", script], {
			env: { ...process.env, TMPDIR: tmpdir().replace(/tmp$/, "") },
			stdio: ["ignore", "pipe", "inherit"],
		});
		try {
			await new Promise<void>((resolve) => holder.stdout.on("data", () => resolve()));
			await assert.rejects(lockCheckouts([repo]), /another compare uses/);
			const spelled = join(parent, "spelled");
			await symlink(repo, spelled);
			await assert.rejects(lockCheckouts([join(spelled, ".")]), /another compare uses/);
			// The scratch is another checkout: its lock is free.
			await (await lockCheckouts([scratchOf(repo)]))();
		} finally {
			const exited = new Promise((resolve) => holder.once("exit", resolve));
			// SIGKILL: the holder runs no cleanup; the kernel frees its lock.
			holder.kill("SIGKILL");
			await exited;
		}
		const release = await lockCheckouts([repo]);
		await assert.rejects(lockCheckouts([repo]), /another compare uses/);
		await release();
		// One checkout named twice (a head and a base directory both in it) takes its lock once, not against itself.
		await (await lockCheckouts([repo, join(repo, ".")]))();
	});
});
