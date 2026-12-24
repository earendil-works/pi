// `foundSkills` (`skills-found.ts`) on this machine's files, through an environment of the test's own, a home and a
// repository in a folder of the case's own. Pins: where skills are looked for, in pi's order (project ones first); a
// folder holding a `SKILL.md` is a skill and nothing below it is looked at; dot entries and `node_modules` skipped; a
// loose `.md` file counts right in a `.pi` skills folder and below the top of an `.agents` one, only with a
// description; the folder's name when the frontmatter gives none; a `SKILL.md` without a description skipped; a project
// and a user skill of one name both listed, the project's first; the walk stops at the git root; the home's
// `.agents/skills` counted once; a machine that fails a look otherwise than with an absence fails it whole.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { FileError, NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { Where } from "../machine-paths.ts";
import { coversSkills, foundSkills, skillsWatchTargets } from "../skills-found.ts";
import type { FoundSkills } from "../skills-list.ts";

/** An environment whose `listDir` fails as a lost connection does, for every path. */
class LostEnv extends NodeExecutionEnv {
	override async listDir(path: string, _context: Context) {
		return { ok: false, error: new FileError("unknown", "connection lost", path) } as const;
	}
}

/** An environment that lists the folder `last` only once it has told of the file `first`. */
class OrderedEnv extends NodeExecutionEnv {
	readonly #first: string;
	readonly #last: string;
	readonly #told = Promise.withResolvers<void>();

	constructor(first: string, last: string) {
		super({ cwd: "/" });
		this.#first = first;
		this.#last = last;
	}

	override async fileInfo(path: string, context: Context) {
		const info = await super.fileInfo(path, context);
		if (path === this.#first) this.#told.resolve();
		return info;
	}

	override async listDir(path: string, context: Context) {
		if (path === this.#last) await this.#told.promise;
		return super.listDir(path, context);
	}
}

/** The case's folder: `home` and `repo` (a git repository, `repo/app` the working folder) are in it. */
let folder: string;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-skills-found-")));
	await mkdir(join(folder, "home"));
	await mkdir(join(folder, "repo/.git"), { recursive: true });
	await mkdir(join(folder, "repo/app"));
});

afterEach(async () => {
	await rm(folder, { recursive: true, force: true });
});

/** Writes `text` at `path` in the case's folder, making its folders. */
async function put(path: string, text: string): Promise<string> {
	const full = join(folder, path);
	await mkdir(dirname(full), { recursive: true });
	await writeFile(full, text);
	return full;
}

/** A skill file's text: its frontmatter's fields (none with `undefined`), then a body. */
function skill(fields: { readonly name?: string; readonly description?: string }): string {
	const lines = Object.entries(fields).map(([key, value]) => `${key}: ${value}`);
	return `---\n${lines.join("\n")}\n---\nDo it.\n`;
}

/** Where the case looks: its home, and its working folder (`repo/app` unless given). */
function where(working = "repo/app", env = new NodeExecutionEnv({ cwd: "/" })): Where {
	return { env, home: join(folder, "home"), folder: join(folder, working) };
}

/** What a look found, as `[name, source, path relative to the case's folder]`. */
async function listed(at: Where = where()) {
	const found = await foundSkills(at, context);
	return found.skills.map((one) => [one.name, one.source, one.path.slice(folder.length + 1)] as const);
}

/** The files a look left out for having no description, each relative to the case's folder. */
function skippedOf(found: FoundSkills) {
	return found.skipped.map(({ path }) => path.slice(folder.length + 1));
}

