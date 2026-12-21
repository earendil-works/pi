// Moving a workspace (ERNDL-1343's prototype; `TreeWrites.moveWorkspace`, target §8): one commit sets the line's
// parent and rewrites the path text of every line at and below it, archived ones included; it refuses a move into
// itself, into a leaf, of a workspace not right below the parent named, and, for a caller, without Move at both
// ends; it removes the uses of groups managed by a workspace it leaves; who is
// present only through the old parent loses it in the commit; a restore after it finds the archived lines at the new
// place; a removal under way below it still sweeps everything (by parent); a racing archive and move end in one of
// the two orders, never in between. Its report, read under the same check, names what is lost where the caller may see
// it, counts the rest (a thing of a kind stacking nearest the destination replaces with its own is no loss), counts
// the group uses and every contribution's stored choices, and says when archived sessions are left out. The held
// preview's refusals the World tells already (no Move at either end, into itself or below it, a kind gone) are its
// admission's, answered at once.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Context,
	callerKeyOf,
	checkValue,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type GroupId,
	isChordError,
	Locate,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type Reference,
	type Source,
	type ThingId,
	type ThingOrWorkspaceId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	Gives,
	NEW_AGENTS,
	type Subtree,
	serveThingReferences,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { MovePreview, MoveReport } from "../../src/things/moves.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { Board, Defaults, FIXED_FACET, resetFixed, TestArea, TestCrew, TestLeaf, TestRoom } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

/**
 * What the test contribution was asked last, and the choices it keeps: a session's (or a thing's) id → the thing named.
 */
