// The plugins' handlers of workspace changes (`workspace-changes.ts`, `WorkspaceChanges`; target §8 "Telling plugins"):
// an archive, a restore and each workspace a removal clears is queued in its commit for every handler contributed then,
// and told to it after the commit, with each workspace's kind, the named one first, one change at a time in commit
// order, each only for the workspaces it still holds for; a line below a cut one is no workspace of an archive or a
// restore. A handler that throws gets the same change again until it answers, also after the store restarts, each call
// in a scope of its own; changes queued for a handler that went wait until it is back; a plugin with no handler at the
// commit gets nothing for it. Server tests on the things layer's host (`world.ts`): the rule is the store's, no other
// plugin takes part.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Facet,
	type PiRoamPrincipal,
	type Reference,
	type Source,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type WorkspaceChange, WorkspaceChanges } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import { eventually } from "../until.ts";
import { TestArea, TestLeaf } from "./kinds.ts";
import { THINGS, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A plugin keeping something per workspace: no handler at first. */
const PLUGIN = "test-workspace-changes";
const OWNER = ids.plugin(PLUGIN);

/** A second one: no handler at first. */
const OTHER = "test-workspace-changes-other";

const JOB = "pi.things.tell-workspace-changes";

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context, [
		{ name: PLUGIN, facet: defineFacet(() => {}) },
		{ name: OTHER, facet: defineFacet(() => {}) },
	]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A workspace of workspace kind `kind` under `parent`. */
const space = (parent: WorkspaceId, name: string, kind: string = TestArea.name) =>
	store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, context);

/** Archives (`archived`) or restores `workspace` through `parent`, as server code. */
const archive = (parent: WorkspaceId, workspace: WorkspaceId, archived = true) =>
	store.setArchived({ parent, workspace, archived }, context);

/** A facet contributing `changed` as `owner`'s handler. */
const handler = (changed: (change: WorkspaceChange) => Promise<void>, owner = OWNER): Facet<PiRoamPrincipal> =>
	defineFacet((_host, self) => self.contribute(WorkspaceChanges, { owner, changed: (change) => changed(change) }));

/** `PLUGIN`'s handler recording every change it is told, in order. */
async function recording(): Promise<WorkspaceChange[]> {
	const told: WorkspaceChange[] = [];
	await w.reload(
		PLUGIN,
		context,
		handler(async (change) => void told.push(change)),
	);
	return told;
}

/** Resolves once no run of the job is left: every queued change told. */
const told = () =>
	eventually(
		() => w.runs(JOB),
		(count) => count === 0,
	);

/** Resolves once every removal swept and no run of the job is left: every queued change told. */
const settled = () =>
	eventually(
		() => w.runs("pi.things.remove") + w.runs(JOB),
		(count) => count === 0,
	);

const area = (workspace: WorkspaceId) => ({ workspace, kind: TestArea.name });
const leaf = (workspace: WorkspaceId) => ({ workspace, kind: TestLeaf.name });