describe("where skills are found", () => {
	it("finds project skills first, then the user's, each folder in pi's order", async () => {
		await put("home/.agents/skills/a/SKILL.md", skill({ description: "user agents" }));
		await put("home/.config/pi/skills/b/SKILL.md", skill({ description: "user pi" }));
		await put("repo/.agents/skills/c/SKILL.md", skill({ description: "repo agents" }));
		await put("repo/app/.agents/skills/d/SKILL.md", skill({ description: "working agents" }));
		await put("repo/app/.pi/skills/e/SKILL.md", skill({ description: "working pi" }));
		assert.deepEqual(await listed(), [
			["e", "project", "repo/app/.pi/skills/e/SKILL.md"],
			["d", "project", "repo/app/.agents/skills/d/SKILL.md"],
			["c", "project", "repo/.agents/skills/c/SKILL.md"],
			["b", "user", "home/.config/pi/skills/b/SKILL.md"],
			["a", "user", "home/.agents/skills/a/SKILL.md"],
		]);
	});

	it("looks for .agents skills no higher than the git root", async () => {
		await put(".agents/skills/above/SKILL.md", skill({ description: "above the repository" }));
		await put("repo/.agents/skills/in/SKILL.md", skill({ description: "in it" }));
		assert.deepEqual(
			(await listed()).map(([name]) => name),
			["in"],
		);
	});

	it("without a git root, looks up to the top: the home's .agents skills count once, as the user's", async () => {
		await mkdir(join(folder, "home/work"));
		await put("home/.agents/skills/mine/SKILL.md", skill({ description: "mine" }));
		await put(".agents/skills/above/SKILL.md", skill({ description: "above the home" }));
		assert.deepEqual(await listed(where("home/work")), [
			["above", "project", ".agents/skills/above/SKILL.md"],
			["mine", "user", "home/.agents/skills/mine/SKILL.md"],
		]);
	});

	it("reads the .pi skills of the working folder only, not of the folders above it", async () => {
		await put("repo/.pi/skills/up/SKILL.md", skill({ description: "up" }));
		assert.deepEqual(await listed(), []);
	});
});

describe("what counts as a skill", () => {
	it("a folder holding a SKILL.md is one skill: nothing below it is looked at", async () => {
		await put("repo/app/.pi/skills/outer/SKILL.md", skill({ description: "outer" }));
		await put("repo/app/.pi/skills/outer/inner/SKILL.md", skill({ description: "inner" }));
		await put("repo/app/.pi/skills/group/deep/SKILL.md", skill({ description: "deep" }));
		assert.deepEqual(
			(await listed()).map(([name]) => name),
			["deep", "outer"],
		);
	});

	it("skips folders starting with a dot and node_modules", async () => {
		await put("repo/app/.pi/skills/.hidden/SKILL.md", skill({ description: "hidden" }));
		await put("repo/app/.pi/skills/node_modules/dep/SKILL.md", skill({ description: "a dependency" }));
		assert.deepEqual(await listed(), []);
	});

	it("counts a loose .md file right in a .pi skills folder, and below the top of an .agents one", async () => {
		await put("repo/app/.pi/skills/top.md", skill({ name: "pi-top", description: "pi top" }));
		await put("repo/app/.pi/skills/group/below.md", skill({ name: "pi-below", description: "pi below" }));
		await put("repo/app/.agents/skills/top.md", skill({ name: "agents-top", description: "agents top" }));
		await put("repo/app/.agents/skills/group/below.md", skill({ name: "agents-below", description: "agents below" }));
		assert.deepEqual(
			(await listed()).map(([name]) => name),
			["pi-top", "agents-below"],
		);
	});

	it("names a skill after its folder when its frontmatter gives no name", async () => {
		await put("repo/app/.pi/skills/review/SKILL.md", skill({ description: "Reviews code." }));
		assert.deepEqual(await listed(), [["review", "project", "repo/app/.pi/skills/review/SKILL.md"]]);
	});

	it("leaves out a SKILL.md without a description, saying so; a loose file without one isn't a skill", async () => {
		await put("repo/app/.pi/skills/bare/SKILL.md", skill({ name: "bare" }));
		await put("repo/app/.pi/skills/notes.md", "# Notes\n");
		const found = await foundSkills(where(), context);
		assert.deepEqual(found.skills, []);
		assert.deepEqual(skippedOf(found), ["repo/app/.pi/skills/bare/SKILL.md"]);
	});

	it("lists a project and a user skill of one name both, the project's first", async () => {
		const project = await put("repo/app/.pi/skills/commit/SKILL.md", skill({ description: "the project's" }));
		const user = await put("home/.config/pi/skills/commit/SKILL.md", skill({ description: "the user's" }));
		const found = await foundSkills(where(), context);
		assert.deepEqual(
			found.skills.map(({ description, path }) => [description, path]),
			[
				["the project's", project],
				["the user's", user],
			],
		);
		assert.deepEqual(found.skipped, []);
	});

	it("tells which skills the model may not invoke", async () => {
		await put(
			"repo/app/.pi/skills/deploy/SKILL.md",
			"---\ndescription: Deploys.\ndisable-model-invocation: true\n---\n",
		);
		const [deploy] = (await foundSkills(where(), context)).skills;
		assert.equal(deploy?.disableModelInvocation, true);
	});
});

