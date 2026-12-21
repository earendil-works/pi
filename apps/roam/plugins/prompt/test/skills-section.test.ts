// The skills part on a session's worker (`skills-section.ts` over `skills-held.ts`, wired in `worker.ts`) through a real
// session (`testHarness`), working on This device in a folder of This device's home, its lists held from the server as
// the session's agents. Pins: the `skills` section lists the skills found where the conversation works in pi's words
// and format, from the first request; a skill created later reaches a later request; a switch of Pi's skills thing
// turned off drops its skills; of a name both the project and the user have, the project's, or the user's while the
// project switch is off; a skill whose file keeps it from the model is left out; with no skill the section is
// left out; the section comes after the AGENTS.md files' and the instructions'.
// Project-only cases share a server: each has its own folder, session and worker. User skills and Pi's seeded
// switches reach every session, so each case writing them has its own server and home.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { harnessBuiltIns } from "../../../test/support.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { InstructionsKind, type SkillsId, SkillsKind } from "../contract.ts";
import { skillsText } from "../skills-section.ts";
import { SkillsStore } from "../switches-store.ts";

/** The prompt plugin's folder, the environments plugin's and the mentions plugin's: the session's worker facets. */
const PROMPT = fileURLToPath(new URL("../", import.meta.url));
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));
const MENTIONS = fileURLToPath(new URL("../../mentions/", import.meta.url));

let t: TestServer | undefined;
let h: TestHarness | undefined;
/** The session's working folder, in This device's home. */
let work: string;

const leaveOut = harnessBuiltIns("prompt", "mentions");

async function startServer(): Promise<void> {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER], leaveOut, bases: "installed" }, context);
}

async function startSession(): Promise<void> {
	work = await mkdtemp(join(t!.home, "work-"));
	const one = await t!.host.get(OneThing, { kind: ThisDevice.name }, context);
	// This device's one thing is a machine.
	const machine = (await until(one.thing, (thing) => thing !== "", within("This device", context))) as MachineId;
	one.release();
	h = await testHarness(
		t!,
		{ plugins: [PROMPT, ENVIRONMENTS, MENTIONS], location: { machine, folder: ids.folder(work) } },
		context,
	);
}

async function closeSession(): Promise<void> {
	const session = h;
	h = undefined;
	await session?.close(context);
}

async function closeServer(): Promise<void> {
	const server = t;
	t = undefined;
	await server?.close(context);
}

/** Writes skill `name` in `skills` (a skills folder under `folder`) with `frontmatter`'s lines; its file's path. */
async function putSkill(folder: string, skills: string, name: string, frontmatter: string): Promise<string> {
	const path = join(folder, skills, name, "SKILL.md");
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, `---\n${frontmatter}\n---\nDo it.\n`);
	return path;
}

/** The sections of the next request once `done` takes them (each try its own request). */
function sections(done: (sections: ReadonlyMap<string, string>) => boolean) {
	let tries = 0;
	return eventually(async () => {
		h!.respond([fauxAssistantMessage("ok")]);
		assert.equal((await h!.ask(`try ${++tries}`, context)).status, "done");
		return h!.sections();
	}, done);
}

/** Pi's skills thing, which the prompt plugin seeds. */
async function pis(): Promise<SkillsId> {
	const one = await t!.host.get(OneThing, { kind: SkillsKind.name }, context);
	// The seeded thing of the skills kind.
	return (await until(one.thing, (thing) => thing !== "", within("Pi's skills", context))) as SkillsId;
}

