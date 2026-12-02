// Moving a workspace (ERNDL-1343's prototype; `TreeWrites.moveWorkspace`, target §8): one commit sets the line's
// parent and rewrites the path text of every line at and below it, archived ones included; it refuses a move into
// itself, into a leaf, to a place its kind's `madeIn` doesn't name, of a workspace not right below the parent named,
// and, for a caller, without Link at both ends; it removes the uses of groups managed by a workspace it leaves; who is
// present only through the old parent loses it in the commit; a restore after it finds the archived lines at the new
// place; a removal under way below it still sweeps everything (by parent); a racing archive and move end in one of
// the two orders, never in between.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, type Reference } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { Board, TestArea, TestLeaf } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 10, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const make = (parent: string, name: string, kind = "things.plain") =>
	store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, context);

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

/** Asserts `promise` is refused with Chord error code `code`. */
async function refused(promise: Promise<unknown>, code: string): Promise<void> {
	await assert.rejects(promise, (error: unknown) => isChordError(error) && error.code === code);
}

describe("moving a workspace", () => {
	it("sets the parent and rewrites every path at and below it, archived lines included, in one commit", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const inner = await make(w1, "Inner");
		const s1 = await make(inner, "s1", TestLeaf.name);
		const s2 = await make(w1, "s2", TestLeaf.name);
		await store.setArchived({ parent: w1, thing: s2, archived: true }, context);
		await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context);
		const after = lines();
		assert.equal(after.get(w1)!.parent, b);
		assert.equal(after.get(w1)!.pathText, `${pi}/${b}/${w1}/`);
		assert.equal(after.get(inner)!.pathText, `${pi}/${b}/${w1}/${inner}/`);
		assert.equal(after.get(s1)!.pathText, `${pi}/${b}/${w1}/${inner}/${s1}/`);
		assert.equal(after.get(s2)!.pathText, `${pi}/${b}/${w1}/${s2}/`);
		assert.ok(after.get(s2)!.archivedAt > 0);
		// The archived one comes back at its new place.
		await store.setArchived({ parent: w1, thing: s2, archived: false }, context);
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
		await refused(store.moveWorkspace({ parent: a, workspace: w1, to: w1 }, context), "invalid");
		await refused(store.moveWorkspace({ parent: a, workspace: w1, to: inner }, context), "invalid");
		await refused(store.moveWorkspace({ parent: a, workspace: w1, to: leaf }, context), "invalid");
		// A test area goes only in a plain workspace: not into another area.
		const other = await make(a, "Other", TestArea.name);
		await refused(store.moveWorkspace({ parent: a, workspace: area, to: other }, context), "invalid");
		await refused(store.moveWorkspace({ parent: pi, workspace: w1, to: inner }, context), "invalid");
		await refused(store.moveWorkspace({ parent: "", workspace: pi, to: a }, context), "invalid");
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
			await store.createInvite({ workspace: w1, name: "x", role: "member", group, by: BY }, context);
		}
		assert.deepEqual(await store.moveWorkspace({ parent: a, workspace: w1, to: b }, context), {
			members: 1,
			ticks: 1,
			invites: 1,
		});
		const named = (table: string, key: string, group: string) =>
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
		const gives = await w.host.get(Gives, { workspace: w1, caller: `person:${ada}` }, context);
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
			() => w.runs("things.remove"),
			(count) => count === 0,
		);
		assert.equal(lines().get(w1)!.parent, b);
	});

	it("races an archive of itself in one order or the other, never in between", async () => {
		const a = await make(pi, "A");
		const b = await make(pi, "B");
		const w1 = await make(a, "W");
		const s1 = await make(w1, "s1", TestLeaf.name);
		const [moved, archived] = await Promise.allSettled([
			store.moveWorkspace({ parent: a, workspace: w1, to: b }, context),
			store.setArchived({ parent: a, thing: w1, archived: true }, context),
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