describe("what a handler is told", () => {
	it("an archive tells the live subtree it took, the named one first; a restore what it brought back", async () => {
		const changes = await recording();
		const team = await space(pi, "Team");
		const inner = await space(team, "Inner");
		const s1 = await space(inner, "s1", TestLeaf.name);
		const s2 = await space(team, "s2", TestLeaf.name);
		// Archived on its own before: the team's archive doesn't take it, nor does its restore bring it back.
		await archive(team, s2);
		await archive(pi, team);
		await told();
		await archive(pi, team, false);
		await told();
		assert.deepEqual(
			changes,
			[
				{ change: "archived", top: s2, workspaces: [leaf(s2)] },
				{ change: "archived", top: team, workspaces: [area(team), area(inner), leaf(s1)] },
				{ change: "restored", top: team, workspaces: [area(team), area(inner), leaf(s1)] },
			],
			"each archive's live subtree told, then what the restore brought back",
		);
	});

	it("a restore inside an archived workspace tells the workspaces between it brought back, after it", async () => {
		const team = await space(pi, "Team");
		const inner = await space(team, "Inner");
		const s1 = await space(inner, "s1", TestLeaf.name);
		await space(team, "s2", TestLeaf.name);
		await archive(pi, team);
		const changes = await recording();
		await archive(pi, s1, false);
		await told();
		assert.deepEqual(
			changes,
			[{ change: "restored", top: s1, workspaces: [leaf(s1), area(team), area(inner)] }],
			"the restored workspace and those between told",
		);
	});

	it("a removal tells each workspace it clears, archived ones too, deepest first, the removed one last", async () => {
		const changes = await recording();
		const team = await space(pi, "Team");
		const inner = await space(team, "Inner");
		const s1 = await space(inner, "s1", TestLeaf.name);
		await archive(inner, s1);
		await settled();
		const archivedTold = changes.length;
		await store.removeWorkspace({ workspace: team }, context);
		await settled();
		assert.deepEqual(
			changes.slice(archivedTold),
			[
				{ change: "removed", top: team, workspaces: [leaf(s1)] },
				{ change: "removed", top: team, workspaces: [area(inner)] },
				{ change: "removed", top: team, workspaces: [area(team)] },
			],
			"each cleared workspace told as a removal of the top",
		);
	});

	it("a workspace below a cut one, waiting for its sweep, is no workspace of an archive or a restore", async (t) => {
		t.mock.method(console, "error", () => {});
		const changes = await recording();
		const team = await space(pi, "Team");
		const cut = await space(team, "Cut");
		const s1 = await space(cut, "s1", TestLeaf.name);
		// The sweep's first clear fails: the removal tries again after a second, s1 still standing below the cut line.
		let failing = true;
		const clear = TreeWrites.prototype.clear;
		t.mock.method(
			TreeWrites.prototype,
			"clear",
			function failingFirst(this: TreeWrites, ...args: Parameters<typeof clear>) {
				if (failing && args[2].workspace === s1) throw new Error("not yet");
				return clear.apply(this, args);
			},
		);
		await store.removeWorkspace({ workspace: cut }, context);
		await archive(pi, team);
		await told();
		await archive(pi, team, false);
		await told();
		failing = false;
		await settled();
		assert.deepEqual(
			changes,
			[
				{ change: "archived", top: team, workspaces: [area(team)] },
				{ change: "restored", top: team, workspaces: [area(team)] },
				{ change: "removed", top: cut, workspaces: [leaf(s1)] },
				{ change: "removed", top: cut, workspaces: [area(cut)] },
			],
			"a workspace gone at the cut told only as removed",
		);
	});

	it("tells every contributed handler", async () => {
		const changes = await recording();
		const other: WorkspaceChange[] = [];
		await w.reload(
			OTHER,
			context,
			handler(async (change) => void other.push(change), ids.plugin(OTHER)),
		);
		const s1 = await space(pi, "s1", TestLeaf.name);
		await archive(pi, s1);
		await settled();
		const archived: WorkspaceChange = { change: "archived", top: s1, workspaces: [leaf(s1)] };
		assert.deepEqual(changes, [archived]);
		assert.deepEqual(other, [archived]);
	});

	it("an archive larger than one change comes in several, in order, every workspace once", async () => {
		const changes = await recording();
		const team = await space(pi, "Team");
		const made = [area(team)];
		for (let i = 0; i < 500; i++) made.push(leaf(await space(team, `s${i}`, TestLeaf.name)));
		await archive(pi, team);
		await settled();
		assert.deepEqual(
			changes.map(({ change, top, workspaces }) => ({ change, top, count: workspaces.length })),
			[
				{ change: "archived", top: team, count: 500 },
				{ change: "archived", top: team, count: 1 },
			],
		);
		assert.deepEqual(
			changes.flatMap((change) => change.workspaces),
			made,
		);
	});
});

