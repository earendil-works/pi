// Things-owned secret records: writer fencing, pending recovery, owner eligibility, exact association and removal.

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
import { SecretRecords, ThingSecrets, thingServer } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import { PendingMakesRun } from "../pending-makes.ts";
import { SecretRecordWrites } from "../secret-records.ts";
import { NO_PARENT } from "../tables.ts";
import { Board } from "./kinds.ts";
import { world } from "./world.ts";

const testNames = plugin("test");

const BY = { kind: "plugin", plugin: ids.plugin("test") } as const;
const WRITER = "writer";

const TEST_SECRETS: PluginFacet<P4Principal> = {
	name: "p4-test-secrets",
	facet: defineFacet((host) =>
		host.serve(ThingSecrets, (_params, self) => {
			const records = self.get(SecretRecords, {});
			return {
				secrets: records.secrets,
				beginWrites: (args, ctx) => records.beginWrites(args, ctx),
				checkOwner: (args, ctx) => records.checkOwner(args, ctx),
				reserve: (args, ctx) => records.reserve(args, ctx),
				commit: (args, ctx) => records.commit(args, ctx),
				claimPending: (args, ctx) => records.claimPending(args, ctx),
				settlePending: (args, ctx) => records.settlePending(args, ctx),
				cancelPending: (args, ctx) => records.cancelPending(args, ctx),
				isBound: (args, ctx) => records.isBound(args, ctx),
				remove: (args, ctx) => records.remove(args, ctx),
				retire: async ({ thing }, ctx) => {
					for (;;) {
						const page = await records.secrets.ofThing.page({ thing }, 50, ctx);
						if (page.items.length === 0) return null;
						for (const row of page.items) await records.remove({ thing, tokenHash: row.tokenHash }, ctx);
					}
				},
			};
		}),
	),
};

async function setup(t: TestContext, more: readonly PluginFacet<P4Principal>[] = []) {
	const running = await world(context, [TEST_SECRETS, ...more]);
	t.after(() => running.close(context));
	const things = await running.host.get(ThingsStore, {}, context);
	const secretRecords = await running.host.get(SecretRecords, {}, context);
	await secretRecords.beginWrites({ writer: WRITER }, context);
	const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const workspace = await things.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
	const thing = await things.make({ kind: Board.name, workspace, name: "Thing", input: {}, by: BY }, context);
	return { running, things, secretRecords, pi, workspace, thing };
}

function candidate(thing: ThingId, vault = ids.thing("file-vault")) {
	return {
		writer: WRITER,
		thing,
		vault,
		reference: "encrypted-value",
		tokenHash: "token-hash",
		revision: "revision",
	};
}

function binding({ thing, vault, reference, tokenHash }: ReturnType<typeof candidate>) {
	return { thing, vault, reference, tokenHash };
}

describe("Secret records", () => {
	it("reserves before committing a live ordinary owner's exact fixed-vault association", async (t) => {
		const { running, secretRecords, pi, thing } = await setup(t);
		assert.equal(await secretRecords.checkOwner({ thing }, context), null);
		const secret = candidate(thing);
		assert.deepEqual(await secretRecords.reserve(secret, context), { kind: "reserved" });
		assert.deepEqual(await secretRecords.commit(secret, context), { kind: "committed" });
		assert.equal(await secretRecords.isBound(binding(secret), context), true);
		assert.equal(
			await secretRecords.isBound({ ...binding(secret), vault: ids.thing("other-vault") }, context),
			false,
		);
		assert.deepEqual(await secretRecords.reserve({ ...secret, reference: "other-value" }, context), {
			kind: "collision",
		});
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing }, 1, context)).items, [
			{
				tokenHash: secret.tokenHash,
				thing,
				vault: secret.vault,
				reference: secret.reference,
			},
		]);
		assert.equal(running.rows("secrets").length, 1);

		// A workspace's id where a thing's belongs: what the store refuses at run time.
		await secretRecords.remove({ tokenHash: secret.tokenHash, thing: ids.thing(pi) }, context);
		assert.equal(await secretRecords.isBound(binding(secret), context), true);
		await secretRecords.remove({ tokenHash: secret.tokenHash, thing }, context);
		await secretRecords.remove({ tokenHash: secret.tokenHash, thing }, context);
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing }, 1, context)).items, []);
	});

	it("fences an older writer and lets the current writer claim and settle its pending metadata", async (t) => {
		const { running, secretRecords, thing } = await setup(t);
		const pending = candidate(thing);
		assert.deepEqual(await secretRecords.reserve(pending, context), { kind: "reserved" });
		await secretRecords.beginWrites({ writer: "next-writer" }, context);
		assert.deepEqual(await secretRecords.reserve({ ...pending, tokenHash: "another-token" }, context), {
			kind: "changed",
		});
		assert.deepEqual(await secretRecords.commit(pending, context), { kind: "changed" });
		const claimed = await secretRecords.claimPending({ writer: "next-writer" }, context);
		assert.deepEqual(claimed, { ...pending, writer: "next-writer" });
		await secretRecords.cancelPending(pending, context);
		assert.equal(running.rows("pending-secrets").length, 1);
		await secretRecords.settlePending(claimed!, context);
		assert.equal(await secretRecords.claimPending({ writer: "next-writer" }, context), null);
		assert.equal(running.rows("pending-secrets").length, 0);
	});

	it("refuses a staged commit once its pending ordinary make starts unwinding", async (t) => {
		const Maker = testNames.thing("failing-secret-thing", { version: 1, makers: "plugin", ticks: {} });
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
		assert.equal(await secretRecords.isBound(binding(secret), context), false);
	});

	it("rejects workspaces and missing, archived or retired ordinary Things as owners", async (t) => {
		const { things, secretRecords, pi, workspace, thing } = await setup(t);
		await assert.rejects(secretRecords.checkOwner({ thing: ids.thing(workspace) }, context), /no secret Thing/);
		await assert.rejects(secretRecords.checkOwner({ thing: ids.thing("missing") }, context), /no secret Thing/);
		await things.setArchived({ parent: pi, workspace: workspace, archived: true }, context);
		await assert.rejects(secretRecords.checkOwner({ thing }, context), /no secret Thing/);
		await things.setArchived({ parent: pi, workspace: workspace, archived: false }, context);
		await things.unlink({ workspace, thing }, context);
		await assert.rejects(secretRecords.checkOwner({ thing }, context), /no secret Thing/);
		assert.deepEqual(await secretRecords.reserve(candidate(thing), context), { kind: "changed" });
	});
});
