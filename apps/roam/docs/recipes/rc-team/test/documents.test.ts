// Every document of a team (`TeamDocuments`) on a real server, as one reader holds it: those they may open wherever they
// are below the team, the newest first, live as one is made and as one is shared with them alone.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	SelectionList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { person, type TestServer, testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { Team, TeamDocuments } from "../contract.ts";
import { fileDocument } from "../filing.ts";
import { teamPlugin } from "../plugin.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BY = { kind: "plugin", plugin: teamPlugin.name } as const;

let t: TestServer;
/** A team with two more in it, one of them private. */
let acme: WorkspaceId;
let below: WorkspaceId;
let vault: WorkspaceId;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const team = async (workspace: WorkspaceId, name: string) =>
			(await makeWorkspace(things, Team, { workspace, name, input: {}, by: BY }, ctx)).workspace;
		acme = await team(await things.pi({}, ctx), "Acme");
		[below, vault] = [await team(acme, "Below"), await team(acme, "Vault")];
	}, context);
	await (await thingsStore(t.host, context)).setPrivate({ workspace: vault, private: true }, context);
});
afterEach(() => t?.close(context));

/** Makes a document in `workspace`, as server code. */
const file = (workspace: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) => fileDocument(await ctx.get(Things, {}), { workspace, name, markdown: name }, ctx),
		context,
	);

/** Runs `fn` as `principal` holding the team's documents: `shown(names)` waits until these are its rows, in order. */
function reading(
	principal: PiRoamPrincipal,
	fn: (shown: (names: readonly string[]) => Promise<unknown>, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	return t.host.root(
		async (ctx) => {
			const params = { screen: "test", selection: TeamDocuments.name, workspace: acme };
			const { list } = await ctx.get(SelectionList, params);
			(await list.watch(ctx)).start(async () => {});
			const shown = (names: readonly string[]) =>
				until(
					list,
					({ rows }) => rows.map(({ name }) => name).join() === names.join(),
					within(`the documents ${names.join()}`, ctx),
				);
			await fn(shown, ctx);
		},
		context,
		{ principal },
	);
}

it("lists a reader the documents they may open, wherever below the team, the newest first, live", async () => {
	await file(acme, "first");
	await file(below, "second");
	const secret = await file(vault, "secret");
	const ann = await person(t, { name: "Ann", in: [acme], role: "viewer" }, context);
	await reading(ann, async (shown) => {
		await shown(["second", "first"]);
		await file(below, "third");
		await shown(["third", "second", "first"]);
		// Shared with her alone, from a team she isn't in.
		const party = { kind: "person", person: ann.person } as const;
		const store = await thingsStore(t.host, context);
		await store.setRole({ workspace: vault, thing: secret, party, role: "viewer", source: BY, by: BY }, context);
		await shown(["third", "secret", "second", "first"]);
	});
	assert.deepEqual(t.errors, []);
});
