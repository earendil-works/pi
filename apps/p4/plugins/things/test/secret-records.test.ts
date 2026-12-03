// Things-owned secret records: make-time eligibility, nearest vault selection, exact association and scoped removal.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineThing,
	type P4Principal,
	type PluginFacet,
	VaultV1,
} from "@earendil-works/p4/v1";
import { SecretRecords, SecretVaultKinds, ThingSecrets, thingServer } from "@earendil-works/p4/v1/server";
import { ThingsStore } from "../contract.server.ts";
import { PendingMakesRun } from "../pending-makes.ts";
import { SecretRecordWrites } from "../secret-records.ts";
import { Board } from "./kinds.ts";
import { world } from "./world.ts";

const BY = { kind: "plugin", plugin: "test" } as const;
const TestVault = defineThing("test.secret-vault", {
	version: 1,
	implements: VaultV1,
	makers: "plugin",
	ticks: {},
});
const OtherVault = defineThing("test.other-secret-vault", {
	version: 1,
	implements: VaultV1,
	makers: "plugin",
	ticks: {},
});

function vaultFacet(kinds: () => Iterable<string>): PluginFacet<P4Principal> {
	return {
		name: "p4-test-secret-vault",
		facet: defineFacet((host, self) => {
			thingServer(host, TestVault, { implement: () => ({}) });
			thingServer(host, OtherVault, { implement: () => ({}) });
			self.contribute(SecretVaultKinds, kinds);
		}),
	};
}

