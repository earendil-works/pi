// The owner's recovery key (`vault-recovery.ts`) on the secrets plugin's test server (a restore's ask for it is in
// `restore-carry-over.test.ts`):
// - only the owner holds it: another person, a session's agent and an outsider are refused it, so none reaches
//   `recoveryKey`, `restoreKey` or `withoutKey`;
// - the built-in file vault's key is shown as the recovery key; a vault that keeps its own key has none
//   (`no-recovery-key`, not a failure to retry);
// - a choice while no restore asks is refused (`not-asked`).

import assert from "node:assert/strict";
import { dirname } from "node:path";
import { afterEach, describe, it } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as context, type P4Principal, type Reference } from "@earendil-works/p4/v1";
import { ids, owner as machineOwner, refused } from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { VaultRecovery } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { FileVaults } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { recoveryKeyText } from "../recovery-key.ts";
import { VaultMigration } from "../vault-migration.ts";
import { OnePasswordVault, onePasswordPlugin, TestOnePassword } from "./one-password.ts";
import { type SecretsServer, secretsServer } from "./secrets-world.ts";

let server: SecretsServer | undefined;

afterEach(async () => {
	await server?.close();
	server = undefined;
});

/** Runs `fn` with `server`'s `VaultRecovery` as `principal`. */
function as<T>(
	on: SecretsServer,
	principal: P4Principal,
	fn: (recovery: Reference<typeof VaultRecovery>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return on.host.root(async (ctx) => fn(await ctx.get(VaultRecovery, {}), ctx), context, { principal });
}

/** `on`'s machine owner, as a principal. */
async function ownerOf(on: SecretsServer): Promise<P4Principal> {
	const { person, name } = await machineOwner(on, context);
	return { kind: "person", person, name };
}

describe("the owner's recovery key", () => {
	it("refuses anyone but the owner: another person, a session's agent, an outsider", async () => {
		server = await secretsServer();
		const other = await server.things.createPerson({ name: "Bea", madeBy: BY }, context);
		const principals: P4Principal[] = [
			{ kind: "person", person: other, name: "Bea" },
			{ kind: "worker", session: ids.session("s1") },
			{ kind: "person", person: ids.person("outsider"), name: "Out" },
		];
		for (const principal of principals) {
			await refused(
				as(server, principal, (recovery, ctx) => recovery.recoveryKey({}, ctx)),
				"forbidden",
			);
		}
		const key = await as(server, await ownerOf(server), (recovery, ctx) => recovery.recoveryKey({}, ctx));
		assert.match(key, /^([0-9A-HJKMNP-TV-Z]{4}-){12}[0-9A-HJKMNP-TV-Z]{4}$/, "the owner reads it");
	});

	it("is the built-in file vault's key", async () => {
		server = await secretsServer();
		const { primaryVault } = await (await server.host.get(EncryptedValueStore, {}, context)).vaultSelection(
			{},
			context,
		);
		assert.ok(primaryVault !== null);
		const key = await as(server, await ownerOf(server), (recovery, ctx) => recovery.recoveryKey({}, ctx));
		const dataDir = dirname(server.w.path);
		const file = await new FileVaults(() => dataDir).loadKey(primaryVault.vault, primaryVault.fingerprint, context);
		try {
			assert.equal(key, recoveryKeyText(file));
		} finally {
			file.fill(0);
		}
	});

	it("is none for a vault that keeps its own key", async () => {
		const account = new TestOnePassword();
		server = await secretsServer([{ name: onePasswordPlugin.name, facet: account.facet }]);
		const owner = await ownerOf(server);
		const migration = await server.host.get(VaultMigration, {}, context);
		const { person } = await machineOwner(server, context);
		await migration.prepare({ kind: OnePasswordVault.name, person, name: "External vault", input: {} }, context);
		await migration.switchVault({}, context);
		await migration.finish({}, context);
		await assert.rejects(
			as(server, owner, (recovery, ctx) => recovery.recoveryKey({}, ctx)),
			{
				code: secretsPlugin.id("no-recovery-key"),
			},
		);
	});

	it("refuses a choice while no restore asks", async () => {
		server = await secretsServer();
		const owner = await ownerOf(server);
		await assert.rejects(
			as(server, owner, (recovery, ctx) => recovery.restoreKey({ key: "0".repeat(52) }, ctx)),
			{
				code: secretsPlugin.id("not-asked"),
			},
		);
		await assert.rejects(
			as(server, owner, (recovery, ctx) => recovery.withoutKey({}, ctx)),
			{
				code: secretsPlugin.id("not-asked"),
			},
		);
	});
});
