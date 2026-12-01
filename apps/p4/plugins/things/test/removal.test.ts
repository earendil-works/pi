// A workspace's removal (`removal.ts`, `tree.ts`'s `cut` and `clear`; target §8): its line goes in one commit (the
// subtree gives nothing from then on), the rest in background commits, one workspace each; every kind's and family
// member's `workspaceGone` is told for each, retried until it succeeds, also after a restart of the store; a family
// member uninstalled meanwhile is not told later (the hooks registered when a workspace goes run, then its gone row
// drops); each hook is looked up as it is called (a plugin reloaded while an earlier hook runs is told by its new
// code); Pi is never removed.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type Reference, until } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { Gives, ThingHooks, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { defineThing } from "../kind.ts";
import { thingFamilyMemberServer, thingServer } from "../thing-server.ts";
import { DEVICES, NO_REMOTE, REMOTE, Remote } from "./devices.ts";
import { Board, LEAF, TestLeaf } from "./kinds.ts";
import { THINGS, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

/** A tick label (no catalog needed here). */
const label = (key: string) => ({ namespace: "test", key, params: [] });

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
			() => w.runs("things.remove"),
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
			() => w.runs("things.gone"),
			(count) => count === 0,
			5000,
		);
	});

	it("tells a family member uninstalled meanwhile nothing later: a workspace gone without it is not its", async () => {
		const gone: string[] = [];
		const remote = defineFacet((host) =>
			thingFamilyMemberServer(host, Remote, {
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
			() => w.runs("things.gone"),
			(count) => count === 0,
		);
		await w.reload(REMOTE.name, context, remote);
		assert.deepEqual(gone, [early]);
	});

	it("looks each kind's `workspaceGone` up as it calls it: one reloaded while an earlier one runs is told by its new code", async () => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const told: string[] = [];
		const kind = (name: string) => defineThing(name, { version: 1, ticks: { use: { label: label("use") } } });
		const First = kind("test.first");
		const Second = kind("test.second");
		const second = (code: string) =>
			defineFacet((host) =>
				thingServer(host, Second, { implement: () => ({}), workspaceGone: async () => void told.push(code) }),
			);
		await w.close(context);
		w = await world(context, [
			{
				name: "test-first",
				facet: defineFacet((host) =>
					thingServer(host, First, {
						implement: () => ({}),
						workspaceGone: async () => {
							entered.resolve();
							await release.promise;
						},
					}),
				),
			},
			{ name: "test-second", facet: second("old") },
		]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		try {
			const team = await space(pi, "Team");
			await store.removeWorkspace({ workspace: team }, context);
			await entered.promise;
			// The new code registers as its contributor object activates, after the reload: the first hook still runs.
			const hooks = await w.host.registry(ThingHooks, context);
			const old = hooks.value.get(Second.name)?.value;
			await w.reload("test-second", context, second("new"));
			await until(hooks, (now) => now.get(Second.name)?.value !== old, context);
			release.resolve();
			await eventually(
				() => w.runs("things.gone"),
				(count) => count === 0,
			);
			assert.deepEqual(told, ["new"]);
		} finally {
			// A failed case leaves no hook hanging over the close.
			release.resolve();
		}
	});

	it("refuses Pi", async () => {
		await assert.rejects(store.removeWorkspace({ workspace: pi }, context), /Pi is never removed/);
		assert.equal((await store.workspaces.one.page({ workspace: pi }, 1, context)).items.length, 1);
	});
});
