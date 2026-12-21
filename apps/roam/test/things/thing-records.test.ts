// Records plugins bind to things: pending recovery, owner eligibility, exact association and removal.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { ThingRecords, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { PendingMakesRun } from "../../src/things/pending-makes.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { RecordWrites } from "../../src/things/thing-records.ts";
import { Board, TestArea } from "./kinds.ts";
import { world } from "./world.ts";

const testNames = plugin("test");

const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** The plugin owning the records these tests bind. */
const OWNER = ids.plugin("test.records");

async function setup(t: TestContext, more: readonly PluginFacet<PiRoamPrincipal>[] = []) {
	const running = await world(context, more);
	t.after(() => running.close(context));
	const things = await running.host.get(ThingsStore, {}, context);
	const thingRecords = await running.host.get(ThingRecords, {}, context);
	const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const workspace = await things.makeWorkspace(
		{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
	const thing = await things.make({ kind: Board.name, workspace, name: "Thing", input: {}, by: BY }, context);
	return { running, things, thingRecords, pi, workspace, thing };
}

function candidate(thing: ThingId) {
	return { owner: OWNER, thing, token: "token" };
}

describe("Thing records", () => {
	it("reserves before committing a live ordinary owner's exact association", async (t) => {
		const { running, thingRecords, pi, thing } = await setup(t);
		assert.equal(await thingRecords.checkThing({ thing }, context), null);
		const record = candidate(thing);
		assert.deepEqual(await thingRecords.reserve(record, context), { kind: "reserved" });
		assert.equal(await thingRecords.isBound(record, context), false);
		assert.deepEqual((await thingRecords.records.one.page(record, 1, context)).items, []);
		assert.deepEqual((await thingRecords.records.ofThing.page({ owner: OWNER, thing }, 1, context)).items, []);
		await thingRecords.remove(record, context);
		assert.deepEqual(await thingRecords.pending({ owner: OWNER }, context), record);
		assert.deepEqual(await thingRecords.commit(record, context), { kind: "committed" });
		await thingRecords.cancelPending(record, context);
		assert.equal(await thingRecords.isBound(record, context), true);
		assert.equal(await thingRecords.isBound({ ...record, thing: ids.thing("other-thing") }, context), false);
		assert.deepEqual(await thingRecords.reserve(record, context), {
			kind: "collision",
		});
		assert.deepEqual((await thingRecords.records.ofThing.page({ owner: OWNER, thing }, 1, context)).items, [record]);
		assert.equal(running.rows("records").length, 1);
		assert.equal(await thingRecords.pending({ owner: OWNER }, context), null);

		// A workspace's id where a thing's belongs: what the store refuses at run time.
		await thingRecords.remove({ owner: OWNER, token: record.token, thing: ids.thing(pi) }, context);
		assert.equal(await thingRecords.isBound(record, context), true);
		await thingRecords.remove({ owner: OWNER, token: record.token, thing }, context);
		await thingRecords.remove({ owner: OWNER, token: record.token, thing }, context);
		assert.deepEqual((await thingRecords.records.ofThing.page({ owner: OWNER, thing }, 1, context)).items, []);
	});

	it("recovers an abandoned reservation only for its exact association", async (t) => {
		const { running, thingRecords, thing } = await setup(t);
		const pending = candidate(thing);
		assert.deepEqual(await thingRecords.reserve(pending, context), { kind: "reserved" });
		assert.deepEqual(await thingRecords.pending({ owner: OWNER }, context), pending);
		await thingRecords.cancelPending({ ...pending, thing: ids.thing("other-thing") }, context);
		assert.equal(running.rows("records").length, 1);
		const committed = { ...pending, token: "other-token" };
		assert.deepEqual(await thingRecords.reserve(committed, context), { kind: "reserved" });
		assert.deepEqual(await thingRecords.commit(committed, context), { kind: "committed" });
		assert.deepEqual((await thingRecords.records.ofThing.page({ owner: OWNER, thing }, 2, context)).items, [
			committed,
		]);
		assert.deepEqual(await thingRecords.pending({ owner: OWNER }, context), pending);
		await thingRecords.cancelPending(pending, context);
		assert.equal(await thingRecords.pending({ owner: OWNER }, context), null);
		assert.equal(running.rows("records").length, 1);
		assert.equal(await thingRecords.isBound(committed, context), true);
		assert.deepEqual(await thingRecords.commit(pending, context), { kind: "changed" });
	});

	it("refuses a staged commit once its pending ordinary make starts unwinding", async (t) => {
		const Maker = testNames.thing("failing-secret-thing", { version: 1, ticks: {} });
		const entered = Promise.withResolvers<string>();
		const failMake = Promise.withResolvers<void>();
		const maker: PluginFacet<PiRoamPrincipal> = {
			name: "roam-test-failing-secret-thing",
			facet: defineFacet((host) =>
				thingServer(host, Maker, {
					implement: () => ({}),
					making: async ({ thing }) => {
						entered.resolve(thing);
						await failMake.promise;
						throw new Error("test make failed");
					},
				}),
			),
		};
		const { things, thingRecords, workspace } = await setup(t, [maker]);
		const making = assert.rejects(
			things.make({ workspace, kind: Maker.name, name: "Failing Thing", input: {}, by: BY }, context),
			/test make failed/,
		);
		const undoing = Promise.withResolvers<void>();
		const undo = PendingMakesRun.prototype.undo;
		t.mock.method(
			PendingMakesRun.prototype,
			"undo",
			function (this: PendingMakesRun, ...args: Parameters<typeof undo>) {
				const retired = undo.apply(this, args);
				undoing.resolve();
				return retired;
			},
		);
		const commit = RecordWrites.prototype.commit;
		t.mock.method(
			RecordWrites.prototype,
			"commit",
			async function (this: RecordWrites, ...args: Parameters<typeof commit>) {
				failMake.resolve();
				await undoing.promise;
				return commit.apply(this, args);
			},
		);
		const thing = await entered.promise;
		assert.equal(await thingRecords.checkThing({ thing: ids.thing(thing) }, context), null);
		const record = candidate(ids.thing(thing));
		assert.deepEqual(await thingRecords.reserve(record, context), { kind: "reserved" });
		try {
			assert.deepEqual(await thingRecords.commit(record, context), { kind: "changed" });
		} finally {
			failMake.resolve();
			await making;
		}
		assert.equal(await thingRecords.isBound(record, context), false);
	});

	it("rejects workspaces and missing, archived or retired ordinary Things as owners", async (t) => {
		const { things, thingRecords, pi, workspace, thing } = await setup(t);
		await assert.rejects(
			thingRecords.checkThing({ thing: ids.thing(workspace) }, context),
			/no thing to bind a record to/,
		);
		await assert.rejects(
			thingRecords.checkThing({ thing: ids.thing("missing") }, context),
			/no thing to bind a record to/,
		);
		await things.setArchived({ parent: pi, workspace: workspace, archived: true }, context);
		await assert.rejects(thingRecords.checkThing({ thing }, context), /no thing to bind a record to/);
		await things.setArchived({ parent: pi, workspace: workspace, archived: false }, context);
		await things.remove({ workspace, thing }, context);
		await assert.rejects(thingRecords.checkThing({ thing }, context), /no thing to bind a record to/);
		assert.deepEqual(await thingRecords.reserve(candidate(thing), context), { kind: "changed" });
	});
});
