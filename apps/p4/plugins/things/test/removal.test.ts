// A workspace's removal (`removal.ts`, `tree.ts`'s `cut` and `clear`; target §8): its line goes in one commit (the
// subtree gives nothing from then on), the rest in background commits, one workspace each; every kind's and family
// member's `workspaceGone` is told for each, retried until it succeeds, also after a restart of the store; a family
// member uninstalled meanwhile is not told later (the hooks registered when a workspace goes run, then its gone row
// drops); Pi is never removed; a removal waits for the store to serve before it touches anything.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type Reference,
	withCancel,
} from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { Removal } from "../removal.ts";
import { thingFamilyMemberServer } from "../thing-server.ts";
import { DEVICES, NO_REMOTE, REMOTE, Remote } from "./devices.ts";
import { Board, LEAF, TestLeaf } from "./kinds.ts";
import { THINGS, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	LEAF.gone.length = 0;
	LEAF.goneFails = 0;
});

afterEach(() => w.close(context));

/** A workspace of family member `familyMember` under `parent`. */
const space = (parent: string, name: string, familyMember = "things.plain") =>
	store.make({ kind: "things.workspace", familyMember, workspace: parent, name, input: {}, by: BY }, context);

describe("a workspace's removal", () => {
	it("cuts the line in one commit: the subtree gives nothing at once; the rest goes in the background", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const team = await space(pi, "Team");
		const inner = await space(team, "Inner");
		const s1 = await space(inner, "s1", TestLeaf.name);
		await store.putParty({ workspace: team, party: { kind: "person", person: ada }, source: BY }, context);
		const thing = await store.make({ kind: Board.name, name: "b", workspace: inner, input: {}, by: BY }, context);
		const gives = await w.host.get(Gives, { workspace: inner, caller: `person:${ada}` }, context);
		assert.ok(gives.answers.value[thing] !== undefined);
		await store.removeWorkspace({ workspace: team }, context);
		// Right after the cut, before the background commits: nothing is given there.
		assert.deepEqual(gives.answers.value, {});
		await eventually(
			() => w.rows("workspaces").map(({ workspace }) => workspace),
			(left) => left.length === 1 && left[0] === pi,
		);
		await eventually(
			() => w.rows("removing").length,
			(count) => count === 0,
		);
		assert.ok(!w.rows("things").some((row) => row.thing === thing));
		await eventually(
			() => LEAF.gone,
			(gone) => gone.includes(s1),
		);
		gives.release();
	});

	it("tells a failed `workspaceGone` again until it succeeds, also after the store restarts", async (t) => {
		t.mock.method(console, "error", () => {});
		const team = await space(pi, "Team");
		const s1 = await space(team, "s1", TestLeaf.name);
		LEAF.goneFails = 1;
		await store.removeWorkspace({ workspace: team }, context);
		await w.reload(THINGS.name, context);
		await eventually(
			() => LEAF.gone,
			(gone) => gone.includes(s1),
			5000,
		);
		await eventually(
			() => w.rows("gone").length,
			(count) => count === 0,
			5000,
		);
	});

	it("tells a family member uninstalled meanwhile nothing later: a workspace gone without it is not its", async () => {
		const gone: string[] = [];
		const remote = defineFacet((_host, self) =>
			thingFamilyMemberServer(self, Remote, {
				connect: async () => "",
				describe: async () => "",
				workspaceGone: async (workspace) => void gone.push(workspace),
			}),
		);
		await w.close(context);
		w = await world(context, [DEVICES, { name: REMOTE.name, facet: remote }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const early = await space(pi, "Early");
		await store.removeWorkspace({ workspace: early }, context);
		await eventually(
			() => gone,
			(told) => told.includes(early),
		);
		await w.reload(REMOTE.name, context, NO_REMOTE);
		const team = await space(pi, "Team");
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => w.rows("gone").length,
			(count) => count === 0,
		);
		await w.reload(REMOTE.name, context, remote);
		assert.deepEqual(gone, [early]);
	});

	it("refuses Pi", async () => {
		await assert.rejects(store.removeWorkspace({ workspace: pi }, context), /Pi is never removed/);
		assert.equal((await store.workspaces.one.page({ workspace: pi }, 1, context)).items.length, 1);
	});
});

describe("waiting for the store to serve", () => {
	it("a never-served removal's resume ends with its context", async () => {
		const unreachable = () => {
			throw new Error("the store was reached before it served");
		};
		const removal = new Removal({
			removing: undefined as never,
			gone: undefined as never,
			read: unreachable,
			under: unreachable,
			clear: unreachable,
			workspaceGones: () => new Map(),
		});
		const cancelled = withCancel(context);
		const resuming = removal.resume(cancelled.context as Ctx<P4Principal>);
		cancelled.cancel("closed");
		await resuming;
	});
});
