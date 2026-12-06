// Moving a workspace (ERNDL-1343's prototype; `TreeWrites.moveWorkspace`, target §8): one commit sets the line's
// parent and rewrites the path text of every line at and below it, archived ones included; it refuses a move into
// itself, into a leaf, to a place its kind's `madeIn` doesn't name, of a workspace not right below the parent named,
// and, for a caller, without Link at both ends; it removes the uses of groups managed by a workspace it leaves; who is
// present only through the old parent loses it in the commit; a restore after it finds the archived lines at the new
// place; a removal under way below it still sweeps everything (by parent); a racing archive and move end in one of
// the two orders, never in between. Its report, read under the same check, names what is lost where the caller may see
// it, counts the rest (a thing of a kind stacking nearest the destination replaces with its own is no loss), counts
// the group uses and every contribution's stored choices, and says when archived sessions are left out.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type GroupId,
	isChordError,
	Locate,
	obj,
	type P4Principal,
	type PluginFacet,
	plugin,
	type Reference,
	type ThingId,
	type ThingOrWorkspaceId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type SubtreeSessions, serveThingReferences } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import { AGENTS_CALLER, callerKeyOf, type Source } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import { workspaceServer } from "../thing-server.ts";
import { Board, Defaults, FIXED_FACET, resetFixed, TestArea, TestCrew, TestLeaf, TestRoom } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

/**
 * What the test contribution was asked last, and the choices it keeps: a session's (or a thing's) id → the thing named.
 */
const ASKED: { things: readonly ThingId[]; under: SubtreeSessions | undefined } = { things: [], under: undefined };
const CHOICES = new Map<ThingOrWorkspaceId, ThingId>();
/** Whether the test contribution's read fails; a gate its read waits at, telling when it started. */
let failContribution = false;
let waiting: { started: () => void; wait: Promise<void> } | undefined;
/**
 * When set, the test contribution reads by key, waiting at the gate before each: the subtree's sessions or its boards.
 */
let byKey: "sessions" | "boards" | undefined;

/** Waits at the test contribution's gate, if one is set. */
async function gate(): Promise<void> {
	if (waiting === undefined) return;
	waiting.started();
	await waiting.wait;
}

/** A plugin storing one choice per session (a location naming a thing), counted by the thing for a move's report. */
const REFERENCES: PluginFacet<P4Principal> = {
	name: "p4-test-references",
	facet: defineFacet((host) =>
		serveThingReferences(host, {
			name: "test.choices",
			references: async (things, under) => {
				if (byKey === undefined) await gate();
				if (failContribution) throw new Error("choices store not ready");
				ASKED.things = things;
				ASKED.under = under;
				const counts = new Map<ThingId, number>();
				const count = (thing: ThingId | undefined) => {
					if (thing !== undefined && things.includes(thing)) counts.set(thing, (counts.get(thing) ?? 0) + 1);
				};
				if (byKey === undefined) {
					for (const [session, thing] of CHOICES) if (under.workspaces.has(ids.workspace(session))) count(thing);
				} else {
					for (const id of byKey === "sessions" ? under.workspaces : (under.thingsOfKind.get(Board.name) ?? [])) {
						await gate();
						count(CHOICES.get(id));
					}
				}
				return [...counts].map(([thing, count]) => ({
					thing,
					what: { namespace: "test", key: "location", params: [] },
					count,
				}));
			},
		}),
	),
};