describe("how a handler is told", () => {
	it("one change at a time, in commit order", async () => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const changes: string[] = [];
		let out = 0;
		let most = 0;
		await w.reload(
			PLUGIN,
			context,
			handler(async ({ change, top }) => {
				most = Math.max(most, ++out);
				entered.resolve();
				await release.promise;
				changes.push(`${change} ${top}`);
				out--;
			}),
		);
		const [s1, s2, s3, s4] = [
			await space(pi, "s1", TestLeaf.name),
			await space(pi, "s2", TestLeaf.name),
			await space(pi, "s3", TestLeaf.name),
			await space(pi, "s4", TestLeaf.name),
		];
		await archive(pi, s1);
		await entered.promise;
		await archive(pi, s2);
		await archive(pi, s1, false);
		await store.removeWorkspace({ workspace: s3 }, context);
		// Its sweep commits the removal's change in the background.
		await eventually(
			() => w.runs("pi.things.remove"),
			(count) => count === 0,
		);
		await archive(pi, s4);
		// The first is still out: nothing else was told.
		assert.deepEqual(changes, []);
		release.resolve();
		await settled();
		assert.deepEqual(
			changes,
			[`archived ${s1}`, `archived ${s2}`, `restored ${s1}`, `removed ${s3}`, `archived ${s4}`],
			"every change told in commit order",
		);
		assert.equal(most, 1, "one change at a time");
	});

	it("a handler that throws gets the same change again until it answers, also after the store restarts", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		let failing = true;
		const changes: WorkspaceChange[] = [];
		await w.reload(
			PLUGIN,
			context,
			handler(async (change) => {
				if (failing) throw new Error("the profile folder is busy");
				changes.push(change);
			}),
		);
		const s1 = await space(pi, "s1", TestLeaf.name);
		await archive(pi, s1);
		await eventually(
			() => reported.mock.calls.map((call) => String(call.arguments[0])).join("\n"),
			(lines) => lines.includes(`things: telling ${PLUGIN} workspace ${s1} was archived`),
		);
		await w.reload(THINGS.name, context);
		assert.equal(w.runs(JOB), 1, "still queued after the restart");
		failing = false;
		await settled();
		assert.deepEqual(changes, [{ change: "archived", top: s1, workspaces: [leaf(s1)] }], "told once it answers");
		assert.deepEqual(w.rows("workspace-change-queue"), []);
	});

	it("each call runs in a scope of its own, ended once it answered", async (t) => {
		t.mock.method(console, "error", () => {});
		const scopes: Ctx<PiRoamPrincipal>[] = [];
		await w.reload(
			PLUGIN,
			context,
			defineFacet((_host, self) =>
				self.contribute(WorkspaceChanges, {
					owner: OWNER,
					changed: async (_change, ctx) => {
						scopes.push(ctx);
						await ctx.get(ThingsStore, {});
						if (scopes.length < 2) throw new Error("once more");
					},
				}),
			),
		);
		const s1 = await space(pi, "s1", TestLeaf.name);
		await archive(pi, s1);
		await settled();
		assert.equal(scopes.length, 2);
		assert.notEqual(scopes[0], scopes[1], "a scope per call");
		for (const scope of scopes) await assert.rejects(scope.get(ThingsStore, {}), "the call's scope ended with it");
	});

	it("changes queued for a handler that went wait until it is back; a plugin without one at the commit gets nothing", async (t) => {
		t.mock.method(console, "error", () => {});
		const s1 = await space(pi, "s1", TestLeaf.name);
		const s2 = await space(pi, "s2", TestLeaf.name);
		await w.reload(
			PLUGIN,
			context,
			handler(async () => {
				throw new Error("not now");
			}),
		);
		await archive(pi, s1);
		// The plugin goes with the change still queued for it, and is away for the next one.
		await w.reload(
			PLUGIN,
			context,
			defineFacet(() => {}),
		);
		await archive(pi, s2);
		const changes: WorkspaceChange[] = [];
		await w.reload(
			PLUGIN,
			context,
			handler(async (change) => void changes.push(change)),
		);
		await settled();
		assert.deepEqual(changes, [{ change: "archived", top: s1, workspaces: [leaf(s1)] }]);
	});

	it("a queued change its workspace left while the handler was away is not told", async (t) => {
		t.mock.method(console, "error", () => {});
		const s1 = await space(pi, "s1", TestLeaf.name);
		await w.reload(
			PLUGIN,
			context,
			handler(async () => {
				throw new Error("not now");
			}),
		);
		await archive(pi, s1);
		await w.reload(
			PLUGIN,
			context,
			defineFacet(() => {}),
		);
		// Restored while the plugin is away: nothing queued for it, and its archive no longer holds.
		await archive(pi, s1, false);
		const changes: WorkspaceChange[] = [];
		await w.reload(
			PLUGIN,
			context,
			handler(async (change) => void changes.push(change)),
		);
		await settled();
		assert.deepEqual(changes, [], "a live session is not told archived");
		assert.deepEqual(w.rows("workspace-change-queue"), []);
	});

	it("queues nothing while no handler is contributed", async () => {
		const s1 = await space(pi, "s1", TestLeaf.name);
		await archive(pi, s1);
		await store.removeWorkspace({ workspace: s1 }, context);
		await settled();
		assert.deepEqual(w.rows("workspace-change-queue"), []);
	});
});
