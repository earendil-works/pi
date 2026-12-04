// Things-owned secret records: live and make-time owner eligibility, exact association and scoped removal.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineThing,
	FileVaultKind,
	type P4Principal,
	type PluginFacet,
} from "@earendil-works/p4/v1";
import { SecretRecords, ThingSecrets, thingServer } from "@earendil-works/p4/v1/server";
import { ThingsStore } from "../contract.server.ts";
import { PendingMakesRun } from "../pending-makes.ts";
import { SecretRecordWrites } from "../secret-records.ts";
import { Board } from "./kinds.ts";
import { world } from "./world.ts";

const BY = { kind: "plugin", plugin: "test" } as const;

const TEST_SECRETS: PluginFacet<P4Principal> = {
	name: "p4-test-secrets",
	facet: defineFacet((host) =>
		host.serve(ThingSecrets, (_params, self) => {
			const records = self.get(SecretRecords, {});
			return {
				secrets: records.secrets,
				checkOwner: (args, ctx) => records.checkOwner(args, ctx),
				add: (args, ctx) => records.add(args, ctx),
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
	const pi = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	const workspace = await things.makeWorkspace(
		{ kind: "things.plain", workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
	const thing = await things.make({ kind: Board.name, workspace, name: "Thing", input: {}, by: BY }, context);
	return { running, things, secretRecords, pi, workspace, thing };
}

function candidate(thing: string, vault = "file-vault") {
	return { thing, vault, reference: "encrypted-value", tokenHash: "token-hash" };
}

describe("Secret records", () => {
	it("checks a live ordinary owner and adds its exact fixed-vault association", async (t) => {
		const { running, secretRecords, pi, thing } = await setup(t);
		assert.equal(await secretRecords.checkOwner({ thing }, context), null);
		const secret = candidate(thing);
		assert.deepEqual(await secretRecords.add(secret, context), { kind: "added" });
		assert.equal(await secretRecords.isBound(secret, context), true);
		assert.equal(await secretRecords.isBound({ ...secret, vault: "other-vault" }, context), false);
		assert.deepEqual(await secretRecords.add({ ...secret, reference: "other-value" }, context), {
			kind: "collision",
		});
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing }, 1, context)).items, [
			{
				tokenHash: secret.tokenHash,
				thing,
				vault: secret.vault,
				vaultKind: FileVaultKind.name,
				reference: secret.reference,
			},
		]);
		assert.equal(running.rows("secrets").length, 1);

		await secretRecords.remove({ tokenHash: secret.tokenHash, thing: pi }, context);
		assert.equal(await secretRecords.isBound(secret, context), true);
		await secretRecords.remove({ tokenHash: secret.tokenHash, thing }, context);
		await secretRecords.remove({ tokenHash: secret.tokenHash, thing }, context);
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing }, 1, context)).items, []);
	});

	it("refuses a staged add once its pending ordinary make starts unwinding", async (t) => {
		const Maker = defineThing("test.failing-secret-thing", { version: 1, makers: "plugin", ticks: {} });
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
		const add = SecretRecordWrites.prototype.add;
		t.mock.method(
			SecretRecordWrites.prototype,
			"add",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof add>) {
				const staged = await add.apply(this, args);
				assert.deepEqual(staged, { kind: "added" });
				failMake.resolve();
				await undoing.promise;
				return staged;
			},
		);
		const thing = await entered.promise;
		assert.equal(await secretRecords.checkOwner({ thing }, context), null);
		const secret = candidate(thing);
		try {
			assert.deepEqual(await secretRecords.add(secret, context), { kind: "changed" });
		} finally {
			failMake.resolve();
			await making;
		}
		assert.equal(await secretRecords.isBound(secret, context), false);
	});

	it("rejects workspaces and missing, archived or retired ordinary Things as owners", async (t) => {
		const { things, secretRecords, pi, workspace, thing } = await setup(t);
		await assert.rejects(secretRecords.checkOwner({ thing: workspace }, context), /no secret Thing/);
		await assert.rejects(secretRecords.checkOwner({ thing: "missing" }, context), /no secret Thing/);
		await things.setArchived({ parent: pi, thing: workspace, archived: true }, context);
		await assert.rejects(secretRecords.checkOwner({ thing }, context), /no secret Thing/);
		await things.setArchived({ parent: pi, thing: workspace, archived: false }, context);
		await things.unlink({ workspace, thing }, context);
		await assert.rejects(secretRecords.checkOwner({ thing }, context), /no secret Thing/);
		assert.deepEqual(await secretRecords.add(candidate(thing), context), { kind: "changed" });
	});
});