beforeEach(async () => {
	CHOICES.clear();
	byKey = undefined;
	resetFixed();
	w = await world(context, [REFERENCES, FIXED_FACET]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 10, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const make = (parent: WorkspaceId, name: string, kind = "@earendil-works/p4-things.plain") =>
	store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, context);

/** Every line on disk, live or archived, by id: its parent and path text. */
function lines(): Map<string, { parent: string; pathText: string; archivedAt: number }> {
	return new Map(
		w
			.rows("workspaces")
			.map((row) => [
				String(row.workspace),
				{ parent: String(row.parent), pathText: String(row.pathText), archivedAt: Number(row.archivedAt) },
			]),
	);
}

/** Asserts `promise` is refused with Chord error code `code` (`why`: what the refusal is, printed when it isn't). */
async function refused(promise: Promise<unknown>, code: string, why = `refused: ${code}`): Promise<void> {
	await assert.rejects(promise, (error: unknown) => isChordError(error) && error.code === code, why);
}

describe("moving a workspace", () => {
	it("sets the parent and rewrites every path at and below it, archived lines included, in one commit", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const inner = await make(w1, "Inner");
		const s1 = await make(inner, "s1", TestLeaf.name);
		const s2 = await make(w1, "s2", TestLeaf.name);
		await store.setArchived({ parent: w1, workspace: s2, archived: true }, context);
		await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
		const after = lines();
		assert.equal(after.get(w1)!.parent, b);
		assert.equal(after.get(w1)!.pathText, `${pi}/${b}/${w1}/`);
		assert.equal(after.get(inner)!.pathText, `${pi}/${b}/${w1}/${inner}/`);
		assert.equal(after.get(s1)!.pathText, `${pi}/${b}/${w1}/${inner}/${s1}/`);
		assert.equal(after.get(s2)!.pathText, `${pi}/${b}/${w1}/${s2}/`);
		assert.ok(after.get(s2)!.archivedAt > 0);
		// The archived one comes back at its new place.
		await store.setArchived({ parent: w1, workspace: s2, archived: false }, context);
		assert.equal(lines().get(s2)!.archivedAt, 0);
		const [row] = (await store.workspaces.one.page({ workspace: s2 }, 1, context)).items;
		assert.deepEqual(row!.path, [pi, b, w1, s2]);
	});

	it("refuses a move into itself or below it, into a leaf, against madeIn, or of one not right below", async () => {
		const a = await make(pi, "A");
		const w1 = await make(a, "W");
		const inner = await make(w1, "Inner");
		const leaf = await make(a, "leaf", TestLeaf.name);
		const area = await make(a, "Area", TestArea.name);
		await refused(
			store.moveWorkspace({ parent: a, workspace: w1, to: w1 }, context),
			"invalid",
			"a move into itself",
		);
		await refused(
			store.moveWorkspace({ parent: a, workspace: w1, to: inner }, context),
			"invalid",
			"a move below itself",
		);
		await refused(store.moveWorkspace({ parent: a, workspace: w1, to: leaf }, context), "invalid");
		// A test area goes only in a plain workspace: not into another area.
		const other = await make(a, "Other", TestArea.name);
		await refused(store.moveWorkspace({ parent: a, workspace: area, to: other }, context), "invalid");
		await refused(store.moveWorkspace({ parent: pi, workspace: w1, to: inner }, context), "invalid");
		await refused(store.moveWorkspace({ parent: NO_PARENT, workspace: pi, to: a }, context), "invalid");
		// One right below its target already: nothing to do.
		assert.deepEqual(await store.moveWorkspace({ parent: a, workspace: w1, to: a }, context), {
			members: 0,
			ticks: 0,
			invites: 0,
		});
		assert.equal(lines().get(w1)!.parent, a);
	});

	it("needs Link where it is and where it goes, for a caller", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const caller = { kind: "person", person: ada } as const;
		await store.putParty({ workspace: a, party: caller, source: BY }, context);
		await store.putParty({ workspace: b, party: caller, source: BY }, context);
		await store.setTick({ workspace: a, thing: a, party: caller, tick: "link", gives: true }, context);
		await refused(store.moveWorkspace({ parent: a, workspace: w1, to: b, caller }, context), "forbidden");
		await store.setTick({ workspace: b, thing: b, party: caller, tick: "link", gives: true }, context);
		await store.moveWorkspace({ parent: a, workspace: w1, to: b, caller }, context);
		assert.equal(lines().get(w1)!.parent, b);
	});

	it("removes the uses of groups managed by a workspace it leaves; keeps those of groups that stay above", async () => {
		const top = await make(pi, "Top");
		const a = await make(top, "A");
		const b = await make(top, "B");
		const w1 = await make(a, "W");
		const s1 = await make(w1, "s1", TestLeaf.name);
		const board = await store.make({ kind: Board.name, workspace: s1, name: "b", input: {}, by: BY }, context);
		const leaving = await store.makeWorkspaceGroup({ workspace: a, name: "A's", source: BY }, context);
		const staying = await store.makeWorkspaceGroup({ workspace: top, name: "Top's", source: BY }, context);
		for (const group of [leaving, staying]) {
			const party = { kind: "group", group } as const;
			await store.putParty({ workspace: w1, party, source: BY }, context);
			await store.setTick({ workspace: s1, thing: board, party, tick: "write", gives: true }, context);
			await store.createInvite({ workspace: w1, role: "member", group, by: BY }, context);
		}
		assert.deepEqual(
			await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context),
			{ members: 1, ticks: 1, invites: 1 },
			"only the uses in the subtree of groups whose manager it leaves are removed",
		);
		const named = (table: string, key: string, group: GroupId) =>
			w.rows(table).filter((row) => String(row[key]).includes(group)).length;
		// The group's own put-in at its manager stays.
		assert.equal(named("workspace-members", "partyKey", leaving), 1);
		assert.ok(
			w.rows("workspace-members").some((row) => row.workspace === a && String(row.partyKey).includes(leaving)),
		);
		assert.equal(named("ticks", "partyKey", leaving), 0);
		assert.equal(named("invites", "group", leaving), 0);
		assert.equal(named("workspace-members", "partyKey", staying), 2);
		assert.equal(named("ticks", "partyKey", staying), 1);
		assert.equal(named("invites", "group", staying), 1);
	});

	it("takes it from those present only through the old parent, in the commit", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const board = await store.make({ kind: Board.name, workspace: w1, name: "b", input: {}, by: BY }, context);
		await store.putParty({ workspace: a, party: { kind: "person", person: ada }, source: BY }, context);
		const gives = await w.host.get(
			Gives,
			{ workspace: w1, callerKey: callerKeyOf({ kind: "person", person: ada }) },
			context,
		);
		assert.ok(gives.answers.value[board] !== undefined);
		await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
		assert.deepEqual(gives.answers.value, {});
		gives.release();
	});

	it("leaves a removal under way below it sweeping everything: the sweep finds what is left by parent", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const cut = await make(w1, "Cut");
		const deep = await make(cut, "Deep");
		const leaves = [await make(deep, "s1", TestLeaf.name), await make(cut, "s2", TestLeaf.name)];
		const removing = store.removeWorkspace({ workspace: cut }, context);
		const moving = store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
		await Promise.all([removing, moving]);
		await eventually(
			() => w.rows("workspaces").map(({ workspace }) => String(workspace)),
			(left) => ![cut, deep, ...leaves].some((id) => left.includes(id)),
		);
		await eventually(
			() => w.runs("@earendil-works/p4-things.remove"),
			(count) => count === 0,
		);
		assert.equal(lines().get(w1)!.parent, b);
	});

	it("races an archive of its destination, a cycle, a make below it, a group use and a ✕ of Link, one order each", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const caller = { kind: "person", person: ada } as const;
		const top = await make(pi, "Top");
		const a = await make(top, "A");
		const b = await make(top, "B");
		const w1 = await make(a, "W");
		// The destination archived meanwhile: the move is refused or the archive takes the moved subtree with it.
		const [moved, archived] = await Promise.allSettled([
			store.moveWorkspace({ parent: a, workspace: w1, to: b }, context),
			store.setArchived({ parent: top, workspace: b, archived: true }, context),
		]);
		assert.equal(archived.status, "fulfilled");
		const after = lines();
		if (moved.status === "fulfilled") assert.ok(after.get(w1)!.archivedAt > 0);
		else assert.equal(after.get(w1)!.parent, a);
		await store.setArchived({ parent: top, workspace: b, archived: false }, context);
		if (moved.status === "fulfilled") await store.moveWorkspace({ parent: b, workspace: w1, to: a }, context);
		// Two moves making a cycle: one of them is refused.
		const x = await make(a, "X");
		const y = await make(a, "Y");
		const cycle = await Promise.allSettled([
			store.moveWorkspace({ parent: a, workspace: x, to: y }, context),
			store.moveWorkspace({ parent: a, workspace: y, to: x }, context),
		]);
		assert.deepEqual(cycle.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
		// A make below it: its line under the path at its own turn.
		const [made] = await Promise.all([
			make(w1, "made", TestLeaf.name),
			store.moveWorkspace({ parent: a, workspace: w1, to: b }, context),
		]);
		assert.equal(lines().get(made)!.pathText, `${lines().get(w1)!.pathText}${made}/`);
		// A use of a group B manages, put in below it, racing its move back to A: removed by the move, or refused after
		// it.
		const group = await store.makeWorkspaceGroup({ workspace: b, name: "B's", source: BY }, context);
		const party = { kind: "group", group } as const;
		await Promise.allSettled([
			store.putParty({ workspace: made, party, source: BY }, context),
			store.moveWorkspace({ parent: b, workspace: w1, to: a }, context),
		]);
		assert.equal(lines().get(w1)!.parent, a);
		assert.ok(
			!w.rows("workspace-members").some((row) => row.workspace === made && String(row.partyKey).includes(group)),
		);
		// A ✕ of Link at the destination racing a caller's move: either the move went first, or it is refused.
		for (const at of [a, b]) {
			await store.putParty({ workspace: at, party: caller, source: BY }, context);
			await store.setTick({ workspace: at, thing: at, party: caller, tick: "link", gives: true }, context);
		}
		const [linked] = await Promise.allSettled([
			store.moveWorkspace({ parent: a, workspace: w1, to: b, caller }, context),
			store.setTick({ workspace: b, thing: b, party: caller, tick: "link", gives: false }, context),
		]);
		assert.equal(lines().get(w1)!.parent, linked.status === "fulfilled" ? b : a);
	});

	it("carries its fixed things and those below it with it: still linked there only, still fixed", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const crew = await make(a, "Crew", TestCrew.name);
		const room = await make(crew, "Room", TestRoom.name);
		const fixedLinks = () =>
			w
				.rows("things")
				.filter((row) => row.fixed === 1)
				.map((row) => ({
					thing: String(row.thing),
					at: w
						.rows("links")
						.filter((link) => link.thing === row.thing)
						.map((link) => String(link.workspace)),
				}));
		const before = fixedLinks();
		assert.deepEqual(before.map(({ at }) => at).sort(), [[crew], [room]].sort());
		await store.moveWorkspace({ parent: a, workspace: crew, to: b }, context);
		assert.deepEqual(fixedLinks(), before);
		assert.equal(lines().get(room)!.pathText, `${pi}/${b}/${crew}/${room}/`);
		// A fixed thing never moves on its own (`moveThing` refuses it), and its workspace's move left it fixed.
		const board = before.find(({ at }) => at[0] === crew)!.thing;
		await refused(store.move({ workspace: b, from: crew, thing: ids.thing(board) }, context), "invalid");
	});

	it("races an archive of itself in one order or the other, never in between", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const s1 = await make(w1, "s1", TestLeaf.name);
		const [moved, archived] = await Promise.allSettled([
			store.moveWorkspace({ parent: a, workspace: w1, to: b }, context),
			store.setArchived({ parent: a, workspace: w1, archived: true }, context),
		]);
		const after = lines();
		if (moved.status === "fulfilled") {
			// The move first: the archive, asked through the old parent, finds no workspace below it.
			assert.equal(archived.status, "rejected");
			assert.equal(after.get(s1)!.pathText, `${pi}/${b}/${w1}/${s1}/`);
			assert.equal(after.get(w1)!.archivedAt, 0);
		} else {
			// The archive first: an archived workspace is no workspace, so the move is refused.
			assert.equal(archived.status, "fulfilled");
			assert.equal(after.get(w1)!.parent, a);
			assert.ok(after.get(s1)!.archivedAt > 0);
		}
	});
});

