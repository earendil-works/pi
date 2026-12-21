// Chord backup and pi-roam restore across the file custodian migration, with keys installed separately; and the mixed
// backup restored onto a machine with only its source key, where the vault's carry-over adopts the new Pi's vault and
// keeps the readable source values for `finish` to move.

import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import { BACKGROUND_CONTEXT as context, type Reference, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { FileSystemSyncRemote, NodeExecutionEnv, OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { RestoreCarryOvers } from "@earendil-works/pi-roam/v1/server/backup";
import {
	owner as machineOwner,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { restoreServerStore } from "../../../test/server-restore.ts";
import { Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { fileVaultKeyPath, provisionFileVaultKey } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { VaultMigration } from "../vault-migration.ts";

const VALUE = Uint8Array.of(41, 19, 12);

type SavedSecret = { readonly thing: ThingId; readonly token: string };

it("restores source, mixed and completed backups only with their exact file keys", async () => {
	// Leave room for the restored server's Unix socket on macOS.
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-h-")));
	try {
		const folder = join(root, "backup");
		await mkdir(folder, { mode: 0o700 });
		const env = new NodeExecutionEnv({ cwd: root });
		const remote = new FileSystemSyncRemote(env, folder);
		const server = await testServer({}, context);
		try {
			const { store } = (await server.host.registry(ServerRuntime, context)).value;
			const things = await thingsStore(server.host, context);
			const workspace = things.pi;
			const thing = await things.make(
				{
					kind: DocumentKind.name,
					workspace,
					name: "Backup owner",
					input: {},
					by: { kind: "plugin", plugin: secretsPlugin.name },
				},
				context,
			);
			const vault = await server.host.get(OneThing, { kind: FileVaultKind.name }, context);
			const source = await until(vault.thing, (value) => value !== "", within("the backup source vault", context));
			const secrets = await server.host.get(Secrets, {}, context);
			const migration = await server.host.get(VaultMigration, {}, context);
			const original = { thing, token: await secrets.put({ thing, value: VALUE }, context) };
			const snapshot = (device: string) =>
				remote.putBatch(
					`server-${device}`,
					0,
					store.lastSeq,
					device,
					encodeSnapshot(store.export(context)),
					context,
					{ archive: true },
				);
			const before = await migration.status({}, context);
			assert.equal(before.activeMigration, null);
			await snapshot("before");
			const { person } = await machineOwner(server, context);
			await migration.prepare({ kind: FileVaultKind.name, person, name: "Secondary key vault", input: {} }, context);
			const state = await migration.switchVault({}, context);
			assert.deepEqual(state.activeMigration, { source: before.primaryVault });
			assert.ok(state.primaryVault);
			const target = state.primaryVault.vault;
			const fresh = { thing, token: await secrets.put({ thing, value: VALUE }, context) };
			await snapshot("mixed");
			await migration.finish({}, context);
			const after = await migration.status({}, context);
			assert.deepEqual(after, { primaryVault: state.primaryVault, activeMigration: null });
			await snapshot("after");

			const stages = [
				{ device: "before", selection: before, saved: [original] },
				{ device: "mixed", selection: state, saved: [original, fresh] },
				{ device: "after", selection: after, saved: [original, fresh] },
			] as const;
			for (const { device, selection, saved } of stages) {
				const dataDir = join(root, device);
				await restoreServerStore(dataDir, remote, env, `server-${device}`, context);
				const restored = await testServer({ dataDir }, context);
				try {
					const restoredSecrets = await restored.host.get(Secrets, {}, context);
					const restoredHandover = await restored.host.get(VaultMigration, {}, context);
					assert.deepEqual(await restoredHandover.status({}, context), selection);
					const restoredThings = await thingsStore(restored.host, context);
					const sourceRow = await restoredThings.thing(source, context);
					assert.equal(sourceRow?.kind, FileVaultKind.name);
					const targetRow = await restoredThings.thing(target, context);
					assert.equal(targetRow?.kind, device === "before" ? undefined : FileVaultKind.name);
					for (const record of saved) await locked(restoredSecrets, record);
					if (device !== "after") {
						await installFixtureKey(server.dataDir, dataDir, source);
						await checkSaved(restored, original);
					}
					if (device === "mixed") {
						await locked(restoredSecrets, fresh);
						await provisionFileVaultKey(dataDir, target);
						await locked(restoredSecrets, fresh);
						await rm(dirname(fileVaultKeyPath(dataDir, target)), { recursive: true });
					}
					if (device !== "before") await installFixtureKey(server.dataDir, dataDir, target);
					for (const record of saved) await checkSaved(restored, record);
					if (device === "mixed") {
						await restoredHandover.finish({}, context);
						assert.deepEqual(await restoredHandover.status({}, context), after);
						await rm(dirname(fileVaultKeyPath(dataDir, source)), { recursive: true });
						await checkSaved(restored, original);
					}
				} finally {
					await restored.close(context);
				}
			}

			// The mixed backup on another machine: only the source key is here, and a new Pi's vault is carried.
			const freshPi = await testServer({}, context);
			try {
				const freshVault = await freshPi.host.get(OneThing, { kind: FileVaultKind.name }, context);
				const newVault = await until(
					freshVault.thing,
					(value) => value !== "",
					within("the new Pi's vault", context),
				);
				const carryOver = async (on: TestServer) => {
					const found = (await on.host.registry(RestoreCarryOvers, context)).value.get(secretsPlugin.id("vault"));
					assert.ok(found !== undefined);
					return found.value;
				};
				const exporter = await carryOver(freshPi);
				const carried = await freshPi.host.root((ctx) => exporter.exported(ctx), context);
				const dataDir = join(root, "mixed-carried");
				await restoreServerStore(dataDir, remote, env, "server-mixed", context);
				await installFixtureKey(server.dataDir, dataDir, source);
				await installFixtureKey(freshPi.dataDir, dataDir, newVault);
				const restored = await testServer({ dataDir }, context);
				try {
					const applier = await carryOver(restored);
					await restored.host.root((ctx) => applier.apply(carried, ctx), context);
					const values = await restored.host.get(EncryptedValueStore, {}, context);
					// The selection keeps the carried vault, not the restore attempt its record names.
					const { vault, fingerprint } = carried as { vault: string; fingerprint: string };
					const adoptedVault = { vault, fingerprint };
					const adopted = { primaryVault: adoptedVault, activeMigration: { source: before.primaryVault } };
					assert.deepEqual(await values.vaultSelection({}, context), adopted, "the readable source stays");
					await checkSaved(restored, original);
					const restoredSecrets = await restored.host.get(Secrets, {}, context);
					const missing = { code: secretsPlugin.id("item-missing") };
					await assert.rejects(
						restoredSecrets.get(fresh, context),
						missing,
						"the target's value is unreadable here",
					);
					await restored.host.root((ctx) => applier.apply(carried, ctx), context);
					assert.deepEqual(await values.vaultSelection({}, context), adopted, "applying again changes nothing");

					const restoredHandover = await restored.host.get(VaultMigration, {}, context);
					await restoredHandover.finish({}, context);
					assert.deepEqual(await restoredHandover.status({}, context), {
						primaryVault: adoptedVault,
						activeMigration: null,
					});
					await rm(dirname(fileVaultKeyPath(dataDir, source)), { recursive: true });
					await checkSaved(restored, original);
				} finally {
					await restored.close(context);
				}
			} finally {
				await freshPi.close(context);
			}
		} finally {
			await server.close(context);
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

/** Copies only a separately retained synthetic key file, never through the backup transport. */
async function installFixtureKey(from: string, to: string, vault: ThingId) {
	const file = fileVaultKeyPath(to, vault);
	await mkdir(dirname(file), { mode: 0o700 });
	await copyFile(fileVaultKeyPath(from, vault), file);
}

async function locked(secrets: Reference<typeof Secrets>, { thing, token }: SavedSecret) {
	await assert.rejects(
		withSecret(secrets, { thing, token }, () => null, context),
		{ code: "pi.secrets.key-missing" },
	);
}

async function checkSaved(server: TestServer, { thing, token }: SavedSecret) {
	const secrets = await server.host.get(Secrets, {}, context);
	assert.ok(await withSecret(secrets, { thing, token }, (bytes) => timingSafeEqual(bytes, VALUE), context));
}