describe("the skills in the agent's prompt with user skills", () => {
	beforeEach(startServer);
	beforeEach(startSession);
	afterEach(() => closeSession().finally(closeServer));

	it("lists the skills where the conversation works, in pi's words, from the first request", async () => {
		const review = await putSkill(work, ".pi/skills", "review", "description: Reviews code.");
		const commit = await putSkill(t!.home, ".agents/skills", "commit", "name: commit\ndescription: Writes commits.");
		h!.respond([fauxAssistantMessage("ok")]);
		await h!.ask("hi", context);
		assert.equal(
			h!.sections().get("skills"),
			skillsText([
				{
					name: "review",
					description: "Reviews code.",
					path: review,
					source: "project",
					disableModelInvocation: false,
				},
				{
					name: "commit",
					description: "Writes commits.",
					path: commit,
					source: "user",
					disableModelInvocation: false,
				},
			]),
		);
		assert.match(h!.sections().get("skills") ?? "", /Use the read tool to load a skill's file/);
		assert.deepEqual(h!.errors, []);
	});

	it("drops the user's skills once their switch is off", async () => {
		await putSkill(work, ".pi/skills", "review", "description: Reviews code.");
		await putSkill(t!.home, ".config/pi/skills", "commit", "description: Writes commits.");
		await sections((now) => now.get("skills")?.includes("<name>commit</name>") === true);
		await (await t!.host.get(SkillsStore, {}, context)).set(
			{ thing: await pis(), switches: { user: false } },
			context,
		);
		const after = await sections((now) => now.get("skills")?.includes("<name>commit</name>") === false);
		assert.match(after.get("skills") ?? "", /<name>review<\/name>/, "the project's skill stays");
	});

	it("lists only the project's skill of a name the user has too", async () => {
		const project = await putSkill(work, ".pi/skills", "review", "description: Reviews as the project does.");
		await putSkill(t!.home, ".config/pi/skills", "review", "description: Reviews as the user does.");
		const now = await sections((value) => value.get("skills") !== undefined);
		assert.ok(now.get("skills")!.includes(`<location>${project}</location>`), "the project's file");
		assert.doesNotMatch(now.get("skills")!, /Reviews as the user does/);
	});

	it("lists the user's skill of a name the project has too while the project switch is off", async () => {
		await putSkill(work, ".pi/skills", "review", "description: Reviews as the project does.");
		const user = await putSkill(t!.home, ".config/pi/skills", "review", "description: Reviews as the user does.");
		await (await t!.host.get(SkillsStore, {}, context)).set(
			{ thing: await pis(), switches: { project: false } },
			context,
		);
		const now = await sections((value) => value.get("skills")?.includes("Reviews as the user does.") === true);
		assert.ok(now.get("skills")!.includes(`<location>${user}</location>`), "the user's file");
		assert.doesNotMatch(now.get("skills")!, /Reviews as the project does/);
	});
});

describe("the skills in the agent's prompt with project skills alone", () => {
	before(startServer);
	after(closeServer);
	beforeEach(startSession);
	afterEach(closeSession);

	it("lists a skill created later", async () => {
		h!.respond([fauxAssistantMessage("ok")]);
		await h!.ask("hi", context);
		assert.equal(h!.sections().get("skills"), undefined, "no skill, no section");
		await putSkill(work, ".pi/skills", "review", "description: Reviews code.");
		await sections((now) => now.get("skills")?.includes("<name>review</name>") === true);
	});

	it("leaves out a skill whose file keeps it from the model", async () => {
		await putSkill(work, ".pi/skills", "review", "description: Reviews code.");
		await putSkill(work, ".pi/skills", "deploy", "description: Deploys.\ndisable-model-invocation: true");
		const now = await sections((value) => value.get("skills") !== undefined);
		assert.doesNotMatch(now.get("skills")!, /deploy/);
	});

	it("comes after the AGENTS.md files and the instructions", async () => {
		await writeFile(join(work, "AGENTS.md"), "Use npm.");
		await putSkill(work, ".pi/skills", "review", "description: Reviews code.");
		const { thing } = await t!.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					InstructionsKind,
					{ workspace: h!.workspace, name: "Rules", input: { text: "Be brief." }, by: BY },
					ctx,
				),
			context,
		);
		await h!.held(thing, () => true, context);
		const keys = [
			...(
				await sections(
					(now) => now.has("skills") && now.has("workspace_instructions") && now.has("project_context"),
				)
			).keys(),
		];
		assert.ok(keys.indexOf("project_context") < keys.indexOf("workspace_instructions"), "AGENTS.md first");
		assert.ok(keys.indexOf("workspace_instructions") < keys.indexOf("skills"), "skills last");
	});
});