const ASKED: { things: readonly ThingId[]; under: Subtree | undefined } = { things: [], under: undefined };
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
const REFERENCES: PluginFacet<PiRoamPrincipal> = {
	name: "roam-test-references",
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

const make = (parent: WorkspaceId, name: string, kind: string = TestArea.name) =>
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

	it("refuses a move into itself or below it, into a leaf, or of one not right below", async () => {
		const a = await make(pi, "A");
		const w1 = await make(a, "W");
		const inner = await make(w1, "Inner");
		const leaf = await make(a, "leaf", TestLeaf.name);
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
		await refused(store.moveWorkspace({ parent: pi, workspace: w1, to: inner }, context), "invalid");
		await refused(store.moveWorkspace({ parent: NO_PARENT, workspace: pi, to: a }, context), "invalid");
		// One right below its target already: nothing to do.
		assert.deepEqual(await store.moveWorkspace({ parent: a, workspace: w1, to: a }, context), {
			roles: 0,
			invites: 0,
		});
		assert.equal(lines().get(w1)!.parent, a);
	});

	it("needs Move where it is and where it goes, and Share in what moves, for a caller", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const caller = { kind: "person", person: ada } as const;
		// An Editor (Move) at A, a Viewer at B: refused; an Editor at B too, but only an Editor in W: refused; its Admin
		// too: moved.
		await store.setRole({ workspace: a, party: caller, role: "editor", source: BY, by: BY }, context);
		await store.setRole({ workspace: b, party: caller, role: "viewer", source: BY, by: BY }, context);
		await refused(store.moveWorkspace({ parent: a, workspace: w1, to: b, caller }, context), "forbidden");
		await store.setRole({ workspace: b, party: caller, role: "editor", source: BY, by: BY }, context);
		await refused(store.moveWorkspace({ parent: a, workspace: w1, to: b, caller }, context), "forbidden");
		await store.setRole({ workspace: w1, party: caller, role: "admin", source: BY, by: BY }, context);
		await store.moveWorkspace({ parent: a, workspace: w1, to: b, caller }, context);
		assert.equal(lines().get(w1)!.parent, b);
	});

	// The security review before the release: an Editor made a place below (its Admin as its maker) and moved a Private
	// session they didn't see into it, becoming its Admin.
	it("never lets an Editor take a workspace into a place they made to become its Admin", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const caller = { kind: "person", person: ada } as const;
		const a = await make(pi, "A");
		const kept = await make(a, "Carol's");
		await store.setPrivate({ workspace: kept, private: true }, context);
		await store.setRole({ workspace: a, party: caller, role: "editor", source: BY, by: BY }, context);
		const b = await make(a, "Ada's");
		await store.setRole({ workspace: b, party: caller, role: "admin", source: BY, by: BY }, context);
		await refused(store.moveWorkspace({ parent: a, workspace: kept, to: b, caller }, context), "forbidden");
		assert.equal(lines().get(kept)!.parent, a);
	});

	it("removes the uses of groups managed by a workspace it leaves; keeps those of groups that stay above", async () => {
		const top = await make(pi, "Top");
		const a = await make(top, "A");
		const b = await make(top, "B");
		const w1 = await make(a, "W");
		const s1 = await make(w1, "s1", TestLeaf.name);
		const board = await store.make({ kind: Board.name, workspace: s1, name: "b", input: {}, by: BY }, context);
		const leaving = await store.makeWorkspaceGroup({ workspace: a, name: "A's" }, context);
		const staying = await store.makeWorkspaceGroup({ workspace: top, name: "Top's" }, context);
		for (const group of [leaving, staying]) {
			const party = { kind: "group", group } as const;
			await store.setRole({ workspace: w1, party, role: "editor", source: BY, by: BY }, context);
			await store.setRole({ workspace: s1, thing: board, party, role: "participant", source: BY, by: BY }, context);
			await store.createInvite({ workspace: w1, role: "editor", group, by: BY }, context);
		}
		assert.deepEqual(
			await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context),
			{ roles: 2, invites: 1 },
			"only the uses in the subtree of groups whose manager it leaves are removed",
		);
		const named = (table: string, key: string, group: GroupId) =>
			w.rows(table).filter((row) => String(row[key]).includes(group)).length;
		// The leaving group's rows in the subtree (W's and the board's) and its invite go; the staying group's stay.
		assert.equal(named("roles", "partyKey", leaving), 0);
		assert.equal(named("invites", "group", leaving), 0);
		assert.equal(named("roles", "partyKey", staying), 2);
		assert.equal(named("invites", "group", staying), 1);
	});

	it("takes it from those present only through the old parent, in the commit", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const board = await store.make({ kind: Board.name, workspace: w1, name: "b", input: {}, by: BY }, context);
		await store.setRole(
			{ workspace: a, party: { kind: "person", person: ada }, role: "editor", source: BY, by: BY },
			context,
		);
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
			() => w.runs("pi.things.remove"),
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
		const group = await store.makeWorkspaceGroup({ workspace: b, name: "B's" }, context);
		const party = { kind: "group", group } as const;
		await Promise.allSettled([
			store.setRole({ workspace: made, party, role: "editor", source: BY, by: BY }, context),
			store.moveWorkspace({ parent: b, workspace: w1, to: a }, context),
		]);
		assert.equal(lines().get(w1)!.parent, a);
		assert.ok(!w.rows("roles").some((row) => row.at === made && String(row.partyKey).includes(group)));
		// The caller lowered to Viewer at the destination racing their move: either the move went first, or it is refused.
		for (const at of [a, b]) {
			await store.setRole({ workspace: at, party: caller, role: "editor", source: BY, by: BY }, context);
		}
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: w1, party: caller, role: "admin", source: BY, by: BY }, context);
		const [linked] = await Promise.allSettled([
			store.moveWorkspace({ parent: a, workspace: w1, to: b, caller }, context),
			store.setRole({ workspace: b, party: caller, role: "viewer", source: BY, by: BY }, context),
		]);
		assert.equal(lines().get(w1)!.parent, linked.status === "fulfilled" ? b : a);
	});

	it("carries its fixed things and those below it with it: still living there, still fixed", async () => {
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
						.rows("places")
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
			await store.setRole({ workspace: at, party: caller, role: "editor", source: BY, by: BY }, context);
		}
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: w1, party: caller, role: "admin", source: BY, by: BY }, context);
		await store.setRole(
			{ workspace: a, party: { kind: "person", person: bob }, role: "editor", source: BY, by: BY },
			context,
		);
		const seen = await store.make({ kind: Board.name, workspace: a, name: "Seen", input: {}, by: BY }, context);
		const hidden = await store.make({ kind: Board.name, workspace: a, name: "Hidden", input: {}, by: BY }, context);
		// Nobody but the owner on Hidden: the caller's None row on it.
		await store.setRole({ workspace: a, thing: hidden, party: caller, role: "none", source: BY, by: BY }, context);
		await store.make({ kind: Board.name, workspace: b, name: "Kept", input: {}, by: BY }, context);
		const group = await store.makeWorkspaceGroup({ workspace: a, name: "A's" }, context);
		await store.setRole(
			{ workspace: w1, party: { kind: "group", group }, role: "editor", source: BY, by: BY },
			context,
		);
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
		assert.deepEqual(report.groupUses, { roles: 1, invites: 0 });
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
		assert.ok(w.rows("roles").some((row) => row.at === w1 && String(row.partyKey).includes(group)));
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
		await store.setRole(
			{ workspace: a, party: { kind: "person", person: bob }, role: "editor", source: BY, by: BY },
			context,
		);
		await store.setPrivate({ workspace: w1, private: true }, context);
		const report = await store.moveReport({ parent: a, workspace: w1, to: b }, context);
		assert.deepEqual(
			report.parties.map(({ partyKey }) => partyKey),
			[],
			"a Private workspace loses nobody: no row from above counts there",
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
			await store.setRole(
				{ workspace: a, party: { kind: "person", person }, role: "editor", source: BY, by: BY },
				context,
			);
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
		const Gone = testNames.workspace("gone-kind", { leaf: false, make: { atLeast: "editor" }, input: obj({}) });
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
		await store.setRole({ workspace: a, party: caller, role: "editor", source: BY, by: BY }, context);
		await store.setRole({ workspace: b, party: caller, role: "viewer", source: BY, by: BY }, context);
		await refused(
			store.moveReport({ parent: a, workspace: w1, to: b, caller }, context),
			"forbidden",
			"a report without Move at the destination",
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
				() => w.runs("pi.things.remove"),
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
		await store.setRole(
			{ workspace: b, party: { kind: "person", person: bob }, role: "editor", source: BY, by: BY },
			context,
		);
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
		const gives = await w.host.get(Gives, { workspace: w1, callerKey: NEW_AGENTS }, context);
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
		const gives = await w.host.get(Gives, { workspace: session, callerKey: NEW_AGENTS }, context);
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
		await store.setRole(
			{ workspace: session, party: { kind: "person", person: kim }, role: "editor", source: BY, by: BY },
			context,
		);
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

/**
 * Runs `fn` as person `person` holding `MovePreview` with `params`, its report watched from its first value: the report
 * member, each failure the watch got (a refusal while held) and its first failure, once it comes. Rejects as the hold
 * does (a denied caller).
 */
function holdingPreview(
	person: PersonId,
	params: { readonly parent: WorkspaceId; readonly workspace: WorkspaceId; readonly to: WorkspaceId },
	fn: (
		report: Reference<typeof MovePreview>["report"],
		failures: { readonly all: unknown[]; readonly first: Promise<unknown> },
		ctx: Context,
	) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(MovePreview, params);
			const first = Promise.withResolvers<unknown>();
			const failures = { all: [] as unknown[], first: first.promise };
			(await ref.report.watch(ctx)).start(async (call) => {
				if (call.kind !== "failed") return;
				failures.all.push(call.error);
				first.resolve(call.error);
			});
			await fn(ref.report, failures, ctx);
		},
		context,
		{ principal: { kind: "person", person, name: "Ada" } },
	);
}

