// `SkillsList` (`skills-object.ts`) on a real server, This device the location's machine, a project's folder in the
// case's own folder the working folder, This device's home the server's. Pins: the skills found there, each with its
// source and its file's full path, and the files left out; a skill created or removed changes the list without anyone
// asking again; the machine's home when no folder is given; a session's participant (Read alone on the machine there)
// sees only the session folder's skills (never a machine-wide one) and nothing of another folder; a person with Read alone sees nothing where the place has no folders; a person let in on
// nothing is denied; a session's agents with Work on the machine are let in.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	followMembers,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	sessionOf,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, person, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { type FoundSkills, SkillsList } from "../skills-list.ts";

/** One case's world: the server, the project and a session in it, This device, the owner's client, the folders. */
type World = {
	readonly t: TestServer;
	readonly project: WorkspaceId;
	readonly session: WorkspaceId;
	readonly machine: MachineId;
	readonly client: Host<PiRoamPrincipal>;
	/** The case's folder: the working folder is in it. */
	readonly folder: string;
	readonly work: string;
};

let w: World | undefined;

beforeEach(async () => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-skills-list-")));
	const work = join(folder, "work");
	await mkdir(work);
	const t = await testServer({ plugins: [] }, context);
	const { project, session, machine } = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing is a machine.
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		const project = (
			await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name: "webshop", input: { folder: ids.folder(work) }, by: BY },
				ctx,
			)
		).workspace;
		const session = (
			await makeWorkspace(
				things,
				SessionWorkspace,
				{
					workspace: project,
					name: "Fix",
					input: { location: { kind: "folder", location: { machine, folder: ids.folder(work) } } },
					by: BY,
				},
				ctx,
			)
		).workspace;
		return { project, session, machine };
	}, context);
	const anna = await owner(t, context);
	w = { t, project, session, machine, client: await t.client(anna, context), folder, work };
});

afterEach(async () => {
	try {
		await w?.t.close(context);
	} finally {
		if (w !== undefined) await rm(w.folder, { recursive: true, force: true });
		w = undefined;
	}
});

/** Writes a skill `name` with `description` at `folder`'s skills folder `skills` (`.pi/skills`), answering its path. */
async function putSkill(folder: string, name: string, description = `The ${name} skill.`, skills = ".pi/skills") {
	const path = join(folder, skills, name, "SKILL.md");
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, `---\ndescription: ${description}\n---\nDo it.\n`);
	return path;
}

/** The list at `folder` (the working folder unless given) held by `client` (the owner's unless given). */
function held(
	folder: FolderPath | typeof HOME_FOLDER = w!.work as FolderPath,
	client: Host<PiRoamPrincipal> = w!.client,
): Reference<typeof SkillsList> {
	return client.hold(SkillsList, { workspace: w!.project, machine: w!.machine, folder }, context);
}

/** Waits until the list is found and `done` takes it; what it found, its rows without their places. */
async function listed(ref: Reference<typeof SkillsList>, done: (found: FoundSkills) => boolean, what: string) {
	await until(ref.state, (state) => state.kind === "live", within("the list live", context));
	followMembers(ref, ["skills", "skipped"]);
	const found = (): FoundSkills | undefined =>
		ref.status.value !== "found"
			? undefined
			: {
					kind: "found",
					skills: ref.skills.value.rows.map(({ position: _, ...skill }) => skill),
					skipped: ref.skipped.value.rows.map(({ position: _, ...file }) => file),
				};
	return eventually(() => {
		const value = found();
		if (value === undefined || !done(value)) throw new Error(`not yet: ${what}`);
		return value;
	});
}

/** The names of what `found` lists. */
const names = (found: FoundSkills) => found.skills.map(({ name }) => name);

