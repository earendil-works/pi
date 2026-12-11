// `foundTemplates` (`templates-found.ts`) on this machine's files, through an environment of the test's own, a home and
// a working folder in a folder of the case's own. Pins: where templates are looked for, project ones first; only a
// folder's direct `.md` files count, links to files followed; a template's name is its file's; its description and
// argument hint from its file; a name taken by a project template leaves the user's out, naming the project's file; no
// templates folder is no template; a machine that fails a look otherwise than with an absence fails it whole.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { FileError, NodeExecutionEnv } from "@earendil-works/p4/v1/server";
import type { Where } from "../machine-paths.ts";
import { foundTemplates } from "../templates-found.ts";

/** An environment whose `listDir` fails as a lost connection does, for every path. */
class LostEnv extends NodeExecutionEnv {
	override async listDir(path: string, _context: Context) {
		return { ok: false, error: new FileError("unknown", "connection lost", path) } as const;
	}
}

/** The case's folder: `home` and `work` (the working folder) are in it. */
let folder: string;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "p4-templates-found-")));
	await mkdir(join(folder, "home"));
	await mkdir(join(folder, "work"));
});

afterEach(async () => {
	await rm(folder, { recursive: true, force: true });
});

/** Writes `text` at `path` in the case's folder, making its folders; its full path. */
async function put(path: string, text = "Do it.\n"): Promise<string> {
	const full = join(folder, path);
	await mkdir(dirname(full), { recursive: true });
	await writeFile(full, text);
	return full;
}

/** Where the case looks: its home and its working folder. */
function where(env = new NodeExecutionEnv({ cwd: "/" })): Where {
	return { env, home: join(folder, "home"), folder: join(folder, "work") };
}

/** What a look found, as `[name, source, path relative to the case's folder]`. */
async function listed() {
	const found = await foundTemplates(where(), context);
	return found.templates.map((one) => [one.name, one.source, one.path.slice(folder.length + 1)] as const);
}

describe("where prompt templates are found", () => {
	it("finds the project's templates first, then the user's, each folder in name order", async () => {
		await put("home/.pi/p4/prompts/b.md");
		await put("home/.pi/p4/prompts/a.md");
		await put("work/.pi/prompts/review.md");
		assert.deepEqual(await listed(), [
			["review", "project", "work/.pi/prompts/review.md"],
			["a", "user", "home/.pi/p4/prompts/a.md"],
			["b", "user", "home/.pi/p4/prompts/b.md"],
		]);
	});

	it("counts only a folder's direct .md files, nothing in folders below it", async () => {
		await put("work/.pi/prompts/top.md");
		await put("work/.pi/prompts/group/below.md");
		await put("work/.pi/prompts/notes.txt");
		assert.deepEqual(
			(await listed()).map(([name]) => name),
			["top"],
		);
	});

	it("follows a link to a file", async () => {
		const real = await put("elsewhere/linked.md");
		await mkdir(join(folder, "work/.pi/prompts"), { recursive: true });
		await symlink(real, join(folder, "work/.pi/prompts/linked.md"));
		assert.deepEqual(await listed(), [["linked", "project", "work/.pi/prompts/linked.md"]]);
	});

	it("doesn't read pi's own prompts folder or the folders above the working folder", async () => {
		await put("home/.pi/agent/prompts/pi.md");
		await put(".pi/prompts/above.md");
		assert.deepEqual(await listed(), []);
	});
});

describe("what a prompt template says", () => {
	it("is named after its file and described by it, with its argument hint", async () => {
		await put("work/.pi/prompts/review.md", '---\ndescription: Reviews.\nargument-hint: "[focus]"\n---\nReview.\n');
		await put("work/.pi/prompts/plain.md", "Explain it.\n");
		const found = await foundTemplates(where(), context);
		assert.deepEqual(
			found.templates.map(({ name, description, argumentHint }) => [name, description, argumentHint]),
			[
				["plain", "Explain it.", undefined],
				["review", "Reviews.", "[focus]"],
			],
		);
	});

	it("a project template takes a name before a user one: the user's is left out, naming the project's", async () => {
		const project = await put("work/.pi/prompts/commit.md", "The project's.\n");
		const user = await put("home/.pi/p4/prompts/commit.md", "The user's.\n");
		const found = await foundTemplates(where(), context);
		assert.deepEqual(
			found.templates.map(({ description, path }) => [description, path]),
			[["The project's.", project]],
		);
		assert.deepEqual(found.skipped, [{ path: user, source: "user", by: project }]);
	});
});

describe("a machine that can't answer", () => {
	it("finds nothing where no templates folder is, without failing", async () => {
		assert.deepEqual(await foundTemplates(where(), context), { kind: "found", templates: [], skipped: [] });
	});

	it("fails the whole look when a folder can't be listed for another reason than its absence", async () => {
		await put("work/.pi/prompts/a.md");
		await assert.rejects(foundTemplates(where(new LostEnv({ cwd: "/" })), context), /connection lost/);
	});
});
