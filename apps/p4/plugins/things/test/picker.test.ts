// The Manage people picker (`picker.ts`, decision 110, R18): it offers the parties present in the workspace and in
// every workspace where the caller is present, named and filtered by `query`, never the whole directory but to the
// owner; its check (`offers`, asked in a put-in's operation) agrees with what it lists; everyone here and the
// agents are offered to no one.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { refused } from "./kind-server.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: string, name: string) =>
	store.make(
		{ kind: "things.workspace", familyMember: "things.plain", workspace: parent, name, input: {}, by: BY },
		context,
	);

async function person(name: string, ...workspaces: string[]): Promise<string> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	for (const workspace of workspaces) {
		await store.putParty({ workspace, party: { kind: "person", person: id }, source: BY }, context);
	}
	return id;
}

describe("the picker", () => {
	it("offers who is present where the caller is present, by name, filtered; its check agrees with its list", async () => {
		const [family, club, other] = [await plain(pi, "Family"), await plain(pi, "Club"), await plain(pi, "Other")];
		const ann = await person("Ann", family, club);
		await person("Leo", family);
		await person("Kim", club);
		const stranger = await person("Stranger", other);
		const caller = { kind: "person", person: ann } as const;
		const offered = await store.picker({ workspace: family, caller, query: "" }, context);
		assert.deepEqual(
			offered.map(({ name }) => name),
			["Ann", "Kim", "Leo"],
		);
		assert.deepEqual(
			(await store.picker({ workspace: family, caller, query: "le" }, context)).map(({ name }) => name),
			["Leo"],
		);
		for (const { party } of offered) await store.putParty({ workspace: family, party, source: BY, caller }, context);
		await refused(
			store.putParty(
				{ workspace: family, party: { kind: "person", person: stranger }, source: BY, caller },
				context,
			),
			"invalid",
			"notOffered",
		);
		await refused(
			store.putParty({ workspace: family, party: { kind: "everyone" }, source: BY, caller }, context),
			"invalid",
		);
	});

	it("offers the owner every person and group", async () => {
		const owner = await store.machineOwner({}, context);
		await person("Leo");
		await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		const offered = await store.picker(
			{ workspace: pi, caller: { kind: "person", person: owner.person }, query: "" },
			context,
		);
		assert.deepEqual(
			offered.map(({ name }) => name),
			["Ann", "Kids", "Leo"],
		);
	});

	it("lets the owner put in only what the owner's list holds: no everyone here, agents or session's agent (Opus)", async () => {
		const owner = (await store.machineOwner({}, context)).person;
		const caller = { kind: "person", person: owner } as const;
		const by = { kind: "person", person: owner } as const;
		for (const party of [
			{ kind: "everyone" },
			{ kind: "agents" },
			{ kind: "agent", session: "no-such-session" },
		] as const) {
			await refused(store.putParty({ workspace: pi, party, source: by, caller }, context), "invalid", "notOffered");
		}
	});
});
