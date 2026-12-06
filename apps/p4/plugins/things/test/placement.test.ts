// Where a party may be named (`placement.ts`, target §8, §10, §11; decisions 162, 164): a group a workspace manages is
// put in and named by tick rows only at or below that workspace (`putParty`, `setTicks`, `setTick`); a workspace's
// Guests group's rows are written like any group's (capped by Everyone's where they are read); a management
// tick is never given to the Agents row (withholding it there is a veto, allowed); an owner's Manage ticks are never
// withheld; removing a row is always allowed. Each refusal writes nothing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Reference,
	type ThingOrWorkspaceId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A plain workspace under `parent`. */
const plain = (name: string, parent = pi) =>
	store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by: BY },
		context,
	);

/** A group `workspace` manages (outside: its Guests group's shape). */
const managedGroup = async (workspace: WorkspaceId, outside = false): Promise<Party> => ({
	kind: "group",
	group: await store.makeGroup({ name: "g", managedBy: { kind: "workspace", workspace }, outside }, context),
});

/** One tick row of `party` on `thing` in `workspace`, as the test plugin (`gives` left out: removed). */
const row = (workspace: WorkspaceId, thing: ThingOrWorkspaceId, party: Party, tick: string, gives?: boolean) =>
	store.setTicks(
		{ source: BY, ticks: [{ workspace, thing, party, tick, ...(gives === undefined ? {} : { gives }) }] },
		context,
	);

/** The stored tick rows (all of them). */
const ticks = () => w.rows("ticks").length;

describe("a workspace-managed group stays in its subtree (decision 162)", () => {
	it("is put in and named by rows at or below its managing workspace, refused elsewhere (`setTicks`, `setTick`)", async () => {
		const family = await plain("Family");
		const corner = await plain("Kids' corner", family);
		const coding = await plain("Coding");
		const kids = await managedGroup(family);
		await store.putParty({ workspace: family, party: kids, source: BY }, context);
		await store.putParty({ workspace: corner, party: kids, source: BY }, context);
		await assert.rejects(store.putParty({ workspace: coding, party: kids, source: BY }, context), /managed by/);
		await assert.rejects(store.putParty({ workspace: pi, party: kids, source: BY }, context), /managed by/);
		const board = await store.make({ kind: Board.name, name: "b", workspace: coding, input: {}, by: BY }, context);
		const before = ticks();
		await assert.rejects(row(coding, board, kids, "draw", true), /managed by/);
		await assert.rejects(row(coding, coding, kids, "link", true), /managed by/);
		await assert.rejects(
			store.setTick({ workspace: coding, thing: board, party: kids, tick: "draw", gives: false }, context),
			/managed by/,
		);
		assert.equal(ticks(), before);
		await row(corner, corner, kids, "link", true);
		assert.equal(ticks(), before + 1);
	});
});

describe("a workspace's Guests group: its rows as any group's, in its subtree", () => {
	it("takes tick rows given and withheld where its workspace is, and none outside it", async () => {
		const shop = await plain("Weekly shop");
		const other = await plain("Other");
		const guests = await managedGroup(shop, true);
		await store.putParty({ workspace: shop, party: guests, source: BY }, context);
		const before = ticks();
		await row(shop, shop, guests, "link", true);
		await store.setTick({ workspace: shop, thing: shop, party: guests, tick: "hide", gives: false }, context);
		assert.equal(ticks(), before + 2, "a Guests group's rows are written");
		await assert.rejects(row(other, other, guests, "link", true), /managed by/);
		assert.equal(ticks(), before + 2);
	});
});

describe("management ticks go to named parties only (decision 164)", () => {
	it("refuses Manage people and Manage ticks given to the Agents row; a veto there and a named agent's are allowed", async () => {
		const family = await plain("Family");
		const agents: Party = { kind: "agents" };
		const before = ticks();
		await assert.rejects(row(family, family, agents, "managePeople", true), /never the agents/);
		await assert.rejects(
			store.setTick({ workspace: family, thing: family, party: agents, tick: "manageTicks", gives: true }, context),
			/never the agents/,
		);
		assert.equal(ticks(), before);
		await store.setTick(
			{ workspace: family, thing: family, party: agents, tick: "manageTicks", gives: false },
			context,
		);
		await row(family, family, { kind: "agent", session: ids.session("setup") }, "managePeople", true);
		await row(family, family, agents, "link", true);
		assert.equal(ticks(), before + 3);
	});
});

describe("an owner's Manage ticks", () => {
	it("can't be withheld (the write refused); given, cleared and another person's withheld go through", async () => {
		const family = await plain("Family");
		const owner = await store.machineOwner({}, context);
		const anna: Party = { kind: "person", person: owner.person };
		const leo: Party = { kind: "person", person: await store.createPerson({ name: "Leo", madeBy: BY }, context) };
		const before = ticks();
		await assert.rejects(
			store.setTick({ workspace: family, thing: family, party: anna, tick: "manageTicks", gives: false }, context),
			/can't be withheld/,
		);
		await assert.rejects(row(family, family, anna, "manageTicks", false), /can't be withheld/);
		assert.equal(ticks(), before);
		await store.setTick(
			{ workspace: family, thing: family, party: anna, tick: "managePeople", gives: false },
			context,
		);
		await store.setTick({ workspace: family, thing: family, party: anna, tick: "manageTicks", gives: true }, context);
		await store.setTick({ workspace: family, thing: family, party: anna, tick: "manageTicks" }, context);
		await store.setTick({ workspace: family, thing: family, party: leo, tick: "manageTicks", gives: false }, context);
		assert.equal(ticks(), before + 2);
	});
});
