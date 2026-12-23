// What the secrets plugin's component tests do in the test process: the recovery key as the server tells its owner, and a
// vault change stopped on its way, as a Pi stopped in it leaves one.

import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { caseServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { FileVaultKind, VaultRecovery } from "../contract.ts";
import { VaultMigration } from "../vault-migration.ts";

/** The Pi's recovery key. */
export async function recoveryKey(): Promise<string> {
	return caseServer().host.root(async (ctx) => (await ctx.get(VaultRecovery, {})).recoveryKey({}, ctx), context, {
		principal: await owner(caseServer(), context),
	});
}

/** Starts moving to a second file vault, stopped once it is made (`preparing`), or once it is the current one. */
export async function vaultChangeStopped(at: "preparing" | "transferring"): Promise<void> {
	const { person } = await owner(caseServer(), context);
	const migration = await caseServer().host.get(VaultMigration, {}, context);
	await migration.prepare({ kind: FileVaultKind.name, person, name: "Second vault", input: {} }, context);
	if (at === "transferring") await migration.switchVault({}, context);
}

/** Whether another vault than the file vault can be picked here: a Mac's keychain. */
export async function hasOtherVault(): Promise<boolean> {
	return process.platform === "darwin";
}