// Page audit round 2, §5.9 (base-things M3): the report as an object the dialog holds per destination, read again whole
// at each change of the World that can touch it (the stored choices with it), instead of a method answered once.
describe("the move's preview, held", () => {
	it("keeps the report live: a role at the destination, a group use below, the stored choices read again with them", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const bob = await store.createPerson({ name: "Bob", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		for (const at of [a, b])
			await store.setRole(
				{ workspace: at, party: { kind: "person", person: ada }, role: "editor", source: BY, by: BY },
				context,
			);
		// Share in what moves: a move changes who gets it.
		await store.setRole(
			{ workspace: moved, party: { kind: "person", person: ada }, role: "admin", source: BY, by: BY },
			context,
		);
		const bobParty = { kind: "person", person: bob } as const;
		await store.setRole({ workspace: a, party: bobParty, role: "editor", source: BY, by: BY }, context);
		const lost = await store.make({ kind: Board.name, workspace: a, name: "Box", input: {}, by: BY }, context);
		await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report, failures, ctx) => {
			assert.deepEqual(
				report.value.parties.map(({ partyKey }) => partyKey),
				[`person/${bob}`],
				"Bob comes in only through A",
			);
			assert.deepEqual(report.value.choices, []);
			await store.setRole({ workspace: b, party: bobParty, role: "viewer", source: BY, by: BY }, context);
			await until(report, (now) => now.parties.length === 0, within("Bob's row at B keeps him", ctx));
			// A choice naming the lost thing tells nothing itself; the next change the World tells reads it with the rest.
			CHOICES.set(moved, lost);
			const group = await store.makeWorkspaceGroup({ workspace: a, name: "A's" }, context);
			await store.setRole(
				{ workspace: moved, party: { kind: "group", group }, role: "editor", source: BY, by: BY },
				context,
			);
			await until(report, (now) => now.groupUses.roles === 1, within("the group's use below", ctx));
			assert.deepEqual(
				report.value.choices.map(({ thing, count }) => [thing, count]),
				[[lost, 1]],
				"the stored choice read in the same report",
			);
			assert.deepEqual(failures.all, []);
		});
	});

	// M2b recheck (Astra must 4): the lost party was the parent's share row less `owner`, so it kept `extrasHere`, a
	// field its schema doesn't have.
	it("names a lost party with its schema's fields only", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const bob = await store.createPerson({ name: "Bob", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "S");
		for (const at of [a, b])
			await store.setRole(
				{ workspace: at, party: { kind: "person", person: ada }, role: "editor", source: BY, by: BY },
				context,
			);
		// Share in what moves: a move changes who gets it.
		await store.setRole(
			{ workspace: moved, party: { kind: "person", person: ada }, role: "admin", source: BY, by: BY },
			context,
		);
		await store.setRole(
			{ workspace: a, party: { kind: "person", person: bob }, role: "editor", source: BY, by: BY },
			context,
		);
		await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report) => {
			assert.deepEqual(
				report.value.parties.map(({ name }) => name),
				["Bob"],
			);
			assert.equal(checkValue(MoveReport, report.value), undefined, "the lost party's fields");
		});
	});

	it("reads again at what comes down at the destination and at an invite below using a group from above", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const c = await make(pi, "C");
		const moved = await make(a, "W");
		const party = { kind: "person", person: ada } as const;
		for (const at of [a, c])
			await store.setRole({ workspace: at, party, role: "editor", source: BY, by: BY }, context);
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: moved, party, role: "admin", source: BY, by: BY }, context);
		const defaults = { kind: Defaults.name, input: {}, by: BY };
		const ofA = await store.make({ ...defaults, workspace: a, name: "A's defaults" }, context);
		const group = await store.makeWorkspaceGroup({ workspace: a, name: "A's" }, context);
		await holdingPreview(ada, { parent: a, workspace: moved, to: c }, async (report, failures, ctx) => {
			assert.deepEqual(
				report.value.things.map(({ thing }) => thing),
				[ofA],
				"C gives no Defaults: A's stops coming",
			);
			await store.make({ ...defaults, workspace: c, name: "C's defaults" }, context);
			await until(report, (now) => now.things.length === 0, within("C gives its own Defaults", ctx));
			await store.createInvite({ workspace: moved, role: "viewer", group, by: party }, context);
			await until(report, (now) => now.groupUses.invites === 1, within("the invite's group use", ctx));
			assert.deepEqual(failures.all, []);
		});
	});

	// Astra, M2 review: the stored choices read the things below the workspace moved, which a thing leaving changes.
	it("reads again when a thing below the workspace moved leaves it or comes back", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const party = { kind: "person", person: ada } as const;
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		const inner = await make(moved, "Inner");
		const other = await make(pi, "Other");
		for (const at of [a, b])
			await store.setRole({ workspace: at, party, role: "editor", source: BY, by: BY }, context);
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: moved, party, role: "admin", source: BY, by: BY }, context);
		const lost = await store.make({ kind: Board.name, workspace: a, name: "Lost", input: {}, by: BY }, context);
		const referring = await store.make(
			{ kind: Board.name, workspace: inner, name: "Choice", input: {}, by: BY },
			context,
		);
		byKey = "boards";
		CHOICES.set(referring, lost);
		try {
			await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report, _failures, ctx) => {
				assert.equal(report.value.choices[0]?.count, 1);
				await store.move({ workspace: other, from: inner, thing: referring }, context);
				await until(report, (now) => now.choices.length === 0, within("the referring thing left W", ctx));
				await store.move({ workspace: inner, from: other, thing: referring }, context);
				await until(report, (now) => now.choices[0]?.count === 1, within("the referring thing came back", ctx));
			});
		} finally {
			byKey = undefined;
		}
	});

	// Astra, M2 review: a read a change overtook answers a moment already past (losses before it, choices after it).
	it("tells no report a change overtook while it was read: never a mix of two moments", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const party = { kind: "person", person: ada } as const;
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		for (const at of [a, b])
			await store.setRole({ workspace: at, party, role: "editor", source: BY, by: BY }, context);
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: moved, party, role: "admin", source: BY, by: BY }, context);
		const lost = await store.make({ kind: Defaults.name, workspace: a, name: "Before", input: {}, by: BY }, context);
		await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report, _failures, ctx) => {
			assert.deepEqual([report.value.things.length, report.value.choices.length], [1, 0]);
			const told: (readonly [number, number])[] = [];
			const replaced = Promise.withResolvers<void>();
			(await report.watch(ctx)).start(async (call) => {
				if (call.kind !== "value") return;
				told.push([call.value.things.length, call.value.choices.length]);
				if (call.value.things.length === 0) replaced.resolve();
			});
			const start = Promise.withResolvers<void>(),
				finish = Promise.withResolvers<void>();
			waiting = { started: start.resolve, wait: finish.promise };
			try {
				// A rename starts a read; while it waits at the contribution, B gets its own Defaults (A's is no loss now)
				// and a choice naming A's is stored: that read's losses and its choices are of two moments.
				await store.rename({ thing: lost, name: "Renamed" }, context);
				await start.promise;
				await store.make({ kind: Defaults.name, workspace: b, name: "B's", input: {}, by: BY }, context);
				CHOICES.set(moved, lost);
				finish.resolve();
				await until(report, (now) => now.things.length === 0, within("the report after the overtaken read", ctx));
				await replaced.promise;
				assert.deepEqual(told, [[0, 0]], "never a choice naming a loss that is no loss any more");
			} finally {
				waiting = undefined;
				finish.resolve();
			}
		});
	});

	it("tells no failure a change overtook either: the next read's answer instead", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const party = { kind: "person", person: ada } as const;
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		for (const at of [a, b])
			await store.setRole({ workspace: at, party, role: "editor", source: BY, by: BY }, context);
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: moved, party, role: "admin", source: BY, by: BY }, context);
		const box = await store.make({ kind: Board.name, workspace: a, name: "Box", input: {}, by: BY }, context);
		await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report, _failures, ctx) => {
			const told: string[] = [];
			const renamed = Promise.withResolvers<void>();
			(await report.watch(ctx)).start(async (call) => {
				told.push(call.kind);
				if (call.kind === "value" && call.value.things.some(({ name }) => name === "Unboxed")) renamed.resolve();
			});
			const start = Promise.withResolvers<void>(),
				finish = Promise.withResolvers<void>();
			// The first read's contribution fails; the next one's recovers.
			let reads = 0;
			waiting = {
				started: () => {
					reads++;
					if (reads === 1) start.resolve();
					else failContribution = false;
				},
				wait: finish.promise,
			};
			failContribution = true;
			try {
				// A rename starts a read whose contribution fails; another rename comes while it waits: the failure is
				// of a moment already past.
				await store.rename({ thing: box, name: "Renamed" }, context);
				await start.promise;
				await store.rename({ thing: box, name: "Unboxed" }, context);
				finish.resolve();
				const unboxed = (now: MoveReport) => now.things.some(({ name }) => name === "Unboxed");
				await until(report, unboxed, within("the read after the overtaken failure", ctx));
				await renamed.promise;
				assert.deepEqual(told, ["value"], "the overtaken failure never told: only the next read's report");
			} finally {
				waiting = undefined;
				failContribution = false;
				finish.resolve();
			}
		});
	});

	// Astra, M2 review: a restore tells the World through its lines coming back; the write's own ask is the archive lists'.
	it("reads once for a restore below the workspace moved", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const party = { kind: "person", person: ada } as const;
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		const inner = await make(moved, "Inner");
		for (const at of [a, b])
			await store.setRole({ workspace: at, party, role: "editor", source: BY, by: BY }, context);
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: moved, party, role: "admin", source: BY, by: BY }, context);
		await store.setArchived({ parent: moved, workspace: inner, archived: true }, context);
		await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report, _failures, ctx) => {
			assert.equal(report.value.archivedLeftOut, true);
			const before = w.count("pi.things.move-report-reads");
			await store.setArchived({ parent: moved, workspace: inner, archived: false }, context);
			await until(report, (now) => !now.archivedLeftOut, within("Inner restored", ctx));
			assert.equal(w.count("pi.things.move-report-reads") - before, 1, "one restore, one report read");
		});
	});

	// Astra, M2 recheck: a removal cuts only the archived folder's own line; the sweep clears what was below it later.
	it("reads again once a removal's sweep cleared archived places below the workspace moved", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const party = { kind: "person", person: ada } as const;
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		const old = await make(moved, "Old");
		const inner = await make(old, "Inner", TestLeaf.name);
		for (const at of [a, b])
			await store.setRole({ workspace: at, party, role: "admin", source: BY, by: BY }, context);
		const group = await store.makeWorkspaceGroup({ workspace: a, name: "Crew" }, context);
		await store.setRole(
			{ workspace: inner, party: { kind: "group", group }, role: "editor", source: BY, by: BY },
			context,
		);
		await store.createInvite({ workspace: inner, role: "viewer", group, by: party }, context);
		await store.setArchived({ parent: moved, workspace: old, archived: true }, context);
		await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report, _failures, ctx) => {
			assert.equal(report.value.archivedLeftOut, true);
			assert.deepEqual(report.value.groupUses, { roles: 1, invites: 1 });
			await store.removeWorkspace({ parent: moved, workspace: old }, context);
			await until(
				report,
				(now) => !now.archivedLeftOut && now.groupUses.roles + now.groupUses.invites === 0,
				within("the sweep cleared Old and Inner", ctx),
			);
		});
	});

	it("fails while the move would be refused and comes back with the next report", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		const s1 = await make(moved, "s1", TestLeaf.name);
		const party = { kind: "person", person: ada } as const;
		for (const at of [a, b])
			await store.setRole({ workspace: at, party, role: "editor", source: BY, by: BY }, context);
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: moved, party, role: "admin", source: BY, by: BY }, context);
		await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report, failures, ctx) => {
			assert.equal(report.value.archivedLeftOut, false);
			await store.setRole({ workspace: b, party, role: "viewer", source: BY, by: BY }, context);
			const refusal = await failures.first;
			assert.ok(isChordError(refusal) && refusal.code === "forbidden", "refused as the move is");
			await store.setRole({ workspace: b, party, role: "editor", source: BY, by: BY }, context);
			// An archive below: the next report says archived places are left out.
			await store.setArchived({ parent: moved, workspace: s1, archived: true }, context);
			await until(report, (now) => now.archivedLeftOut, within("the report after the refusal", ctx));
			// Removing the archived one changes no cache: the archive-family write tells it.
			await store.removeWorkspace({ parent: moved, workspace: s1 }, context);
			await until(report, (now) => !now.archivedLeftOut, within("the archived one removed below", ctx));
		});
	});

	it("folds the changes told while a report is read into one more read", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		const party = { kind: "person", person: ada } as const;
		for (const at of [a, b])
			await store.setRole({ workspace: at, party, role: "editor", source: BY, by: BY }, context);
		// Share in what moves: a move changes who gets it.
		await store.setRole({ workspace: moved, party, role: "admin", source: BY, by: BY }, context);
		const people: PersonId[] = [];
		for (let i = 0; i < 4; i++) people.push(await store.createPerson({ name: `P${i}`, madeBy: BY }, context));
		await holdingPreview(ada, { parent: a, workspace: moved, to: b }, async (report, _failures, ctx) => {
			const start = Promise.withResolvers<void>(),
				finish = Promise.withResolvers<void>();
			let reads = 0;
			waiting = {
				started: () => {
					reads++;
					start.resolve();
				},
				wait: finish.promise,
			};
			const viewerAtA = (person: PersonId) =>
				store.setRole(
					{ workspace: a, party: { kind: "person", person }, role: "viewer", source: BY, by: BY },
					context,
				);
			try {
				await viewerAtA(people[0]!);
				// That change's read is out, waiting at the contribution: three more changes come meanwhile.
				await start.promise;
				for (const person of people.slice(1)) await viewerAtA(person);
				finish.resolve();
				await until(report, (now) => now.parties.length === 4, within("the four people from A", ctx));
				assert.equal(reads, 2, "the read out, and one more for the three changes told during it");
			} finally {
				waiting = undefined;
				finish.resolve();
			}
		});
	});

	it("is denied without Move at the parent", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		await store.setRole(
			{ workspace: a, party: { kind: "person", person: ada }, role: "viewer", source: BY, by: BY },
			context,
		);
		await assert.rejects(holdingPreview(ada, { parent: a, workspace: moved, to: b }, async () => {}));
	});

	// The security review before the release: an Editor at both ends read a report of any workspace below, a Private one
	// they didn't see included (its kind's registration first).
	it("is denied without Share in the workspace moved", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		for (const at of [a, b])
			await store.setRole(
				{ workspace: at, party: { kind: "person", person: ada }, role: "editor", source: BY, by: BY },
				context,
			);
		await assert.rejects(
			holdingPreview(ada, { parent: a, workspace: moved, to: b }, async () => {}),
			/nothing given here/,
		);
	});

	// A refusal the store's first read made failed the preview's source, which the hold waited out as a dependency's
	// failure until the getter's deadline (60 s), then `unavailable` ("waiting for …"); the admission's is `forbidden`.
	it("is refused in words at once into itself or below it, and without Move at the destination", async () => {
		const owner = await store.machineOwner({}, context);
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const moved = await make(a, "W");
		const below = await make(moved, "Below");
		const refusedAtOnce = (pattern: RegExp) => (error: unknown) =>
			isChordError(error) && error.code === "forbidden" && pattern.test(error.message);
		for (const to of [moved, below])
			await assert.rejects(
				holdingPreview(owner.person, { parent: a, workspace: moved, to }, async () => {}),
				refusedAtOnce(/can't move into itself or below it/),
				"into itself or below it: the admission's refusal",
			);
		await store.setRole(
			{ workspace: a, party: { kind: "person", person: ada }, role: "admin", source: BY, by: BY },
			context,
		);
		await store.setRole(
			{ workspace: b, party: { kind: "person", person: ada }, role: "viewer", source: BY, by: BY },
			context,
		);
		await assert.rejects(
			holdingPreview(ada, { parent: a, workspace: moved, to: b }, async () => {}),
			refusedAtOnce(/no Move in/),
			"no Move at the destination: the admission's refusal",
		);
	});

	// M2b review (Astra must 4): the move's check refuses every destination while the moved workspace's kind is gone; a
	// first read refused is a start retried, which the page shows as loading, so the refusal is the admission's.
	it("is refused in words while the moved workspace's kind is not registered, admitted once it is back", async () => {
		const Gone = testNames.workspace("gone-kind", { leaf: false, make: { atLeast: "editor" }, input: obj({}) });
		const gone = defineFacet((host) => workspaceServer(host, Gone, {}));
		await w.close(context);
		w = await world(context, [REFERENCES, FIXED_FACET, { name: "test-gone-kind", facet: gone }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const owner = await store.machineOwner({}, context);
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const params = { parent: a, workspace: await make(a, "W", Gone.name), to: b };
		await w.reload(
			"test-gone-kind",
			context,
			defineFacet(() => {}),
		);
		await assert.rejects(
			holdingPreview(owner.person, params, async () => {}),
			(error: unknown) =>
				isChordError(error) && error.code === "forbidden" && /is not registered/.test(error.message),
			"the preview of an unregistered kind's move refused in words",
		);
		await w.reload("test-gone-kind", context, gone);
		await holdingPreview(owner.person, params, async (report) => {
			assert.deepEqual(report.value.parties, [], "the preview admitted with its kind back");
		});
	});

	// M2b recheck (Astra must 3): Up reaches the parent level whatever its kind (no child row's `leaf` rules it out),
	// and a destination of a kind no plugin registers holds no workspaces: the move's check refuses it until the kind is
	// back.
	it("is refused in words at a destination holding no workspaces, for a caller with Move there too", async () => {
		const Gone = testNames.workspace("gone-kind", { leaf: false, make: { atLeast: "editor" }, input: obj({}) });
		const gone = defineFacet((host) => workspaceServer(host, Gone, {}));
		await w.close(context);
		w = await world(context, [REFERENCES, FIXED_FACET, { name: "test-gone-kind", facet: gone }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const owner = await store.machineOwner({}, context);
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const to = await make(pi, "U", Gone.name);
		const team = await make(to, "Team");
		const params = { parent: team, workspace: await make(team, "S"), to };
		await store.setRole(
			{ workspace: team, party: { kind: "person", person: ada }, role: "admin", source: BY, by: BY },
			context,
		);
		await w.reload(
			"test-gone-kind",
			context,
			defineFacet(() => {}),
		);
		await assert.rejects(
			holdingPreview(owner.person, params, async () => {}),
			(error: unknown) =>
				isChordError(error) && error.code === "forbidden" && /holds no workspaces/.test(error.message),
			"the preview of a move to a destination holding no workspaces refused in words",
		);
		// Ada may move at Team but not at U: the move's check refuses her for that first, so she learns nothing of U's
		// structure.
		await assert.rejects(
			holdingPreview(ada, params, async () => {}),
			(error: unknown) => isChordError(error) && error.code === "forbidden" && /no Move in/.test(error.message),
			"no Move at U: refused as the move would be, not for U's structure",
		);
		await w.reload("test-gone-kind", context, gone);
		await holdingPreview(owner.person, params, async (report) => {
			assert.deepEqual(
				report.value.parties.map(({ name }) => name),
				["Ada"],
				"the preview admitted with the destination's kind back: Ada's row at Team stays behind",
			);
		});
	});
});
