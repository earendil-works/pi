// `SkillsList` (`skills-object.ts`) on a real server, This device the location's machine, a project's folder in the
// case's own folder the working folder, This device's home the server's. Pins: the skills found there, each with its
// source and its file's full path, and the files left out; a skill created or removed changes the list without anyone
// asking again; the machine's home when no folder is given; a person the machine isn't given to is denied; a session's
// agents with Work on the machine are let in.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type Host,
	type P4Principal,
	type Reference,
	sessionOf,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, owner, person, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { within } from "../../../test/until.ts";
import { HOME_FOLDER } from "../listed-location.ts";
import { type FoundSkills, SkillsList } from "../skills-list.ts";

/** One case's world: the server, the project and a session in it, This device, the owner's client, the folders. */
type World = {
	readonly t: TestServer;
	readonly project: WorkspaceId;
	readonly session: WorkspaceId;
	readonly machine: MachineId;
	readonly client: Host<P4Principal>;
	/** The case's folder: the working folder is in it. */
	readonly folder: string;
	readonly work: string;
};

let w: World | undefined;

beforeEach(async () => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "p4-skills-list-")));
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
				{ workspace: project, name: "Fix", input: { location: { machine, folder: ids.folder(work) } }, by: BY },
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
	client: Host<P4Principal> = w!.client,
): Reference<typeof SkillsList> {
	return client.hold(SkillsList, { workspace: w!.project, machine: w!.machine, folder }, context);
}

/** Waits until the list is found and `done` takes it; what it found. */
async function listed(ref: Reference<typeof SkillsList>, done: (found: FoundSkills) => boolean, what: string) {
	await until(ref.state, (state) => state.kind === "live", within("the list live", context));
	return (await until(
		ref.skills,
		(value) => value.kind === "found" && done(value),
		within(what, context),
	)) as FoundSkills;
}

/** The names of what `found` lists. */
const names = (found: FoundSkills) => found.skills.map(({ name }) => name);

describe("the skills a location gives", () => {
	it("lists project and user skills, each with its source and its file's full path", async () => {
		const project = await putSkill(w!.work, "review");
		const user = await putSkill(w!.t.home, "commit", "Writes commits.", ".pi/p4/skills");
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
		assert.deepEqual(found.skipped, [{ path: bare, source: "project", reason: { kind: "no-description" } }]);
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

describe("who may see the skills a location gives", () => {
	it("denies a person the machine isn't given to", async () => {
		// A Viewer of the project: This device's Use is a Participant's.
		const leo = await person(w!.t, { name: "Leo", in: [w!.project], role: viewer }, context);
		const ref = held(undefined, await w!.t.client(leo, context));
		const state = await until(ref.state, (value) => value.kind === "failed", within("Leo denied", context));
		assert.ok(state.kind === "failed" && state.cause.kind === "denied", "denied");
	});

	it("lets in a session's agents with Work on the machine", async () => {
		await putSkill(w!.work, "review");
		const agents: P4Principal = { kind: "worker", session: sessionOf(w!.session) };
		const found = await w!.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(SkillsList, {
					workspace: w!.session,
					machine: w!.machine,
					folder: w!.work as FolderPath,
				});
				return until(
					ref.skills,
					(value) => value.kind === "found" && value.skills.length > 0,
					within("found", ctx),
				);
			},
			context,
			{ principal: agents },
		);
		assert.deepEqual(found.kind === "found" ? names(found) : [], ["review"]);
	});
});