describe("a machine that can't answer", () => {
	it("finds nothing where no skills folder is, without failing", async () => {
		assert.deepEqual(await listed(), []);
	});

	it("fails the whole look when a folder can't be listed for another reason than its absence", async () => {
		await put("repo/app/.pi/skills/a/SKILL.md", skill({ description: "a" }));
		await assert.rejects(foundSkills(where("repo/app", new LostEnv({ cwd: "/" })), context), /connection lost/);
	});
});

describe("what a watch of the skills must cover", () => {
	it("a linked skill folder's target, and a link back to a folder holding it isn't followed", async () => {
		const target = await put("elsewhere/review/SKILL.md", skill({ description: "Reviews." }));
		await mkdir(join(folder, "repo/app/.pi/skills"), { recursive: true });
		await symlink(dirname(target), join(folder, "repo/app/.pi/skills/review"));
		await symlink(join(folder, "repo/app/.pi"), join(folder, "repo/app/.pi/skills/loop"));
		const found = await foundSkills(where(), context);
		assert.deepEqual(
			found.skills.map(({ name }) => name),
			["review"],
		);
		assert.ok(
			found.linked.some(({ path, recursive }) => path === dirname(target) && recursive === true),
			"the link's target is watched",
		);
		const targets = await skillsWatchTargets(where(), found, context);
		assert.ok(
			targets.some(({ path }) => path === dirname(target)),
			"and in the watch",
		);
		assert.ok(
			targets.some(({ path }) => path === join(folder, "repo/app/.git")),
			"a .git made in the working folder",
		);
	});

	// https://github.com/earendil-works/pi/issues/13542
	it("asks for no new watchers when the machine answers for the same links in another order", async () => {
		const skills = join(folder, "repo/app/.pi/skills");
		const [a, b] = [
			await put("elsewhere/a.md", skill({ description: "A." })),
			await put("elsewhere/b.md", skill({ description: "B." })),
		];
		for (const [name, target] of [
			["a", a],
			["b", b],
		] as const) {
			await mkdir(join(skills, name), { recursive: true });
			await symlink(target, join(skills, name, "SKILL.md"));
		}
		const aFirst = await foundSkills(where("repo/app", new OrderedEnv(a, join(skills, "b"))), context);
		const bFirst = await foundSkills(where("repo/app", new OrderedEnv(b, join(skills, "a"))), context);
		assert.equal(aFirst.linked.length, 2);
		assert.ok(coversSkills(aFirst, bFirst));
	});

	it("asks for new watchers when a .git moves the root, or a link appears", async () => {
		const before = await foundSkills(where(), context);
		assert.ok(coversSkills(undefined, before), "nothing beyond the folders: the first watchers cover it");
		await mkdir(join(folder, "repo/app/.git"));
		const after = await foundSkills(where(), context);
		assert.equal(coversSkills(before, after), false, "the walk stops at the new root: other folders");
	});
});
