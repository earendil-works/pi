// A restore under way (`restores.ts`, `Things.beginRestore`, target §20 "The backup restores only a new Pi"): the things
// layer takes no change until it ends. Every write of the things store (a make, before its `making` runs; a remove, a
// rename, a move, an archive, a role, a person, a mark, facts, the records plugins bind to things) is refused with "a
// restore is in progress", so is every method of a thing but those of the restoring kind (an older holder's
// replacement of a removed method too, and a worker's `Workspace` calls); state and lists stay readable. One restore at
// a time; ended, writes are taken again and a seeded thing refused meanwhile is made; a late end of one restore never
// ends the next; a seeded thing whose attempt was still settling its refusal is tried again; an owner's flag waits for
// it too, a seed that failed otherwise is never retried by the end; why a stuck restore is stuck is kept with the gate
// until it ends. Begun on the store's line, deterministically: a write already on the line when it begins is seen once
// it answers, one queued after it is refused. A begin whose caller is cancelled (queued, or as it answers) leaves no
// gate up. A crash with a restore under way forgets it: the same data opens taking writes.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	bool,
	type Ctx,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Source,
	sessionOf,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { serveMarks, ThingRecords, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { OneSeeding } from "../../src/things/one.ts";
import { PendingMakesRun } from "../../src/things/pending-makes.ts";
import { isRestoreRefusal, RestoreGate } from "../../src/things/restores.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import { eventually } from "../until.ts";
import { BOARD_PATH, Board, Chained, HOOKS, MADE, TestArea, TestSession } from "./kinds.ts";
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

/** Runs `fn` with the board `thing` in Pi held by Pi's owner. */
async function holdingBoard<T>(
	thing: ThingId,
	fn: (board: Reference<typeof Board.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const owner = await store.machineOwner({}, context);
	const principal: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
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
			await assert.rejects(write(), isRestoreRefusal, "a write refused while a restore runs");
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
			isRestoreRefusal,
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
		await assert.rejects(area("still refused"), isRestoreRefusal);
		await things.endRestore({ restore: second.restore }, context);
	});

	it("is begun on the store's line: a write on the line before it is seen once it answers, one queued after it is refused", async (t) => {
		// Astra's deterministic probe (Q6 r1): the first make holds the line after its rows are staged.
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const real = TreeWrites.prototype.makeWorkspace;
		t.mock.method(
			TreeWrites.prototype,
			"makeWorkspace",
			async function (this: TreeWrites, ...args: Parameters<typeof real>) {
				const result = await real.call(this, ...args);
				entered.resolve();
				await resume.promise;
				return result;
			},
		);
		const made = area("first");
		await entered.promise;
		const begin = store.beginRestore({ kind: Chained.name }, context);
		const later = store.createPerson({ name: "second", madeBy: BY }, context).then(() => false, isRestoreRefusal);
		const seenWhileHeld = await store.hasWorkspaceOfKind({ kind: TestArea.name }, context);
		resume.resolve();
		const { restore } = await begin;
		assert.equal(seenWhileHeld, false);
		assert.equal(
			await things.hasWorkspaceOfKind({ kind: TestArea.name }, context),
			true,
			"the first make is visible as soon as begin resolves",
		);
		await made;
		assert.equal(await later, true, "a write queued after begin is refused");
		await things.endRestore({ restore }, context);
	});

	it("leaves no gate up when its caller is cancelled while it waits on the line", async (t) => {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const real = TreeWrites.prototype.makeWorkspace;
		t.mock.method(
			TreeWrites.prototype,
			"makeWorkspace",
			async function (this: TreeWrites, ...args: Parameters<typeof real>) {
				const result = await real.call(this, ...args);
				entered.resolve();
				await resume.promise;
				return result;
			},
		);
		const made = area("first");
		await entered.promise;
		const caller = withCancel(context);
		const begin = things.beginRestore({ kind: Chained.name }, caller.context).then(
			() => "begun",
			() => "refused",
		);
		await store.hasWorkspaceOfKind({ kind: TestArea.name }, context);
		caller.cancel();
		resume.resolve();
		await made;
		assert.equal(await begin, "refused", "the cancelled caller gets no restore");
		assert.equal(await until(things.restoring, () => true, context), false, "no restore under way for a keeper");
		await area("taken");
	});

	it("leaves no gate up when its caller is cancelled as it answers", async (t) => {
		const caller = withCancel(context);
		const real = RestoreGate.prototype.begin;
		t.mock.method(RestoreGate.prototype, "begin", function (this: RestoreGate, ...args: Parameters<typeof real>) {
			const begun = real.call(this, ...args);
			caller.cancel();
			return begun;
		});
		await assert.rejects(things.beginRestore({ kind: Board.name }, caller.context));
		assert.equal(await until(things.restoring, () => true, context), false, "no restore under way for a keeper");
		await area("taken");
	});

	it("refuses a make before its making runs, a keyed one and a workspace's too", async () => {
		HOOKS.length = 0;
		MADE.making.length = 0;
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		await assert.rejects(board("during"), isRestoreRefusal);
		await assert.rejects(
			store.makeWorkspace({ kind: TestSession.name, workspace: pi, name: "during", input: {}, by: BY }, context),
			isRestoreRefusal,
		);
		assert.deepEqual(MADE.making, [], "no workspace's making ran");
		await assert.rejects(
			things.make({ kind: Board.name, name: "keyed", workspace: pi, input: {}, by: BY, key: "k" }, context),
			isRestoreRefusal,
		);
		assert.deepEqual(
			HOOKS.filter((hook) => hook.startsWith("making")),
			[],
			"no making ran",
		);
		await things.endRestore({ restore }, context);
	});

	it("refuses the records plugins bind to things: reserve, commit, cancel and remove; they stay readable", async () => {
		const thing = await board();
		const records = await w.host.get(ThingRecords, {}, context);
		const owner = ids.plugin("test.record");
		const [pending, cancel, kept] = ["pending", "cancel", "kept"].map((token) => ({ owner, thing, token }));
		for (const row of [pending!, cancel!, kept!]) await records.reserve(row, context);
		await records.commit(kept!, context);
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		try {
			const outcomes = await Promise.all(
				[
					records.reserve({ owner, thing, token: "new" }, context),
					records.commit(pending!, context),
					records.cancelPending(cancel!, context),
					records.remove(kept!, context),
				].map((call) => call.then(() => false, isRestoreRefusal)),
			);
			assert.deepEqual(outcomes, [true, true, true, true], "every record write refused");
			assert.equal(await records.isBound(kept!, context), true, "still readable");
		} finally {
			records.release();
			await things.endRestore({ restore }, context);
		}
	});

	it("refuses an older holder's replacement of a removed method", async () => {
		const thing = await board();
		const old = await w.host.get(Board.contract, { workspace: pi, thing }, context);
		const BoardV2 = Board.evolve((e) => e.removeMethod("doLook").changeTick("look", { gives: ["doRead"] }));
		let ran = 0;
		const v2 = defineFacet((host) =>
			thingServer(host, BoardV2, {
				implement: () => ({
					title: constant(""),
					notes: () => constant({ text: "" }),
					doRead: async () => "v2",
					doWrite: async () => null,
					doDraw: async () => null,
					doModerate: async () => null,
					doBash: async () => null,
				}),
				accepts: {
					1: {
						methods: {
							doLook: {
								call: async () => {
									ran++;
									return null;
								},
							},
						},
					},
				},
			}),
		);
		await w.reload(BOARD_PATH, context, v2);
		await until(old.state, (state) => state.kind === "live", within("the old holder bound again", context));
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		try {
			await assert.rejects(old.doLook!(context), isRestoreRefusal, "the replacement refused");
			assert.equal(ran, 0);
		} finally {
			old.release();
			await things.endRestore({ restore }, context);
		}
	});

	it("refuses a worker's Workspace calls, facts, marks, moves and archives; state and facts stay readable", async () => {
		const flag = plugin("test.mark").mark("flag", bool(), false);
		const owner = await store.machineOwner({}, context);
		const thing = await board();
		const dest = await area("dest");
		const session = await store.makeWorkspace(
			{ workspace: pi, kind: TestSession.name, name: "session", by: BY, input: {} },
			context,
		);
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet((host) => serveMarks(host, [flag])),
		);
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		try {
			await assert.rejects(
				store.setMark({ person: owner.person, workspace: pi, row: pi, mark: flag.name, value: true }, context),
				isRestoreRefusal,
			);
			await assert.rejects(store.move({ thing, from: pi, workspace: dest }, context), isRestoreRefusal);
			await assert.rejects(
				store.moveWorkspace({ parent: pi, workspace: session, to: dest }, context),
				isRestoreRefusal,
			);
			await assert.rejects(
				store.setArchived({ parent: pi, workspace: dest, archived: true }, context),
				isRestoreRefusal,
			);
			await assert.rejects(
				things.setFacts({ row: dest, kind: TestArea.name, touchedAt: ids.epochMs(42) }, context),
				isRestoreRefusal,
			);
			assert.equal((await things.factsOf({ rows: [dest] }, context)).length, 1, "facts stay readable");
			await w.host.root(
				async (ctx) => {
					const held = await ctx.get(Workspace, { workspace: session });
					assert.ok(held.info.value.present, "state stays readable");
					await assert.rejects(held.setName!({ name: "renamed" }, ctx), isRestoreRefusal);
				},
				context,
				{ principal: { kind: "worker", session: sessionOf(session) } },
			);
		} finally {
			await things.endRestore({ restore }, context);
		}
	});

	it("makes a seeded thing refused during a restore once it ends", async (t) => {
		const Seeded = plugin("test.new").thing("one", {
			version: 1,
			seed: { name: "New", input: {} },
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
		});
		const asked = t.mock.method(OneSeeding.prototype, "thing");
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet((host) => thingServer(host, Seeded, { implement: () => ({}) })),
		);
		// The seeding pass of the reload ran, and the restore refused it.
		const refused = await eventually(
			() => asked.mock.calls.find((call) => call.arguments[0] === Seeded.name),
			(call) => call !== undefined,
		);
		await assert.rejects(refused!.result!, isRestoreRefusal);
		// Read on disk, not through `OneThing` (a holder of it asks for the seeded thing itself).
		const seeded = () => w.rows("things").some((row) => row.kind === Seeded.name);
		assert.equal(seeded(), false, "no seeded thing while the restore runs");
		await things.endRestore({ restore }, context);
		await eventually(seeded, (made) => made);
	});

	it("tries a seeded thing again once it ends when its attempt was still settling a refusal", async (t) => {
		// Astra's probe (Q6 r2): the pass at the end joined the refused attempt still retiring, and no thing came.
		const Pending = plugin("test.pending").thing("one", {
			version: 1,
			seed: { name: "Pending", input: {} },
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
		});
		const started = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const undoing = Promise.withResolvers<void>();
		const finishUndo = Promise.withResolvers<void>();
		const undo = PendingMakesRun.prototype.undo;
		t.mock.method(
			PendingMakesRun.prototype,
			"undo",
			async function (this: PendingMakesRun, ...args: Parameters<typeof undo>) {
				undoing.resolve();
				await finishUndo.promise;
				return undo.call(this, ...args);
			},
		);
		const facet = defineFacet((host) =>
			thingServer(host, Pending, {
				implement: () => ({}),
				making: async () => {
					started.resolve();
					await resume.promise;
				},
			}),
		);
		const reloaded = w.reload(BOARD_PATH, context, facet);
		try {
			await started.promise;
			const { restore } = await things.beginRestore({ kind: Chained.name }, context);
			// The make reaches its commit, refused; its undo is still under way as the restore ends.
			resume.resolve();
			await undoing.promise;
			await things.endRestore({ restore }, context);
		} finally {
			resume.resolve();
			finishUndo.resolve();
		}
		await reloaded;
		await eventually(
			() => w.rows("things").some((row) => row.kind === Pending.name),
			(made) => made,
		);
	});

	it("retries no seed whose hook failed while it ran: the end's pass joins it and leaves it", async (t) => {
		// Astra's probe (Q6 r3).
		const Failing = plugin("test.pending").thing("one", {
			version: 1,
			seed: { name: "Pending", input: {} },
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
		});
		const started = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const passes = t.mock.method(OneSeeding.prototype, "afterRestore");
		let makes = 0;
		const facet = defineFacet((host) =>
			thingServer(host, Failing, {
				implement: () => ({}),
				making: async () => {
					makes++;
					started.resolve();
					await resume.promise;
					throw new Error("test: the hook's setup failed");
				},
			}),
		);
		const reloaded = w.reload(BOARD_PATH, context, facet);
		try {
			await started.promise;
			const { restore } = await things.beginRestore({ kind: Chained.name }, context);
			await things.endRestore({ restore }, context);
		} finally {
			resume.resolve();
		}
		await reloaded;
		await Promise.all(passes.mock.calls.map((call) => call.result));
		assert.equal(makes, 1, "a real hook failure isn't retried by the restore's end");
	});

	it("retries no seed that failed before it began", async (t) => {
		// Astra's probe (Q6 r3): the end reran every failed seed, unrelated ones included.
		const Failing = plugin("test.failed").thing("one", {
			version: 1,
			seed: { name: "Failed", input: {} },
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
		});
		const seedings = t.mock.method(OneSeeding.prototype, "all");
		const passes = t.mock.method(OneSeeding.prototype, "afterRestore");
		let makes = 0;
		const facet = defineFacet((host) =>
			thingServer(host, Failing, {
				implement: () => ({}),
				making: async () => {
					makes++;
					throw new Error("test: the hook's setup failed");
				},
			}),
		);
		await w.reload(BOARD_PATH, context, facet);
		await eventually(
			() => seedings.mock.callCount(),
			(count) => count > 0,
		);
		await Promise.all(seedings.mock.calls.map((call) => call.result));
		const before = makes;
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		await things.endRestore({ restore }, context);
		await Promise.all(passes.mock.calls.map((call) => call.result));
		assert.equal(makes, before, "an unrelated seed failure isn't retried by the restore's end");
	});

	it("keeps why it is stuck, for whoever reads it, until it ends", async () => {
		const problem = { message: { namespace: "test", key: "stuck", params: [] }, details: "the mark stays" };
		assert.equal(things.stuckRestore.value, null);
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		await things.markRestoreStuck({ restore, problem }, context);
		assert.deepEqual(things.stuckRestore.value, problem, "kept with the gate");
		const other = "not-this-one" as typeof restore;
		await assert.rejects(things.markRestoreStuck({ restore: other, problem }, context), (error) =>
			isChordError(error, "invalid"),
		);
		await things.endRestore({ restore }, context);
		assert.equal(things.stuckRestore.value, null, "ended with it");
	});

	it("refuses an owner's flag while it runs, and takes it once it ends", async () => {
		const person = await store.createPerson({ name: "Other", madeBy: BY }, context);
		const { restore } = await things.beginRestore({ kind: Chained.name }, context);
		await assert.rejects(store.setOwner({ person, owner: true }, context), isRestoreRefusal);
		assert.equal((await store.persons.one.page({ person }, 1, context)).items[0]?.owner, false);
		await things.endRestore({ restore }, context);
		await store.setOwner({ person, owner: true }, context);
		assert.equal((await store.persons.one.page({ person }, 1, context)).items[0]?.owner, true);
	});

	it("leaves the next write alone when its caller was cancelled while it waited", async (t) => {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const real = TreeWrites.prototype.makeWorkspace;
		t.mock.method(
			TreeWrites.prototype,
			"makeWorkspace",
			async function (this: TreeWrites, ...args: Parameters<typeof real>) {
				const result = await real.call(this, ...args);
				entered.resolve();
				await resume.promise;
				return result;
			},
		);
		const made = area("first");
		await entered.promise;
		const caller = withCancel(context);
		const begin = things.beginRestore({ kind: Chained.name }, caller.context);
		caller.cancel(new Error("gone"));
		await assert.rejects(begin, /gone/);
		const later = store.createPerson({ name: "second", madeBy: BY }, context).then(
			() => true,
			(error: unknown) => {
				assert.ok(isRestoreRefusal(error), String(error));
				return false;
			},
		);
		resume.resolve();
		await made;
		assert.equal(await later, true, "a cancelled begin blocks no unrelated write");
	});

	it("is forgotten by a crash: the same data opens taking writes", async () => {
		await things.beginRestore({ kind: Chained.name }, context);
		await assert.rejects(area("before"), isRestoreRefusal);
		await w.crash(context);
		const other = await world(context, [], { at: w.path });
		try {
			const reopened = await other.host.get(Things, {}, context);
			assert.equal(await reopened.pi({}, context), pi);
			await reopened.makeWorkspace(
				{ kind: TestArea.name, workspace: pi, name: "after", input: {}, by: BY },
				context,
			);
			reopened.release();
		} finally {
			await other.close(context);
		}
	});
});