describe("the pre-move report", () => {
	it("names what is lost where the caller may see it, counts the rest, the group uses and the stored choices", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const bob = await store.createPerson({ name: "Bob", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const s1 = await make(w1, "s1", TestLeaf.name);
		const s2 = await make(w1, "s2", TestLeaf.name);
		const caller = { kind: "person", person: ada } as const;
		for (const at of [a, b]) {
			await store.putParty({ workspace: at, party: caller, source: BY }, context);
			await store.setTick({ workspace: at, thing: at, party: caller, tick: "link", gives: true }, context);
		}
		await store.putParty({ workspace: a, party: { kind: "person", person: bob }, source: BY }, context);
		const seen = await store.make({ kind: Board.name, workspace: a, name: "Seen", input: {}, by: BY }, context);
		const hidden = await store.make(
			{ kind: Board.name, workspace: a, name: "Hidden", input: {}, by: BY, without: { everyone: "all" } },
			context,
		);
		await store.make({ kind: Board.name, workspace: b, name: "Kept", input: {}, by: BY }, context);
		const group = await store.makeWorkspaceGroup({ workspace: a, name: "A's", source: BY }, context);
		await store.putParty({ workspace: w1, party: { kind: "group", group }, source: BY }, context);
		CHOICES.set(s1, seen);
		CHOICES.set(s2, hidden);
		CHOICES.set(ids.workspace("elsewhere"), seen);
		const report = await store.moveReport({ parent: a, workspace: w1, to: b, caller }, context);
		assert.deepEqual(report.things, [{ thing: seen, kind: Board.name, name: "Seen" }]);
		assert.equal(report.unseenThings, 1);
		assert.deepEqual(
			report.parties.map(({ partyKey }) => partyKey),
			[`person/${bob}`],
			"only who has no entry of their own at W loses it",
		);
		assert.deepEqual(report.groupUses, { members: 1, ticks: 0, invites: 0 });
		assert.deepEqual(
			new Map(report.choices.map(({ thing, count }) => [thing, count])),
			new Map([
				[seen, 1],
				[hidden, 1],
			]),
		);
		assert.deepEqual([...ASKED.things].sort(), [seen, hidden].sort());
		assert.equal(ASKED.under!.workspaces.size, 3);
		assert.equal(report.archivedLeftOut, false);
		// Nothing written: the group's use stays.
		assert.ok(
			w.rows("workspace-members").some((row) => row.workspace === w1 && String(row.partyKey).includes(group)),
		);
	});

	it("leaves out a thing of a kind stacking nearest that the destination replaces with another of its kind", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const c = await make(pi, "C");
		const w1 = await make(a, "W");
		const defaults = { kind: Defaults.name, input: {}, by: BY };
		const ofA = await store.make({ ...defaults, workspace: a, name: "A's defaults" }, context);
		await store.make({ ...defaults, workspace: b, name: "B's defaults" }, context);
		// B gives its own: W's sessions still get one, so A's isn't lost.
		assert.deepEqual(
			(await store.moveReport({ parent: a, workspace: w1, to: b }, context)).things,
			[],
			"B gives its own Defaults: A's is no loss",
		);
		// C gives none: A's stops coming.
		assert.deepEqual((await store.moveReport({ parent: a, workspace: w1, to: c }, context)).things, [
			{ thing: ofA, kind: Defaults.name, name: "A's defaults" },
		]);
	});

	// Opus, ERNDL-1343 round 1: the report compared the parent with `to`, not the moved workspace.
	it("lists nobody as losing a workspace that hides people from above", async () => {
		const bob = await store.createPerson({ name: "Bob", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		await store.putParty({ workspace: a, party: { kind: "person", person: bob }, source: BY }, context);
		await store.setDefaults({ workspace: w1, showsPeople: false }, context);
		const report = await store.moveReport({ parent: a, workspace: w1, to: b }, context);
		assert.deepEqual(
			report.parties.map(({ partyKey }) => partyKey),
			[],
			"a workspace hiding people from above loses nobody",
		);
		assert.equal(report.unseenParties, 0);
	});

	it("lists no owner as losing it: an owner is present wherever a workspace exists", async () => {
		const owner = (await store.machineOwner({}, context)).person;
		const bob = await store.createPerson({ name: "Bob", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		for (const person of [owner, bob])
			await store.putParty({ workspace: a, party: { kind: "person", person }, source: BY }, context);
		const report = await store.moveReport({ parent: a, workspace: w1, to: b }, context);
		assert.deepEqual(
			report.parties.map(({ partyKey }) => partyKey),
			[`person/${bob}`],
			"an owner is no loss",
		);
		// The report's row keeps its shape: no `owner` (its wire is Workspace's and the store's).
		assert.equal(Object.hasOwn(report.parties[0]!, "owner"), false);
		assert.equal(report.unseenParties, 0);
	});

	it("names no lost thing for a workspace that shows no things from above", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		await store.make({ kind: Board.name, workspace: a, name: "AtA", input: {}, by: BY }, context);
		await store.setDefaults({ workspace: w1, showsThings: false }, context);
		const report = await store.moveReport({ parent: a, workspace: w1, to: b }, context);
		assert.deepEqual(report.things, []);
		assert.equal(report.unseenThings, 0);
	});

	it("names no thing linked at the workspace itself: its links move with it", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		await store.make({ kind: Board.name, workspace: w1, name: "Own", input: {}, by: BY }, context);
		assert.deepEqual((await store.moveReport({ parent: a, workspace: w1, to: b }, context)).things, []);
	});

	// Opus, ERNDL-1343 round 1: the report's cost is two answers and the contributions' own reads, never the subtree.
	it("reads no more for a large subtree than for a small one", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const small = await make(a, "small");
		await make(small, "s", TestLeaf.name);
		const large = await make(a, "large");
		for (let i = 0; i < 40; i++) await make(large, `s${i}`, TestLeaf.name);
		const runs = async (moved: string) => {
			const before = w.count("chord.query.runs");
			await store.moveReport({ parent: a, workspace: ids.workspace(moved), to: b }, context);
			return w.count("chord.query.runs") - before;
		};
		await runs(small);
		assert.equal(await runs(large), await runs(small));
	});

	// Opus, ERNDL-1343 round 1: a workspace of a kind no plugin registers can't move (`notMovedHere`), never a
	// TypeError.
	it("refuses a workspace of a kind no plugin registers now", async () => {
		const Gone = testNames.workspace("gone-kind", { leaf: false, makers: "anyone", input: obj({}) });
		const gone = defineFacet((host) => workspaceServer(host, Gone, {}));
		await w.close(context);
		w = await world(context, [REFERENCES, FIXED_FACET, { name: "test-gone-kind", facet: gone }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W", Gone.name);
		await w.reload(
			"test-gone-kind",
			context,
			defineFacet(() => {}),
		);
		await assert.rejects(
			store.moveWorkspace({ parent: a, workspace: w1, to: b }, context),
			(error: unknown) => isChordError(error) && error.message.includes("is not registered"),
			"a workspace of an unregistered kind is refused notMovedHere",
		);
	});

	// Opus, ERNDL-1343 round 1: a destination gone was refused as if the moved workspace weren't below its parent.
	it("refuses a destination archived or removed as such, not as the moved workspace", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const c = await make(pi, "C");
		const w1 = await make(a, "W");
		await store.setArchived({ parent: pi, workspace: b, archived: true }, context);
		await store.removeWorkspace({ workspace: c }, context);
		for (const to of [b, c]) {
			await assert.rejects(store.moveWorkspace({ parent: a, workspace: w1, to }, context), (error: unknown) => {
				assert.ok(isChordError(error) && !error.message.includes("is not a workspace below"), String(error));
				return true;
			});
		}
	});

	it("is refused exactly as the move, and says when archived sessions are left out", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const s1 = await make(w1, "s1", TestLeaf.name);
		const caller = { kind: "person", person: ada } as const;
		await store.putParty({ workspace: a, party: caller, source: BY }, context);
		await store.putParty({ workspace: b, party: caller, source: BY }, context);
		await store.setTick({ workspace: a, thing: a, party: caller, tick: "link", gives: true }, context);
		await refused(
			store.moveReport({ parent: a, workspace: w1, to: b, caller }, context),
			"forbidden",
			"a report without Link at the destination",
		);
		await refused(store.moveReport({ parent: a, workspace: w1, to: w1 }, context), "invalid");
		await store.setArchived({ parent: w1, workspace: s1, archived: true }, context);
		assert.equal(
			(await store.moveReport({ parent: a, workspace: w1, to: b }, context)).archivedLeftOut,
			true,
			"archived sessions below are said to be left out",
		);
		assert.deepEqual((await store.moveReport({ parent: a, workspace: w1, to: a }, context)).things, []);
	});

	it("says archived sessions are left out exactly while some below stay archived, through partial restores and a move", async () => {
		const a = await make(pi, "A"),
			b = await make(pi, "B"),
			c = await make(pi, "C"),
			moved = await make(a, "W");
		const project = await make(moved, "Project"),
			first = await make(project, "1"),
			other = await make(project, "2");
		const archive = (parent: WorkspaceId, workspace: WorkspaceId, archived: boolean) =>
			store.setArchived({ parent, workspace, archived }, context);
		/**
		 * Asserts the lines `idList` are the archived ones on disk (flag and stamp) and the report from `parent` says so.
		 */
		const check = async (parent: WorkspaceId, idList: readonly string[]) => {
			const rows = w.rows("workspaces");
			const archived = rows.filter((row) => row.archived === 1).map((row) => String(row.workspace));
			const stamped = rows.filter((row) => Number(row.archivedAt) > 0).map((row) => String(row.workspace));
			assert.deepEqual(archived.sort(), [...idList].sort(), "the archived flags");
			assert.deepEqual(stamped.sort(), [...idList].sort(), "the archive stamps");
			const report = await store.moveReport({ parent, workspace: moved, to: b }, context);
			assert.equal(report.archivedLeftOut, idList.length > 0);
		};
		await check(a, []);
		await archive(project, first, true);
		await check(a, [first]);
		await archive(moved, project, true);
		await check(a, [project, first, other]);
		await store.moveWorkspace({ parent: a, workspace: moved, to: c }, context);
		await check(c, [project, first, other]);
		// Restoring one line below the archived project brings the project back with it; the other stays archived.
		await archive(moved, first, false);
		await check(c, [other]);
		await archive(project, other, false);
		await check(c, []);
	});
});

describe("the report's stored choices (Astra, ERNDL-1343 round 1)", () => {
	it("fails with a failed choices read instead of counting it as zero", async () => {
		const a = await make(pi, "A"),
			b = await make(pi, "B"),
			moved = await make(a, "W");
		const lost = await store.make({ kind: Board.name, name: "Box", workspace: a, input: {}, by: BY }, context);
		CHOICES.set(moved, lost);
		assert.equal((await store.moveReport({ parent: a, to: b, workspace: moved }, context)).choices[0]?.count, 1);
		failContribution = true;
		try {
			await assert.rejects(
				store.moveReport({ parent: a, to: b, workspace: moved }, context),
				"a failed choices read fails the report",
			);
		} finally {
			failContribution = false;
		}
	});

	it("keeps an unchanged choice counted when an ancestor moves while a contribution reads", async () => {
		const a = await make(pi, "A"),
			b = await make(pi, "B"),
			c = await make(pi, "C"),
			moved = await make(a, "W");
		const lost = await store.make({ kind: Board.name, name: "Box", workspace: a, input: {}, by: BY }, context);
		CHOICES.set(moved, lost);
		const report = () => store.moveReport({ parent: a, to: b, workspace: moved }, context);
		assert.equal((await report()).choices[0]?.count, 1);
		const start = Promise.withResolvers<void>(),
			finish = Promise.withResolvers<void>();
		waiting = { started: start.resolve, wait: finish.promise };
		const reading = report();
		try {
			await start.promise;
			await store.moveWorkspace({ parent: pi, workspace: a, to: c }, context);
		} finally {
			waiting = undefined;
			finish.resolve();
		}
		const during = await reading;
		assert.equal((await report()).choices[0]?.count, 1);
		assert.equal(during.choices[0]?.count, 1, "an ancestor's move during the read keeps the choice counted");
	});

	for (const read of ["sessions", "boards"] as const) {
		it(`counts every unchanged choice when an ancestor moves while a contribution reads its ${read} by key`, async () => {
			const a = await make(pi, "A"),
				b = await make(pi, "B"),
				c = await make(pi, "C"),
				moved = await make(a, "W");
			const board = (workspace: WorkspaceId, name: string) =>
				store.make({ kind: Board.name, name, workspace, input: {}, by: BY }, context);
			const lost = await board(a, "Box");
			for (let i = 0; i < 4; i++) {
				const session = await make(moved, `s${i}`);
				CHOICES.set(read === "sessions" ? session : await board(session, "Board"), lost);
			}
			byKey = read;
			const report = () => store.moveReport({ parent: a, to: b, workspace: moved }, context);
			assert.equal((await report()).choices[0]?.count, 4);
			const start = Promise.withResolvers<void>(),
				finish = Promise.withResolvers<void>();
			waiting = { started: start.resolve, wait: finish.promise };
			const reading = report();
			try {
				// The contribution waits at its first id: the ancestor moves while it is part way through.
				await start.promise;
				await store.moveWorkspace({ parent: pi, workspace: a, to: c }, context);
			} finally {
				waiting = undefined;
				finish.resolve();
			}
			const during = (await reading).choices[0]?.count;
			assert.equal((await report()).choices[0]?.count, 4);
			assert.equal(during, 4, `the subtree is one snapshot for the whole read: counted ${during} during the move`);
		});
	}
});

describe("a move racing a removal of its destination (Astra, ERNDL-1343 round 1)", () => {
	it("ends in one order or the other, the moved rows swept when the move went first", async () => {
		for (const first of [true, false]) {
			const a = await make(pi, "A"),
				b = await make(pi, "B"),
				moved = await make(a, "W"),
				s = await make(moved, "S");
			const go = () => store.moveWorkspace({ parent: a, to: b, workspace: moved }, context);
			const cut = () => store.removeWorkspace({ workspace: b }, context);
			const [m, c] = await (first
				? Promise.allSettled([go(), cut()])
				: Promise.allSettled([cut(), go()]).then(([c, m]) => [m, c]));
			assert.equal(c.status, "fulfilled");
			await eventually(
				() => w.runs("@earendil-works/p4-things.remove"),
				(n) => n === 0,
			);
			const end = lines();
			assert.equal(end.has(b), false);
			if (m.status === "fulfilled") {
				assert.equal(end.has(moved), false);
				assert.equal(end.has(s), false);
			} else {
				assert.equal(end.get(moved)?.parent, a);
				assert.equal(end.get(s)?.pathText, `${pi}/${a}/${moved}/${s}/`);
			}
		}
	});
});

describe("what a move changes for holders", () => {
	it("gives the workspace to the new parent's parties in the commit", async () => {
		const bob = await store.createPerson({ name: "Bob", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const board = await store.make({ kind: Board.name, workspace: w1, name: "b", input: {}, by: BY }, context);
		await store.putParty({ workspace: b, party: { kind: "person", person: bob }, source: BY }, context);
		const gives = await w.host.get(
			Gives,
			{ workspace: w1, callerKey: callerKeyOf({ kind: "person", person: bob }) },
			context,
		);
		assert.equal(gives.answers.value[board], undefined);
		await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
		assert.ok(gives.answers.value[board] !== undefined, "Bob, present at B, gets W's board");
		gives.release();
	});

	it("stops the old chain's hides and applies the new chain's", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const hiddenAtA = await store.make({ kind: Board.name, workspace: pi, name: "x", input: {}, by: BY }, context);
		const hiddenAtB = await store.make({ kind: Board.name, workspace: pi, name: "y", input: {}, by: BY }, context);
		await store.setSwitch({ workspace: a, item: { kind: "thing", thing: hiddenAtA }, shown: false }, context);
		await store.setSwitch({ workspace: b, item: { kind: "thing", thing: hiddenAtB }, shown: false }, context);
		const gives = await w.host.get(Gives, { workspace: w1, callerKey: AGENTS_CALLER }, context);
		assert.deepEqual(
			[gives.answers.value[hiddenAtA], gives.answers.value[hiddenAtB] !== undefined],
			[undefined, true],
		);
		await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
		assert.deepEqual(
			[gives.answers.value[hiddenAtA] !== undefined, gives.answers.value[hiddenAtB]],
			[true, undefined],
		);
		gives.release();
	});

	it("tells a held Gives below the workspace once, with its new answers", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const session = await make(w1, "s", TestLeaf.name);
		const atA = await store.make({ kind: Board.name, workspace: a, name: "a", input: {}, by: BY }, context);
		const atB = await store.make({ kind: Board.name, workspace: b, name: "b", input: {}, by: BY }, context);
		const gives = await w.host.get(Gives, { workspace: session, callerKey: AGENTS_CALLER }, context);
		const watching = await gives.answers.watch(context);
		const told: Record<string, unknown>[] = [];
		watching.start(async (call) => {
			if (call.kind === "value") told.push(call.value);
		});
		await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
		// A later write elsewhere settles after the move's telling: what was told by then is all the move told.
		await store.rename({ thing: atA, name: "a2" }, context);
		await eventually(
			() => told.length,
			(n) => n > 0,
		);
		assert.equal(told.length, 1);
		assert.deepEqual([told[0]![atA], told[0]![atB] !== undefined], [undefined, true]);
		await watching.stop();
		gives.release();
	});

	it("tells the moved workspace's info only, not its old siblings'", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const sibling = await make(a, "S");
		const moved = await w.host.get(Workspace, { workspace: w1 }, context);
		const other = await w.host.get(Workspace, { workspace: sibling }, context);
		const watching = await other.info.watch(context);
		let told = 0;
		watching.start(async (call) => {
			if (call.kind === "value") told++;
		});
		await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
		await until(moved.info, (info) => info.parent === b, context);
		assert.equal(told, 0);
		await watching.stop();
		moved.release();
		other.release();
	});

	it("moves a reader's path through an inert ancestor with the workspace", async () => {
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const session = await make(w1, "s", TestLeaf.name);
		await store.putParty({ workspace: session, party: { kind: "person", person: kim }, source: BY }, context);
		await w.host.root(
			async (ctx) => {
				const locate = await ctx.get(Locate, {
					workspace: session,
					thing: ids.thing(""),
					person: ids.person(""),
					group: ids.group(""),
					under: ids.workspace(""),
				});
				const path = (value: typeof locate.located.value) =>
					value.kind === "ready" ? value.path.map(({ workspace }) => workspace).join("/") : "";
				assert.equal(path(locate.located.value), [pi, a, w1, session].join("/"));
				await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
				await until(locate.located, (value) => path(value) === [pi, b, w1, session].join("/"), ctx);
				locate.release();
			},
			context,
			{ principal: { kind: "person", person: kim, name: "Kim" } },
		);
	});
});
