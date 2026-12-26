// A workspace's removal (`removal.ts`, `tree.ts`'s `cut` and `clear`; target §8): its line goes in one commit (the
// subtree gives nothing from then on), the rest in background commits, one workspace each; every kind's and workspace
// kind's `workspaceGone` is told for each, retried until it succeeds, also after a restart of the store; a kind
// uninstalled meanwhile is not told later (the hooks registered when a workspace goes run, then its gone row
// drops); each hook is looked up as it is called (a plugin reloaded while an earlier hook runs is told by its new
// code); Pi is never removed.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	plugin,
	type Reference,
	type Source,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Gives, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { KindHooks, ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import { eventually } from "../until.ts";
import { Board, LEAF, TestArea, TestLeaf } from "./kinds.ts";
import { THINGS, type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A tick label (no catalog needed here). */
const label = (key: string) => ({ namespace: "test", key, params: [] });

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	LEAF.gone.length = 0;
	LEAF.goneFails = 0;
});

afterEach(() => w.close(context));

/** A workspace of workspace kind `kind` under `parent`. */
const space = (parent: WorkspaceId, name: string, kind: string = TestArea.name) =>
	store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, context);

describe("a workspace's removal", () => {
	it("cuts the line in one commit: the subtree gives nothing at once; the rest goes in the background", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const team = await space(pi, "Team");
		const inner = await space(team, "Inner");
		const s1 = await space(inner, "s1", TestLeaf.name);
		await store.setRole(
			{ workspace: team, party: { kind: "person", person: ada }, role: "editor", source: BY, by: BY },
			context,
		);
		const thing = await store.make({ kind: Board.name, name: "b", workspace: inner, input: {}, by: BY }, context);
		const gives = await w.host.get(
			Gives,
			{ workspace: inner, callerKey: callerKeyOf({ kind: "person", person: ada }) },
			context,
		);
		assert.ok(gives.answers.value[thing] !== undefined);
		await store.removeWorkspace({ workspace: team }, context);
		// Right after the cut, before the background commits: nothing is given there.
		assert.deepEqual(gives.answers.value, {});
		await eventually(
			() => w.rows("workspaces").map(({ workspace }) => workspace),
			(left) => left.length === 1 && left[0] === pi,
		);
		await eventually(
			() => w.runs("pi.things.remove"),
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
		);
		await eventually(
			() => w.runs("pi.things.gone"),
			(count) => count === 0,
		);
	});

	it("tells a kind uninstalled meanwhile nothing later: a workspace gone without it is not its", async () => {
		const gone: string[] = [];
		const Later = testNames.thing("later", { version: 1, ticks: { use: { label: label("use") } } });
		const later = defineFacet((host) =>
			thingServer(host, Later, {
				implement: () => ({}),
				workspaceGone: async (workspace) => void gone.push(workspace),
			}),
		);
		const none = defineFacet(() => {});
		await w.close(context);
		w = await world(context, [{ name: "test-later", facet: later }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const early = await space(pi, "Early");
		await store.removeWorkspace({ workspace: early }, context);
		await eventually(
			() => gone,
			(told) => told.includes(early),
		);
		await w.reload("test-later", context, none);
		const team = await space(pi, "Team");
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => w.runs("pi.things.gone"),
			(count) => count === 0,
		);
		await w.reload("test-later", context, later);
		assert.deepEqual(gone, [early]);
	});

	it("looks each kind's `workspaceGone` up as it calls it: one reloaded while an earlier one runs is told by its new code", async () => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const told: string[] = [];
		const kind = (short: string) => testNames.thing(short, { version: 1, ticks: { use: { label: label("use") } } });
		const First = kind("first");
		const Second = kind("second");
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
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		try {
			const team = await space(pi, "Team");
			await store.removeWorkspace({ workspace: team }, context);
			await entered.promise;
			// The new code registers as its contributor object activates, after the reload: the first hook still runs.
			const hooks = await w.host.registry(KindHooks, context);
			const old = hooks.value.get(Second.name)?.value;
			await w.reload("test-second", context, second("new"));
			await until(hooks, (now) => now.get(Second.name)?.value !== old, context);
			release.resolve();
			await eventually(
				() => w.runs("pi.things.gone"),
				(count) => count === 0,
			);
			assert.deepEqual(told, ["new"]);
		} finally {
			// A failed case leaves no hook hanging over the close.
			release.resolve();
		}
	});

	// Opus, ERNDL-1343 round 1: the sweep finds what is left below by parent, deepest first (it keeps no path).
	it("clears a workspace after everything below it, the cut one last", async (t) => {
		const cleared: string[] = [];
		const clear = TreeWrites.prototype.clear;
		t.mock.method(
			TreeWrites.prototype,
			"clear",
			function recorded(this: TreeWrites, ...args: Parameters<typeof clear>) {
				cleared.push(args[2].workspace);
				return clear.apply(this, args);
			},
		);
		const team = await space(pi, "Team");
		const inner = await space(team, "Inner");
		const deep = await space(inner, "Deep");
		const s1 = await space(deep, "s1", TestLeaf.name);
		const s2 = await space(inner, "s2", TestLeaf.name);
		const at = (id: string) => cleared.indexOf(id);
		// Each workspace with one below it: cleared before it is out of order (what a mutant's sweep would do first).
		const pairs = [
			[deep, s1],
			[inner, deep],
			[inner, s2],
			[team, inner],
		] as const;
		const outOfOrder = () =>
			pairs.some(([above, below]) => at(above) >= 0 && (at(below) < 0 || at(below) > at(above)));
		await store.removeWorkspace({ workspace: team }, context);
		await eventually(
			() => cleared.length,
			() => at(team) >= 0 || outOfOrder(),
		);
		assert.ok(
			[s1, s2, deep, inner, team].every((id) => at(id) >= 0) &&
				at(s1) < at(deep) &&
				at(deep) < at(inner) &&
				at(s2) < at(inner) &&
				at(inner) < at(team) &&
				at(team) === cleared.length - 1,
			`the sweep clears a workspace after everything below it, the cut one last: ${cleared.join(" ")}`,
		);
	});

	it("refuses Pi", async () => {
		await assert.rejects(store.removeWorkspace({ workspace: pi }, context), /Pi is never removed/);
		assert.equal((await store.workspaces.one.page({ workspace: pi }, 1, context)).items.length, 1);
	});
});
