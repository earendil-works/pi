// A page's named agents (`agent-names.ts`, B4), on a client host linked to the things plugin's server as a person, as
// a page is: a session's agent is named by the session's name for a reader present in that session, and not for one who
// isn't (the hidden-names rule, through `Workspace`'s admission); a rename reaches the name; components naming one
// session share one hold, released after the last; the store of a host that is gone is collected.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type Host,
	memoryLinkPair,
	type P4Principal,
	type Reference,
} from "@earendil-works/p4/v1";
import { collected, eventually } from "../../../test/until.ts";
import { agentNamesOf } from "../agent-names.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;
const clients: Host<P4Principal>[] = [];

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(async () => {
	for (const client of clients.splice(0)) await client.close(context);
	await w.close(context);
});

/** A page's host signed in as `principal`, linked to the test server. */
async function page(principal: P4Principal): Promise<Host<P4Principal>> {
	const [toServer, fromClient] = memoryLinkPair();
	const client = createHost<P4Principal>({ readyTimeout: 2000, onError: () => {} });
	w.host.accept(fromClient, { principal }, context);
	client.connect(toServer, { principal: { kind: "server" } }, context);
	await client.load([], context);
	clients.push(client);
	return client;
}

/** A person put into `workspace`; their principal. */
async function person(name: string, workspace: string): Promise<Extract<P4Principal, { kind: "person" }>> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	await store.putParty({ workspace, party: { kind: "person", person: id }, source: BY }, context);
	return { kind: "person", id, name };
}

describe("a page's named agents", () => {
	it("name a session for a reader present there, and not for one who isn't; a rename reaches the name", async () => {
		const session = await store.make(
			{
				kind: "things.workspace",
				familyMember: "things.plain",
				workspace: pi,
				name: "Deploy fix",
				input: {},
				by: BY,
			},
			context,
		);
		const other = await store.make(
			{ kind: "things.workspace", familyMember: "things.plain", workspace: pi, name: "Other", input: {}, by: BY },
			context,
		);
		const [anna, leo] = [await person("Anna", session), await person("Leo", other)];
		const annas = agentNamesOf(await page(anna));
		const leos = agentNamesOf(await page(leo));
		annas.acquire(session);
		leos.acquire(session);
		await eventually(
			() => annas.name(session),
			(name) => name === "Deploy fix",
		);
		await store.rename({ thing: session, name: "Deploy fix 2" }, context);
		await eventually(
			() => annas.name(session),
			(name) => name === "Deploy fix 2",
		);
		// Leo is present in a sibling only: the session's `Workspace` denies him, and he reads no name.
		assert.equal(leos.name(session), undefined);
		// Anna taken out of the session: her name of it goes.
		await store.removeParty({ workspace: session, party: { kind: "person", person: anna.id } }, context);
		await eventually(
			() => annas.name(session),
			(name) => name === undefined,
		);
	});

	it("share one hold per session among the components naming it, released after the last; versions change with names", async () => {
		const session = await store.make(
			{ kind: "things.workspace", familyMember: "things.plain", workspace: pi, name: "s1", input: {}, by: BY },
			context,
		);
		const host = await page(await person("Anna", session));
		const names = agentNamesOf(host);
		assert.equal(agentNamesOf(host), names);
		const heard: number[] = [];
		const stop = names.subscribe(() => heard.push(names.version()));
		names.acquire(session);
		names.acquire(session);
		await eventually(
			() => names.name(session),
			(name) => name === "s1",
		);
		names.release(session);
		assert.equal(names.name(session), "s1");
		names.release(session);
		assert.equal(names.name(session), undefined);
		stop();
		assert.deepEqual(heard, [1, 2]);
	});

	it("are collected with their page's host", async () => {
		const refs = await (async () => {
			const host = createHost<P4Principal>({ readyTimeout: 2000, onError: () => {} });
			const names = agentNamesOf(host);
			await host.close(context);
			return [new WeakRef(host), new WeakRef(names)];
		})();
		assert.ok(await collected(refs));
	});
});
