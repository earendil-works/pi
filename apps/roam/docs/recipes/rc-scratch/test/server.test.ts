// The scratch folders (`server.ts`) on a real server: a session's folder goes once the session is archived and once it
// is removed, and a restore makes none again; at a start the folders of sessions that went while the plugin was off go,
// a live session's stays.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { ScratchFolders } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BY = { kind: "plugin", plugin: ids.plugin("acme.scratch") } as const;

let t: TestServer;
/** A project below Pi, the sessions' parent. */
let home: WorkspaceId;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	home = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const input = { folder: ids.folder(t.home) };
		const pi = await things.pi({}, ctx);
		return (await makeWorkspace(things, Project, { workspace: pi, name: "Home", input, by: BY }, ctx)).workspace;
	});
});

afterEach(() => t?.close(context));

/** Runs `fn` as trusted server code. */
function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

/** A session `name` in Home; its id. */
const session = (name: string) =>
	asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made = await makeWorkspace(things, SessionWorkspace, { workspace: home, name, input: {}, by: BY }, ctx);
		return sessionOf(made.workspace);
	});

/** Session `of`'s scratch folder, made now. */
const folder = (of: SessionId) =>
	asServer(async (ctx) => (await ctx.get(ScratchFolders, {})).folder({ session: of }, ctx));

/** Archives (`archived`) or restores session `of` in Home, or removes it, as server code (every tick: Move on Home). */
const change = (of: SessionId, to: "archived" | "restored" | "removed") =>
	asServer(async (ctx) => {
		const parent = withTicks(await ctx.get(Workspace, { workspace: home }), "move")!;
		if (to === "removed") await parent.removeWorkspace({ workspace: of }, ctx);
		else await parent.archiveWorkspace({ workspace: of, archived: to === "archived" }, ctx);
	});

/** Resolves once `path` is gone: the handler runs after the commit, in the background. */
async function goneAt(path: string): Promise<void> {
	while (existsSync(path)) await new Promise((resolve) => setTimeout(resolve, 10));
}

describe("a session's scratch folder", () => {
	it("goes once the session is archived, and once it is removed; a restore makes none again", async () => {
		const errands = await session("Errands");
		const chores = await session("Chores");
		const errandsFolder = await folder(errands);
		const choresFolder = await folder(chores);
		await change(errands, "archived");
		await goneAt(errandsFolder);
		await change(errands, "restored");
		await change(chores, "removed");
		await goneAt(choresFolder);
		assert.equal(existsSync(errandsFolder), false, "a restore makes no folder");
	});

	it("at a start, the folders of sessions that went while the plugin was off go; a live one's stays", async () => {
		const live = await session("Live");
		const archived = await session("Archived");
		const removed = await session("Removed");
		await change(archived, "archived");
		await change(removed, "removed");
		// The handler is told in commit order: once a later session's folder went, it is done with these two.
		const later = await session("Later");
		const laterFolder = await folder(later);
		await change(later, "archived");
		await goneAt(laterFolder);
		// Folders made for them anyway, as if the plugin had been off as they went: the handler was told nothing of them.
		const folders = { live: await folder(live), archived: await folder(archived), removed: await folder(removed) };
		t = await t.restart(context);
		await goneAt(folders.archived);
		await goneAt(folders.removed);
		assert.equal(existsSync(folders.live), true, "a live session's folder stays");
	});
});
