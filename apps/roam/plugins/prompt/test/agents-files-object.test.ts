// `AgentsFilesList` (`agents-files-object.ts`) on a real server, This device the location's machine, a folder of the
// case's own its working folder and the server's machine's home in it too. Pins: the files an agent there gets, in
// prompt order, each with its switch and its full path; a folder's first name only, `CLAUDE.md` where no
// `AGENTS.md` is; an empty file left out; a file created, emptied or removed changes the list without anyone asking
// again; the machine's home when no folder is given; a person let in on nothing of the machine is denied; a person
// with Read alone sees nothing where the place has no folders, also when Use is taken back to Read on the same hold;
// a session's participant sees only the files inside the session's folders (never a parent folder's or the global
// one).

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	editor,
	type FolderPath,
	followMembers,
	type Host,
	type KindName,
	type PiRoamPrincipal,
	type Reference,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { AgentsFilesList, type FileRow } from "../agents-files-list.ts";
import { HOME_FOLDER } from "../listed-location.ts";

/** One case's world: the server, the project, This device, the owner and the folders. */
type World = {
	readonly t: TestServer;
	readonly project: WorkspaceId;
	readonly machine: MachineId;
	readonly anna: PagePerson;
	readonly client: Host<PiRoamPrincipal>;
	/** The case's folder: the home and the working folder are in it. */
	readonly folder: string;
	readonly work: string;
};

/** A found list's files, as `[path, switch]`. */
type Listed = readonly (readonly [string, string])[];

let w: World | undefined;
/** `HOME` before the case, put back after it. */
let home: string | undefined;

beforeEach(async () => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-agents-files-list-")));
	home = process.env.HOME;
	// The server's machine's global file is found through Node's home folder, which reads `HOME`.
	process.env.HOME = join(folder, "home");
	await mkdir(join(folder, "home/.config/pi"), { recursive: true });
	await writeFile(join(folder, "home/.config/pi/AGENTS.md"), "Answer briefly.");
	const work = join(folder, "work");
	await mkdir(work);
	await writeFile(join(work, "AGENTS.md"), "Use npm.");
	const t = await testServer({ plugins: [] }, context);
	const { project, machine } = await t.host.root(async (ctx) => {
		const store = await thingsStore(t.host, ctx);
		const pi = store.pi;
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing is a machine.
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		const make = (kind: KindName, workspace: WorkspaceId, name: string, input: object) =>
			store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
		const project = await make(Project.name, pi, "webshop", { folder: work });
		return { project, machine };
	}, context);
	const anna = await owner(t, context);
	w = { t, project, machine, anna, client: await t.client(anna, context), folder, work };
});

afterEach(async () => {
	try {
		await w?.t.close(context);
	} finally {
		if (home === undefined) delete process.env.HOME;
		else process.env.HOME = home;
		if (w !== undefined) await rm(w.folder, { recursive: true, force: true });
		w = undefined;
	}
});

/** The list at `folder` (the working folder unless given) held by `client` (the owner's unless given). */
function held(
	folder: FolderPath | typeof HOME_FOLDER = w!.work as FolderPath,
	client: Host<PiRoamPrincipal> = w!.client,
): Reference<typeof AgentsFilesList> {
	return client.hold(AgentsFilesList, { workspace: w!.project, machine: w!.machine, folder }, context);
}

/** Waits until the list is found and `done` takes its files; those files. */
async function listed(ref: Reference<typeof AgentsFilesList>, done: (files: Listed) => boolean, what: string) {
	await until(ref.state, (state) => state.kind === "live", within("the list live", context));
	followMembers(ref, ["files"]);
	return eventually(() => {
		const files = ref.status.value === "found" ? filesOf(ref.files.value.rows) : undefined;
		if (files === undefined || !done(files)) throw new Error(`not yet: ${what}`);
		return files;
	});
}

/**
 * A found list's files in the case's folder as `[path, switch]`. The walk from `/` also finds a file in a folder above
 * it, outside the case (`~/AGENTS.md` when the temporary folder is under the home).
 */
function filesOf(files: readonly FileRow[]): Listed {
	return files
		.filter((file) => file.path.startsWith(`${w!.folder}${sep}`))
		.map((file) => [file.path, file.source] as const);
}

/** The server's global file's full path. */
function global(): string {
	return join(w!.folder, "home/.config/pi/AGENTS.md");
}

/** Whether `files` lists `path`. */
function has(files: Listed, path: string): boolean {
	return files.some(([listed]) => listed === path);
}

/** Waits until `ref` is live, its look failed and its files none: what a person with Read alone sees outside. */
async function nothingFor(ref: Reference<typeof AgentsFilesList>, what: string): Promise<void> {
	await until(ref.state, (state) => state.kind === "live", within(`${what} live`, context));
	followMembers(ref, ["files"]);
	await eventually(
		() => (ref.status.value === "failed" ? ref.files.value.rows.length : undefined),
		(rows) => rows === 0,
	);
}

