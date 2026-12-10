// Things-owned secret records: pending recovery, owner eligibility, exact association and removal.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	plugin,
	type ThingId,
} from "@earendil-works/p4/v1";
import { SecretRecords, thingServer } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { PendingMakesRun } from "../../src/things/pending-makes.ts";
import { SecretRecordWrites } from "../../src/things/secret-records.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { Board, TestArea } from "./kinds.ts";
import { world } from "./world.ts";

const testNames = plugin("test");

const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

async function setup(t: TestContext, more: readonly PluginFacet<P4Principal>[] = []) {
	const running = await world(context, more);
	t.after(() => running.close(context));
	const things = await running.host.get(ThingsStore, {}, context);
	const secretRecords = await running.host.get(SecretRecords, {}, context);
	const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const workspace = await things.makeWorkspace(
		{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
	const thing = await things.make({ kind: Board.name, workspace, name: "Thing", input: {}, by: BY }, context);
	return { running, things, secretRecords, pi, workspace, thing };
}

function candidate(thing: ThingId) {
	return { thing, token: "token" };
}

describe("Secret records", () => {
	it("reserves before committing a live ordinary owner's exact association", async (t) => {
		const { running, secretRecords, pi, thing } = await setup(t);
		assert.equal(await secretRecords.checkOwner({ thing }, context), null);
		const secret = candidate(thing);
		assert.deepEqual(await secretRecords.reserve(secret, context), { kind: "reserved" });
		assert.equal(await secretRecords.isBound(secret, context), false);
		assert.deepEqual((await secretRecords.secrets.one.page(secret, 1, context)).items, []);
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing }, 1, context)).items, []);
		await secretRecords.remove(secret, context);
		assert.deepEqual(await secretRecords.pending({}, context), secret);
		assert.deepEqual(await secretRecords.commit(secret, context), { kind: "committed" });
		await secretRecords.cancelPending(secret, context);
		assert.equal(await secretRecords.isBound(secret, context), true);
		assert.equal(await secretRecords.isBound({ ...secret, thing: ids.thing("other-thing") }, context), false);
		assert.deepEqual(await secretRecords.reserve(secret, context), {
			kind: "collision",
		});
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing }, 1, context)).items, [
			{
				token: secret.token,
				thing,
			},
		]);
		assert.equal(running.rows("secrets").length, 1);
		assert.equal(await secretRecords.pending({}, context), null);

		// A workspace's id where a thing's belongs: what the store refuses at run time.
		await secretRecords.remove({ token: secret.token, thing: ids.thing(pi) }, context);
		assert.equal(await secretRecords.isBound(secret, context), true);
		await secretRecords.remove({ token: secret.token, thing }, context);
		await secretRecords.remove({ token: secret.token, thing }, context);
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing }, 1, context)).items, []);
	});

	it("recovers an abandoned reservation only for its exact association", async (t) => {
		const { running, secretRecords, thing } = await setup(t);
		const pending = candidate(thing);
		assert.deepEqual(await secretRecords.reserve(pending, context), { kind: "reserved" });
		assert.deepEqual(await secretRecords.pending({}, context), pending);
		await secretRecords.cancelPending({ ...pending, thing: ids.thing("other-thing") }, context);
		assert.equal(running.rows("secrets").length, 1);
		const committed = { ...pending, token: "other-token" };
		assert.deepEqual(await secretRecords.reserve(committed, context), { kind: "reserved" });
		assert.deepEqual(await secretRecords.commit(committed, context), { kind: "committed" });
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing }, 2, context)).items, [committed]);
		assert.deepEqual(await secretRecords.pending({}, context), pending);
		await secretRecords.cancelPending(pending, context);
		assert.equal(await secretRecords.pending({}, context), null);
		assert.equal(running.rows("secrets").length, 1);
		assert.equal(await secretRecords.isBound(committed, context), true);
		assert.deepEqual(await secretRecords.commit(pending, context), { kind: "changed" });
	});

	it("refuses a staged commit once its pending ordinary make starts unwinding", async (t) => {
		const Maker = testNames.thing("failing-secret-thing", { version: 1, ticks: {} });
		const entered = Promise.withResolvers<string>();
		const failMake = Promise.withResolvers<void>();
		const maker: PluginFacet<P4Principal> = {
			name: "p4-test-failing-secret-thing",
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
		const { things, secretRecords, workspace } = await setup(t, [maker]);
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
		const commit = SecretRecordWrites.prototype.commit;
		t.mock.method(
			SecretRecordWrites.prototype,
			"commit",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof commit>) {
				failMake.resolve();
				await undoing.promise;
				return commit.apply(this, args);
			},
		);
		const thing = await entered.promise;
		assert.equal(await secretRecords.checkOwner({ thing: ids.thing(thing) }, context), null);
		const secret = candidate(ids.thing(thing));
		assert.deepEqual(await secretRecords.reserve(secret, context), { kind: "reserved" });
		try {
			assert.deepEqual(await secretRecords.commit(secret, context), { kind: "changed" });
		} finally {
			failMake.resolve();
			await making;
		}
		assert.equal(await secretRecords.isBound(secret, context), false);
	});

	it("rejects workspaces and missing, archived or retired ordinary Things as owners", async (t) => {
		const { things, secretRecords, pi, workspace, thing } = await setup(t);
		await assert.rejects(secretRecords.checkOwner({ thing: ids.thing(workspace) }, context), /no secret Thing/);
		await assert.rejects(secretRecords.checkOwner({ thing: ids.thing("missing") }, context), /no secret Thing/);
		await things.setArchived({ parent: pi, workspace: workspace, archived: true }, context);
		await assert.rejects(secretRecords.checkOwner({ thing }, context), /no secret Thing/);
		await things.setArchived({ parent: pi, workspace: workspace, archived: false }, context);
		await things.remove({ workspace, thing }, context);
		await assert.rejects(secretRecords.checkOwner({ thing }, context), /no secret Thing/);
		assert.deepEqual(await secretRecords.reserve(candidate(thing), context), { kind: "changed" });
	});
});