describe("the skills a location gives", () => {
	it("lists project and user skills, each with its source and its file's full path", async () => {
		const project = await putSkill(w!.work, "review");
		const user = await putSkill(w!.t.home, "commit", "Writes commits.", ".config/pi/skills");
		const found = await listed(held(), (value) => value.skills.length === 2, "both skills");
		assert.deepEqual(found.skills, [
			{
				name: "review",
				description: "The review skill.",
				path: project,
				source: "project",
				disableModelInvocation: false,
			},
			{ name: "commit", description: "Writes commits.", path: user, source: "user", disableModelInvocation: false },
		]);
		assert.deepEqual(w!.t.errors, []);
	});

	it("lists a skill file left out with why", async () => {
		const bare = join(w!.work, ".pi/skills/bare/SKILL.md");
		await mkdir(dirname(bare), { recursive: true });
		await writeFile(bare, "# No frontmatter\n");
		const found = await listed(held(), (value) => value.skipped.length > 0, "the file left out");
		assert.deepEqual(found.skipped, [{ path: bare, source: "project" }]);
	});

	it("shows a skill created later", async () => {
		const ref = held();
		await listed(ref, (value) => value.skills.length === 0, "the first look");
		await putSkill(w!.work, "review");
		await listed(ref, (value) => names(value).includes("review"), "the new skill");
		assert.deepEqual(w!.t.errors, []);
	});

	it("drops a skill that was removed", async () => {
		await putSkill(w!.work, "review");
		const ref = held();
		await listed(ref, (value) => names(value).includes("review"), "the first look");
		await rm(join(w!.work, ".pi/skills/review"), { recursive: true });
		await listed(ref, (value) => value.skills.length === 0, "the skill gone");
		assert.deepEqual(w!.t.errors, []);
	});

	it("looks from the machine's home when no folder is given", async () => {
		await putSkill(w!.work, "review");
		await putSkill(w!.t.home, "commit", undefined, ".agents/skills");
		const found = await listed(held(HOME_FOLDER), (value) => value.skills.length > 0, "the first look");
		assert.deepEqual(names(found), ["commit"], "the home's skills, not the working folder's");
	});
});

/** Waits until `ref` is live, its look failed and its rows none: what a person with Read alone sees outside. */
async function nothingFor(ref: Reference<typeof SkillsList>, what: string): Promise<void> {
	await until(ref.state, (state) => state.kind === "live", within(`${what} live`, context));
	followMembers(ref, ["skills"]);
	await eventually(
		() => (ref.status.value === "failed" ? ref.skills.value.rows.length : undefined),
		(rows) => rows === 0,
	);
}

describe("who may see the skills a location gives", () => {
	it("denies a person let in on nothing of the machine", async () => {
		const mia = await person(w!.t, { name: "Mia" }, context);
		const ref = held(undefined, await w!.t.client(mia, context));
		const state = await until(ref.state, (value) => value.kind === "failed", within("Mia denied", context));
		assert.ok(state.kind === "failed" && state.cause.kind === "denied", "denied");
	});

	it("shows a person with Read alone nothing where the place has no folders", async () => {
		// A Viewer of the project: Read alone on This device, and a project has no folders of its own.
		const leo = await person(w!.t, { name: "Leo", in: [w!.project], role: viewer }, context);
		await nothingFor(held(undefined, await w!.t.client(leo, context)), "Leo's list");
	});

	it("shows a session's participant only the session folder's skills, and nothing of another folder", async () => {
		await putSkill(w!.work, "review");
		await putSkill(w!.t.home, "commit", "Writes commits.", ".config/pi/skills");
		const ben = await person(w!.t, { name: "Ben", in: [w!.session], role: "participant" }, context);
		const client = await w!.t.client(ben, context);
		const at = (folder: string) =>
			client.hold(SkillsList, { workspace: w!.session, machine: w!.machine, folder: folder as FolderPath }, context);
		const found = await listed(at(w!.work), (value) => value.skills.length > 0, "the session folder's skills");
		// The machine-wide skill (the home's) is outside the session's folder.
		assert.deepEqual(names(found), ["review"]);
		await nothingFor(at(w!.folder), "another folder's list");
	});

	it("lets in a session's agents with Work on the machine", async () => {
		await putSkill(w!.work, "review");
		const agents: PiRoamPrincipal = { kind: "worker", session: sessionOf(w!.session) };
		const found = await w!.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(SkillsList, {
					workspace: w!.session,
					machine: w!.machine,
					folder: w!.work as FolderPath,
				});
				followMembers(ref, ["skills"]);
				return until(ref.skills, (value) => value.rows.length > 0, within("found", ctx));
			},
			context,
			{ principal: agents },
		);
		assert.deepEqual(
			found.rows.map(({ name }) => name),
			["review"],
		);
	});
});
