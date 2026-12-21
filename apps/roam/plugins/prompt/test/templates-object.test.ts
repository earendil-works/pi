// `TemplatesList` (`templates-object.ts`) on a real server, This device the location's machine, a project's folder in
// the case's own folder the working folder, This device's home the server's. Pins: the templates found there, each with
// its source, argument hint and file's full path, both of one name; a template created, changed or removed
// changes the list without anyone asking again; the machine's home when no folder is given; a person let in on nothing
// of the machine is denied; a person with Read alone sees nothing where the place has no folders; a session's agents
// with Work on the machine are let in.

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
import { type FoundTemplates, TemplatesList } from "../templates-list.ts";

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
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-templates-list-")));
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

/** Writes template `name` with `text` in `folder`'s templates folder `prompts` (`.pi/prompts`), answering its path. */
async function putTemplate(folder: string, name: string, text = `The ${name} template.\n`, prompts = ".pi/prompts") {
	const path = join(folder, prompts, `${name}.md`);
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, text);
	return path;
}

/** The list at `folder` (the working folder unless given) held by `client` (the owner's unless given). */
function held(
	folder: FolderPath | typeof HOME_FOLDER = w!.work as FolderPath,
	client: Host<PiRoamPrincipal> = w!.client,
): Reference<typeof TemplatesList> {
	return client.hold(TemplatesList, { workspace: w!.project, machine: w!.machine, folder }, context);
}

/** Waits until the list is found and `done` takes it; what it found. */
async function listed(ref: Reference<typeof TemplatesList>, done: (found: FoundTemplates) => boolean, what: string) {
	await until(ref.state, (state) => state.kind === "live", within("the list live", context));
	followMembers(ref, ["templates"]);
	const found = (): FoundTemplates | undefined =>
		ref.status.value !== "found"
			? undefined
			: { kind: "found", templates: ref.templates.value.rows.map(({ position: _, ...template }) => template) };
	return eventually(() => {
		const value = found();
		if (value === undefined || !done(value)) throw new Error(`not yet: ${what}`);
		return value;
	});
}

/** The names of what `found` lists. */
const names = (found: FoundTemplates) => found.templates.map(({ name }) => name);

describe("the prompt templates a location gives", () => {
	it("lists project and user templates, each with its source, argument hint and file's full path", async () => {
		const project = await putTemplate(
			w!.work,
			"review",
			'---\ndescription: Reviews.\nargument-hint: "[focus]"\n---\nGo.\n',
		);
		const user = await putTemplate(w!.t.home, "commit", "Writes commits.\n", ".config/pi/prompts");
		const found = await listed(held(), (value) => value.templates.length === 2, "both templates");
		assert.deepEqual(found.templates, [
			{ name: "review", description: "Reviews.", argumentHint: "[focus]", path: project, source: "project" },
			{ name: "commit", description: "Writes commits.", path: user, source: "user" },
		]);
		assert.deepEqual(w!.t.errors, []);
	});

	it("lists a project and a user template of one name both, for the holder to choose by its switches", async () => {
		const project = await putTemplate(w!.work, "commit");
		const user = await putTemplate(w!.t.home, "commit", undefined, ".config/pi/prompts");
		const found = await listed(held(), (value) => value.templates.length === 2, "both files");
		assert.deepEqual(
			found.templates.map(({ path, source }) => [path, source]),
			[
				[project, "project"],
				[user, "user"],
			],
		);
	});

	it("shows a template created later", async () => {
		const ref = held();
		await listed(ref, (value) => value.templates.length === 0, "the first look");
		await putTemplate(w!.work, "review");
		await listed(ref, (value) => names(value).includes("review"), "the new template");
		assert.deepEqual(w!.t.errors, []);
	});

	it("shows a template's new description once its file changed", async () => {
		await putTemplate(w!.work, "review", "Old line.\n");
		const ref = held();
		await listed(ref, (value) => value.templates[0]?.description === "Old line.", "the first look");
		await putTemplate(w!.work, "review", "New line.\n");
		await listed(ref, (value) => value.templates[0]?.description === "New line.", "the new description");
		assert.deepEqual(w!.t.errors, []);
	});

	it("drops a template that was removed", async () => {
		const path = await putTemplate(w!.work, "review");
		const ref = held();
		await listed(ref, (value) => names(value).includes("review"), "the first look");
		await rm(path);
		await listed(ref, (value) => value.templates.length === 0, "the template gone");
		assert.deepEqual(w!.t.errors, []);
	});

	it("looks from the machine's home when no folder is given", async () => {
		await putTemplate(w!.work, "review");
		await putTemplate(w!.t.home, "commit", undefined, ".config/pi/prompts");
		const found = await listed(held(HOME_FOLDER), (value) => value.templates.length > 0, "the first look");
		assert.deepEqual(names(found), ["commit"], "the home's templates, not the working folder's");
	});
});

/** Waits until `ref` is live, its look failed and its rows none: what a person with Read alone sees outside. */
async function nothingFor(ref: Reference<typeof TemplatesList>, what: string): Promise<void> {
	await until(ref.state, (state) => state.kind === "live", within(`${what} live`, context));
	followMembers(ref, ["templates"]);
	await eventually(
		() => (ref.status.value === "failed" ? ref.templates.value.rows.length : undefined),
		(rows) => rows === 0,
	);
}

describe("who may see the prompt templates a location gives", () => {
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

	it("lets in a session's agents with Work on the machine", async () => {
		await putTemplate(w!.work, "review");
		const agents: PiRoamPrincipal = { kind: "worker", session: sessionOf(w!.session) };
		const found = await w!.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(TemplatesList, {
					workspace: w!.session,
					machine: w!.machine,
					folder: w!.work as FolderPath,
				});
				followMembers(ref, ["templates"]);
				return until(ref.templates, (value) => value.rows.length > 0, within("found", ctx));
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
