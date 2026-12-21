// A desk's notes (`server.ts`, `place-folders.ts`) on a real server, This device the notes' machine: a person with Read
// alone at a desk (its Viewer) reads a note in the desk's folder and is refused one outside it, also through a link
// inside; a person with Use (an Editor of Pi) reads anywhere; a desk without a folder gives Read nothing.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, person, refused, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Desk, Note } from "../contract.ts";
import { DeskStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let device: MachineId;
let pi: WorkspaceId;
/** The case's own folders: the desk's, and one beside it. */
let desk: string;
let outside: string;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	({ device, pi } = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		// This device's one thing implements the machine interface.
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", ctx))) as MachineId;
		return { device: machine, pi: await (await ctx.get(Things, {})).pi({}, ctx) };
	}, context));
	desk = await realpath(await mkdtemp(join(tmpdir(), "rc-desk-")));
	outside = await realpath(await mkdtemp(join(tmpdir(), "rc-desk-out-")));
	await writeFile(join(desk, "todo.md"), "Water the plants.");
	await writeFile(join(outside, "secret.md"), "Not for the desk.");
});

afterEach(async () => {
	await t?.close(context);
	await rm(desk, { recursive: true, force: true });
	await rm(outside, { recursive: true, force: true });
});

/** A desk below Pi, its folder `folder` on This device (none when left out), set as server code. */
async function deskAt(folder?: string): Promise<WorkspaceId> {
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { workspace } = await makeWorkspace(
			things,
			Desk,
			{ workspace: pi, name: "Desk", input: {}, by: { kind: "plugin", plugin: ids.plugin("acme.desk") } },
			ctx,
		);
		const store = await ctx.get(DeskStore, {});
		if (folder !== undefined)
			await store.setFolder({ desk: workspace, machine: device, folder: ids.folder(folder) }, ctx);
		return workspace;
	}, context);
}

/** The note at `path` as `who` reads it from `workspace`. */
function read(who: PiRoamPrincipal, workspace: WorkspaceId, path: string): Promise<{ text: string }> {
	return t.host.root(
		async (ctx) => (await ctx.get(Note, { workspace, machine: device, path })).read({}, ctx),
		context,
		{ principal: who },
	);
}

describe("a desk's notes", () => {
	it("reach a person with Read alone in the desk's folder, and no further", async () => {
		const workspace = await deskAt(desk);
		const ben = await person(t, { name: "Ben", in: [workspace], role: "viewer" }, context);
		assert.deepEqual(await read(ben, workspace, join(desk, "todo.md")), { text: "Water the plants." });
		await refused(read(ben, workspace, join(outside, "secret.md")), "forbidden", "outsideFolders");
		await symlink(join(outside, "secret.md"), join(desk, "link.md"));
		await refused(read(ben, workspace, join(desk, "link.md")), "forbidden", "outsideFolders");
	});

	it("reach a person with Use anywhere on the machine", async () => {
		const workspace = await deskAt(desk);
		const ann = await person(t, { name: "Ann", in: [pi] }, context);
		assert.deepEqual(await read(ann, workspace, join(outside, "secret.md")), { text: "Not for the desk." });
	});

	it("give a person with Read nothing at a desk without a folder", async () => {
		const workspace = await deskAt();
		const ben = await person(t, { name: "Ben", in: [workspace], role: "viewer" }, context);
		await refused(read(ben, workspace, join(desk, "todo.md")), "forbidden", "outsideFolders");
	});
});