const TEST_SECRETS: PluginFacet<P4Principal> = {
	name: "p4-test-secrets",
	facet: defineFacet((host) =>
		host.serve(ThingSecrets, (_params, self) => {
			const records = self.get(SecretRecords, {});
			return {
				secrets: records.secrets,
				selectVault: (args, ctx) => records.selectVault(args, ctx),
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
	const liveVaultKinds = new Set([TestVault.name, OtherVault.name]);
	const running = await world(context, [TEST_SECRETS, vaultFacet(() => liveVaultKinds), ...more]);
	t.after(() => running.close(context));
	const things = await running.host.get(ThingsStore, {}, context);
	const secretRecords = await running.host.get(SecretRecords, {}, context);
	const pi = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	const workspace = await things.makeWorkspace(
		{ kind: "things.plain", workspace: pi, name: "Team", input: {}, by: BY },
		context,
	);
	const thing = await things.make({ kind: Board.name, workspace, name: "Thing", input: {}, by: BY }, context);
	const vaultIn = (at: string, kind = TestVault.name) =>
		things.make({ kind, workspace: at, name: "Vault", input: {}, by: BY }, context);
	return { running, things, secretRecords, pi, request: { thing, workspace }, vaultIn, liveVaultKinds };
}

describe("Secret records", () => {
	it("selects without writing and adds only the exact nearest candidate", async (t) => {
		const { running, secretRecords, pi, request, vaultIn } = await setup(t);
		const root = await vaultIn(pi);
		assert.deepEqual(await secretRecords.selectVault(request, context), {
			kind: "selected",
			vault: root,
			vaultKind: TestVault.name,
		});
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing: request.thing }, 1, context)).items, []);

		const near = [await vaultIn(request.workspace), await vaultIn(request.workspace)].sort();
		const chosen = near[0]!;
		const secret = {
			...request,
			vault: root,
			vaultKind: TestVault.name,
			reference: "encrypted-value",
			tokenHash: "token-hash",
		};
		assert.deepEqual(await secretRecords.add(secret, context), { kind: "changed" });
		assert.deepEqual(await secretRecords.add({ ...secret, vault: near[1]! }, context), { kind: "changed" });
		assert.deepEqual(await secretRecords.add({ ...secret, vault: chosen, vaultKind: Board.name }, context), {
			kind: "changed",
		});
		assert.deepEqual(await secretRecords.add({ ...secret, vault: chosen }, context), { kind: "added" });
		const identity = {
			thing: request.thing,
			tokenHash: secret.tokenHash,
			reference: secret.reference,
			vault: chosen,
			vaultKind: TestVault.name,
		};
		assert.equal(await secretRecords.isBound(identity, context), true);
		assert.equal(await secretRecords.isBound({ ...identity, vault: root }, context), false);
		assert.equal(await secretRecords.isBound({ ...identity, vaultKind: Board.name }, context), false);
		assert.deepEqual(await secretRecords.add({ ...secret, vault: chosen, reference: "other-value" }, context), {
			kind: "collision",
		});
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing: request.thing }, 1, context)).items, [
			{
				tokenHash: secret.tokenHash,
				thing: request.thing,
				vault: chosen,
				vaultKind: TestVault.name,
				reference: secret.reference,
			},
		]);
		assert.equal(running.rows("secrets").length, 1);

		await secretRecords.remove({ tokenHash: secret.tokenHash, thing: pi }, context);
		assert.equal(await secretRecords.isBound(identity, context), true);
		await secretRecords.remove({ tokenHash: secret.tokenHash, thing: request.thing }, context);
		await secretRecords.remove({ tokenHash: secret.tokenHash, thing: request.thing }, context);
		assert.deepEqual((await secretRecords.secrets.ofThing.page({ thing: request.thing }, 1, context)).items, []);
	});

	it("applies Thing switches and defaults only to inherited vaults", async (t) => {
		const { things, secretRecords, pi, request, vaultIn } = await setup(t);
		const inherited = [await vaultIn(pi), await vaultIn(pi)].sort();
		const first = inherited[0]!;
		const second = inherited[1]!;
		assert.deepEqual(await secretRecords.selectVault(request, context), {
			kind: "selected",
			vault: first,
			vaultKind: TestVault.name,
		});

		await things.setSwitch(
			{ workspace: request.workspace, item: { kind: "thing", thing: first }, shown: false },
			context,
		);
		assert.deepEqual(await secretRecords.selectVault(request, context), {
			kind: "selected",
			vault: second,
			vaultKind: TestVault.name,
		});
		await things.setDefaults({ workspace: request.workspace, showsThings: false }, context);
		assert.deepEqual(await secretRecords.selectVault(request, context), { kind: "none" });
		await things.setSwitch(
			{ workspace: request.workspace, item: { kind: "thing", thing: second }, shown: true },
			context,
		);
		assert.deepEqual(await secretRecords.selectVault(request, context), {
			kind: "selected",
			vault: second,
			vaultKind: TestVault.name,
		});

		const here = await vaultIn(request.workspace);
		assert.deepEqual(await secretRecords.selectVault(request, context), {
			kind: "selected",
			vault: here,
			vaultKind: TestVault.name,
		});
	});

	it("uses only live backend kinds that implement the vault interface", async (t) => {
		const { secretRecords, pi, request, vaultIn, liveVaultKinds } = await setup(t);
		const vault = await vaultIn(pi);
		liveVaultKinds.clear();
		liveVaultKinds.add(Board.name);
		assert.deepEqual(await secretRecords.selectVault(request, context), { kind: "none" });
		liveVaultKinds.add(TestVault.name);
		assert.deepEqual(await secretRecords.selectVault(request, context), {
			kind: "selected",
			vault,
			vaultKind: TestVault.name,
		});
	});

	it("skips an unavailable nearer vault kind", async (t) => {
		const { secretRecords, pi, request, vaultIn, liveVaultKinds } = await setup(t);
		const farther = await vaultIn(pi);
		await vaultIn(request.workspace, OtherVault.name);
		liveVaultKinds.delete(OtherVault.name);
		assert.deepEqual(await secretRecords.selectVault(request, context), {
			kind: "selected",
			vault: farther,
			vaultKind: TestVault.name,
		});
	});

	it("rechecks backend eligibility when the add transaction commits", async (t) => {
		const { secretRecords, pi, request, vaultIn, liveVaultKinds } = await setup(t);
		const vault = await vaultIn(pi);
		const candidate = {
			...request,
			vault,
			vaultKind: TestVault.name,
			reference: "encrypted-value",
			tokenHash: "token-hash",
		};
		const add = SecretRecordWrites.prototype.add;
		t.mock.method(
			SecretRecordWrites.prototype,
			"add",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof add>) {
				const staged = await add.apply(this, args);
				assert.deepEqual(staged, { kind: "added" });
				liveVaultKinds.clear();
				return staged;
			},
		);
		assert.deepEqual(await secretRecords.add(candidate, context), { kind: "changed" });
		assert.equal(
			await secretRecords.isBound(
				{
					thing: request.thing,
					tokenHash: candidate.tokenHash,
					reference: candidate.reference,
					vault: candidate.vault,
					vaultKind: candidate.vaultKind,
				},
				context,
			),
			false,
		);
	});

	it("refuses a staged add once its making Thing starts unwinding", async (t) => {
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
		const { things, secretRecords, pi, request, vaultIn } = await setup(t, [maker]);
		const vault = await vaultIn(pi);
		const making = assert.rejects(
			things.make(
				{ workspace: request.workspace, kind: Maker.name, name: "Failing Thing", input: {}, by: BY },
				context,
			),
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
		const requestForMaking = { thing, workspace: request.workspace };
		assert.deepEqual(await secretRecords.selectVault(requestForMaking, context), {
			kind: "selected",
			vault,
			vaultKind: TestVault.name,
		});
		const identity = {
			thing,
			reference: "encrypted-value",
			tokenHash: "token-hash",
			vault,
			vaultKind: TestVault.name,
		};
		try {
			assert.deepEqual(await secretRecords.add({ ...requestForMaking, ...identity }, context), { kind: "changed" });
		} finally {
			failMake.resolve();
			await making;
		}
		assert.equal(await secretRecords.isBound(identity, context), false);
	});

	it("rejects workspaces as Things and does not add after the Thing disappears", async (t) => {
		const { things, secretRecords, request, vaultIn } = await setup(t);
		const vault = await vaultIn(request.workspace);
		await assert.rejects(
			secretRecords.selectVault({ thing: request.workspace, workspace: request.workspace }, context),
			/no secret Thing/,
		);
		await assert.rejects(
			secretRecords.selectVault({ thing: request.thing, workspace: "missing" }, context),
			/no live workspace/,
		);
		await things.unlink({ workspace: request.workspace, thing: request.thing }, context);
		assert.deepEqual(
			await secretRecords.add(
				{
					...request,
					vault,
					vaultKind: TestVault.name,
					reference: "encrypted-value",
					tokenHash: "token-hash",
				},
				context,
			),
			{ kind: "changed" },
		);
	});
});
