// `SkillsList` (`skills-object.ts`) on a real server, This device the location's machine, a project's folder in the
// case's own folder the working folder, This device's home the server's. Pins: the skills found there, each with its
// source and its file's full path, and the files left out; a skill created or removed changes the list without anyone
// asking again; the machine's home when no folder is given; a session's participant (Read alone on the machine there)
// sees only the session folder's skills (never a machine-wide one) and nothing of another folder; a person with Read alone sees nothing where the place has no folders; a person let in on
// nothing is denied; a session's agents with Work on the machine are let in.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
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
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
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
	const t = await testServer({ plugins: [], recording: "recorded" }, context);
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

/** Waits until the list is found and `done` takes it; what it found. */
async function listed(ref: Reference<typeof SkillsList>, done: (found: FoundSkills) => boolean, what: string) {
	await until(ref.state, (state) => state.kind === "live", within("the list live", context));
	const look = await until(ref.looked, (value) => value.kind === "found" && done(value), within(what, context));
	assert.ok(look.kind === "found");
	return look;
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

describe("the look of a location's skills, as one value", () => {
	/** The counter of looks. */
	const LOOKS = "pi.prompt.location-looks";

	/** `ref`'s looks and the ops that made each, from its first one on. */
	const looksOf = async (ref: Reference<typeof SkillsList>) => {
		const watch = await ref.looked.watch(context);
		const looks = [watch.value];
		const ops: unknown[] = [];
		watch.start(async (call) => {
			if (call.kind !== "value") return;
			looks.push(call.value);
			ops.push(...call.ops);
		});
		return { looks, ops };
	};

	// #13494: the look was found before its skills had arrived. Held on the server, where each change is seen on its own:
	// a link to a client mostly brings two together.
	it("goes from reading to found with the skills in the same value", async (t) => {
		await putSkill(w!.work, "review");
		const params = { workspace: w!.session, machine: w!.machine, folder: ids.folder(w!.work) };
		// The first look waits until the list is watched.
		const keep = (await w!.t.host.registry(MachineConnections, context)).value;
		const { env } = (await keep.reach(w!.machine, ThisDevice.name, context))!;
		const canonicalPath = env.canonicalPath.bind(env);
		const watched = Promise.withResolvers<void>();
		t.mock.method(env, "canonicalPath", async (...args: Parameters<typeof canonicalPath>) => {
			await watched.promise;
			return canonicalPath(...args);
		});
		const looks = await w!.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(SkillsList, params);
				const { looks } = await looksOf(ref);
				watched.resolve();
				await listed(ref, () => true, "the first look");
				return looks;
			},
			context,
			{ principal: { kind: "worker", session: sessionOf(w!.session) } },
		);
		assert.equal(looks[0]!.kind, "reading", "watched before the first look ended");
		const first = looks.find((look) => look.kind !== "reading");
		assert.deepEqual(first?.kind === "found" ? names(first) : first, ["review"], "found with its skills");
	});

	it("sends nothing for a look that found the same, and one skill for one added", async () => {
		const review = await putSkill(w!.work, "review");
		await putSkill(w!.work, "ship");
		const ref = held();
		await listed(ref, (found) => found.skills.length === 2, "the first look");
		const { ops } = await looksOf(ref);
		// Files are moved in whole: no look meets one half written. `review` as it was, twice: looks run one after the
		// other, so once the second began, one ended that found the same.
		const text = await readFile(review, "utf8");
		for (let time = 0; time < 2; time++) {
			const before = w!.t.count(LOOKS);
			const again = join(w!.folder, "SKILL.md");
			await writeFile(again, text);
			await rename(again, review);
			await eventually(
				() => w!.t.count(LOOKS),
				(count) => count > before,
			);
		}
		await putSkill(w!.folder, "lint");
		await rename(join(w!.folder, ".pi/skills/lint"), join(w!.work, ".pi/skills/lint"));
		const path = join(w!.work, ".pi/skills/lint/SKILL.md");
		await listed(ref, (found) => found.skills.length === 3, "the skill added");
		const lint = {
			name: "lint",
			description: "The lint skill.",
			path,
			source: "project",
			disableModelInvocation: false,
		};
		assert.deepEqual(ops, [["p", ["skills"], 0, 0, [lint]]]);
	});
});

/** Waits until `ref` is live, its look failed, which lists nothing: what a person with Read alone sees outside. */
async function nothingFor(ref: Reference<typeof SkillsList>, what: string): Promise<void> {
	await until(ref.state, (state) => state.kind === "live", within(`${what} live`, context));
	await until(ref.looked, ({ kind }) => kind === "failed", within(`${what} failed`, context));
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
				return listed(ref, ({ skills }) => skills.length > 0, "the agents' list");
			},
			context,
			{ principal: agents },
		);
		assert.deepEqual(names(found), ["review"]);
	});
});