describe("the AGENTS.md files a location gives", () => {
	it("lists the global file and the working folder's, in prompt order, each with its switch", async () => {
		const workFile = join(w!.work, "AGENTS.md");
		const files = await listed(held(), (list) => has(list, workFile), "the working folder's file");
		assert.deepEqual(files, [
			[global(), "serverGlobal"],
			[workFile, "workingFolder"],
		]);
		assert.deepEqual(w!.t.errors, []);
	});

	it("takes a folder's first name only: CLAUDE.md where no AGENTS.md is", async () => {
		await writeFile(join(w!.work, "CLAUDE.md"), "Be kind.");
		await writeFile(join(w!.folder, "CLAUDE.md"), "Be brief.");
		const files = await listed(held(), (list) => has(list, join(w!.folder, "CLAUDE.md")), "the folder's CLAUDE.md");
		assert.ok(has(files, join(w!.work, "AGENTS.md")), "the working folder's AGENTS.md");
		assert.ok(!has(files, join(w!.work, "CLAUDE.md")), "its CLAUDE.md gives way");
		assert.deepEqual(w!.t.errors, []);
	});

	it("leaves an empty file out", async () => {
		await writeFile(join(w!.folder, "AGENTS.md"), "");
		const files = await listed(held(), (list) => list.length > 0, "the first look");
		assert.ok(!has(files, join(w!.folder, "AGENTS.md")), "the empty file left out");
		assert.deepEqual(w!.t.errors, []);
	});

	it("shows a file created later", async () => {
		const ref = held();
		await listed(ref, (list) => has(list, join(w!.work, "AGENTS.md")), "the first look");
		await writeFile(join(w!.folder, "AGENTS.md"), "Use tabs.");
		const files = await listed(ref, (list) => has(list, join(w!.folder, "AGENTS.md")), "the new file");
		assert.deepEqual(
			files.map(([path]) => path),
			[global(), join(w!.folder, "AGENTS.md"), join(w!.work, "AGENTS.md")],
			"the new file between the global and the working folder's",
		);
		assert.deepEqual(w!.t.errors, []);
	});

	it("drops a file that was removed", async () => {
		const ref = held();
		const workFile = join(w!.work, "AGENTS.md");
		await listed(ref, (list) => has(list, workFile), "the first look");
		await unlink(workFile);
		await listed(ref, (list) => !has(list, workFile), "the file gone");
		assert.deepEqual(w!.t.errors, []);
	});

	it("drops a file that was emptied", async () => {
		const ref = held();
		const workFile = join(w!.work, "AGENTS.md");
		await listed(ref, (list) => has(list, workFile), "the first look");
		await writeFile(workFile, "");
		await listed(ref, (list) => !has(list, workFile), "the emptied file gone");
		assert.deepEqual(w!.t.errors, []);
	});

	it("looks from the machine's home when no folder is given", async () => {
		const files = await listed(held(HOME_FOLDER), (list) => list.length > 0, "the first look");
		assert.deepEqual(files, [[global(), "serverGlobal"]], "the home's walk finds the global file only");
		assert.deepEqual(w!.t.errors, []);
	});
});

describe("who may see the AGENTS.md files a location gives", () => {
	it("denies a person let in on nothing of the machine", async () => {
		const mia = await person(w!.t, { name: "Mia" }, context);
		const ref = held(undefined, await w!.t.client(mia, context));
		const state = await until(ref.state, (value) => value.kind === "failed", within("Mia denied", context));
		assert.ok(state.kind === "failed" && state.cause.kind === "denied", "denied");
	});

	it("shows a person with Read alone nothing where the place has no folders", async () => {
		// A Viewer of the project: Read alone on This device, and a project has no folders of its own.
		const leo = await person(w!.t, { name: "Leo", in: [w!.project], role: viewer }, context);
		const ref = held(undefined, await w!.t.client(leo, context));
		await nothingFor(ref, "Leo's list");
	});

	it("takes the files from a person on the same hold once Use is taken back to Read", async () => {
		const leo = await person(w!.t, { name: "Leo", in: [w!.project], role: editor }, context);
		const ref = held(undefined, await w!.t.client(leo, context));
		await listed(ref, (list) => list.length > 0, "Leo's first look");
		await w!.t.host.root(async (ctx) => {
			const party = { kind: "person", person: leo.person } as const;
			await (await thingsStore(w!.t.host, ctx)).setRole(
				{ workspace: w!.project, party, role: "viewer", source: { kind: "manual" }, by: BY },
				ctx,
			);
		}, context);
		await nothingFor(ref, "Leo's list with Read alone");
	});

	it("shows a session's participant only the files inside the session's folders", async () => {
		await mkdir(join(w!.work, "app"));
		await writeFile(join(w!.work, "app/AGENTS.md"), "Test first.");
		const app = join(w!.work, "app");
		const session = await w!.t.host.root(async (ctx) => {
			const store = await thingsStore(w!.t.host, ctx);
			const input = { location: { kind: "folder", location: { machine: w!.machine, folder: app } } };
			return store.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: w!.project, name: "Fix", input, by: BY },
				ctx,
			);
		}, context);
		const ben = await person(w!.t, { name: "Ben", in: [session], role: "participant" }, context);
		const client = await w!.t.client(ben, context);
		const ref = client.hold(
			AgentsFilesList,
			{ workspace: session, machine: w!.machine, folder: app as FolderPath },
			context,
		);
		const files = await listed(ref, (list) => list.length > 0, "Ben's files");
		// The working folder's parent's AGENTS.md and the global one are outside the session's folder.
		assert.deepEqual(files, [[join(app, "AGENTS.md"), "workingFolder"]]);
	});
});
