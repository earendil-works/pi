// Chord backup and p4 restore across the file custodian migration, with keys installed separately.

import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import { BACKGROUND_CONTEXT as context, type Reference, type ThingId, until } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { FileSystemSyncRemote, NodeExecutionEnv, OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { within } from "../../../test/until.ts";
import { restorePi } from "../../backup/restore.ts";
import { Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { fileVaultKeyPath, provisionFileVaultKey } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { VaultMigration } from "../vault-migration.ts";

const VALUE = Uint8Array.of(41, 19, 12);

type SavedSecret = { readonly thing: ThingId; readonly token: string };

it("restores source, mixed and completed backups only with their exact file keys", async () => {
	// Leave room for the restored server's Unix socket on macOS.
	const root = await realpath(await mkdtemp(join(tmpdir(), "p4-h-")));
	try {
		const folder = join(root, "backup");
		await mkdir(folder, { mode: 0o700 });
		const env = new NodeExecutionEnv({ cwd: root });
		const remote = new FileSystemSyncRemote(env, folder);
		const server = await testServer({}, context);
		try {
			const { store } = (await server.host.registry(ServerRuntime, context)).value;
			const things = await server.host.get(ThingsStore, {}, context);
			const workspace = await things.pi({}, context);
			const thing = await things.make(
				{
					kind: NotesKind.name,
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
			const { person } = await things.machineOwner({}, context);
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
				await restorePi(dataDir, remote, env, context, device);
				const restored = await testServer({ dataDir }, context);
				try {
					const restoredSecrets = await restored.host.get(Secrets, {}, context);
					const restoredHandover = await restored.host.get(VaultMigration, {}, context);
					assert.deepEqual(await restoredHandover.status({}, context), selection);
					const restoredThings = await restored.host.get(ThingsStore, {}, context);
					const sourceRow = (await restoredThings.things.one.page({ thing: source }, 1, context)).items[0];
					assert.equal(sourceRow?.kind, FileVaultKind.name);
					const targetRow = (await restoredThings.things.one.page({ thing: target }, 1, context)).items[0];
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
