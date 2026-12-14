// A restore under way (`restores.ts`, `Things.beginRestore`, target §19 "Restoring a new Pi"): the things layer takes
// no change until it ends. Every write of the things store (a make, a remove, a rename, a role, a person) is refused
// with "a restore is in progress", so is every method of a thing but those of the restoring kind; reads go on. One
// restore at a time; ended, writes are taken again; a late end of one restore never ends the next. Begun on the store's
// line: a make racing a restore's start either committed before it (and a check read after the start sees it) or is
// refused.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type P4Principal,
	type Reference,
	type Source,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Things } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { Board, Chained, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A workspace of the test's area kind under Pi. */
const area = (name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: pi, name, input: {}, by: BY }, context);

/** A board in Pi, made by a plugin. */
const board = (name = "b") => store.make({ kind: Board.name, name, workspace: pi, input: {}, by: BY }, context);

/** Whether `error` is the refusal of a write while a restore is under way. */
function restoring(error: unknown): boolean {
	return (
		isChordError(error, "unavailable") &&
		(error.details as { message?: { key?: string } } | undefined)?.message?.key === "restoreInProgress"
	);
}

/** Runs `fn` with the board `thing` in Pi held by Pi's owner. */
async function holdingBoard<T>(
	thing: ThingId,
	fn: (board: Reference<typeof Board.contract>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	const owner = await store.machineOwner({}, context);
	const principal: P4Principal = { kind: "person", person: owner.person, name: owner.name };
	return w.host.root(async (ctx) => fn(await ctx.get(Board.contract, { workspace: pi, thing }), ctx), context, {
		principal,
	});
}

describe("a restore under way", () => {
	it("refuses every write of the things store, and reads go on; ended, writes are taken again", async () => {
		const kept = await board("kept");
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		for (const write of [
			() => area("during"),
			() => board("during"),
			() => store.rename({ thing: kept, name: "renamed" }, context),
			() => things.remove({ thing: kept }, context),
			() => store.createPerson({ name: "Leo", madeBy: BY }, context),
			() =>
				store.setRole(
					{
						workspace: pi,
						party: { kind: "agent", session: ids.session("s1") },
						role: "viewer",
						source: BY,
						by: BY,
					},
					context,
				),
		]) {
			await assert.rejects(write(), restoring, "a write refused while a restore runs");
		}
		assert.equal(await things.nameOf({ thing: kept }, context), "kept", "reads go on");
		await things.endRestore({ restore }, context);
		await area("after");
		assert.equal(await things.hasWorkspaceOfKind({ kind: TestArea.name }, context), true, "taken again");
	});

	it("refuses a method of a thing of another kind, and lets the restoring kind's run", async () => {
		const thing = await board();
		const { restore } = await things.beginRestore({ kind: Board.name }, context);
		// The board is the restoring kind here: its methods stay open.
		assert.equal(await holdingBoard(thing, (held, ctx) => held.doRead!(ctx)), "person");
		await things.endRestore({ restore }, context);
		const other = await things.beginRestore({ kind: Chained.name }, context);
		await assert.rejects(
			holdingBoard(thing, (held, ctx) => held.doRead!(ctx)),
			restoring,
			"another kind's method refused while a restore runs",
		);
		await things.endRestore({ restore: other.restore }, context);
		assert.equal(await holdingBoard(thing, (held, ctx) => held.doRead!(ctx)), "person");
	});

	it("is one at a time, and a late end of one never ends the next", async () => {
		const first = await things.beginRestore({ kind: Board.name }, context);
		await assert.rejects(things.beginRestore({ kind: Board.name }, context), (error) =>
			isChordError(error, "unavailable"),
		);
		await things.endRestore({ restore: first.restore }, context);
		const second = await things.beginRestore({ kind: Board.name }, context);
		await things.endRestore({ restore: first.restore }, context);
		await assert.rejects(area("still refused"), restoring);
		await things.endRestore({ restore: second.restore }, context);
	});

	it("is begun on the store's line: a make racing its start either committed before it, seen by a check after, or is refused", async () => {
		for (let round = 0; round < 20; round++) {
			// The make and the restore's start asked in one turn, the make first on half the rounds.
			const made = round % 2 === 0 ? area(`race-${round}`) : Promise.resolve().then(() => area(`race-${round}`));
			const begun = things.beginRestore({ kind: Board.name }, context);
			// The restore's check, read right after its start, before the make's answer: the make is there exactly when
			// it went through.
			const { restore } = await begun;
			const seen = await things.hasWorkspaceOfKind({ kind: TestArea.name }, context);
			const outcome = await made.then(
				() => "made" as const,
				(error: unknown) => {
					assert.ok(restoring(error), String(error));
					return "refused" as const;
				},
			);
			assert.equal(seen, outcome === "made", `round ${round}: ${outcome}, seen ${seen}`);
			await things.endRestore({ restore }, context);
			// Each round starts from no area: one made is removed.
			for (const { workspace } of (await store.workspaces.ofKind.page({ kind: TestArea.name }, 10, context)).items)
				await store.removeWorkspace({ workspace, parent: pi }, context);
		}
	});
});
