// Restores ciphertext and the vault fingerprint through the server store's backup (pulled as a restore pulls it), with
// key custody kept separate.

import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { copyFile, lstat, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { FileSystemSyncRemote, NodeExecutionEnv, OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { testServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { restoreServerStore } from "../../../test/server-restore.ts";
import { Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { fileVaultKeyPath, provisionFileVaultKey } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";

it("restores secrets only when the original vault key is separately restored", async () => {
	// Leave room for the restored server's Unix socket on macOS.
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-v-")));
	try {
		const folder = join(root, "backup");
		await mkdir(folder, { mode: 0o700 });
		const env = new NodeExecutionEnv({ cwd: root });
		const remote = new FileSystemSyncRemote(env, folder);
		const server = await testServer({}, context);
		try {
			const things = await thingsStore(server.host, context);
			const thing = await things.make(
				{
					kind: DocumentKind.name,
					workspace: things.pi,
					name: "Backup owner",
					input: {},
					by: { kind: "plugin", plugin: secretsPlugin.name },
				},
				context,
			);
			const one = await server.host.get(OneThing, { kind: FileVaultKind.name }, context);
			const vault = await until(one.thing, (value) => value !== "", within("the backup vault", context));
			const secrets = await server.host.get(Secrets, {}, context);
			const value = Uint8Array.of(41, 19, 12);
			const token = await secrets.put({ thing, value }, context);
			const { store } = (await server.host.registry(ServerRuntime, context)).value;
			await remote.putBatch(
				"server-device",
				0,
				store.lastSeq,
				"device",
				encodeSnapshot(store.export(context)),
				context,
				{
					archive: true,
				},
			);

			const dataDir = join(root, "restored");
			await restoreServerStore(dataDir, remote, env, "server-device", context);
			const restored = await testServer({ dataDir }, context);
			try {
				const key = fileVaultKeyPath(dataDir, vault);
				const restoredSecrets = await restored.host.get(Secrets, {}, context);
				const locked = { code: secretsPlugin.id("key-missing") };
				await assert.rejects(lstat(key), { code: "ENOENT" });
				await assert.rejects(restoredSecrets.get({ thing, token }, context), locked);
				await assert.rejects(restoredSecrets.put({ thing, value }, context), locked);
				await assert.rejects(lstat(key), { code: "ENOENT" });

				// A perfectly valid but unrelated synthetic key is not a substitute for the original.
				await provisionFileVaultKey(dataDir, vault);
				await assert.rejects(restoredSecrets.get({ thing, token }, context), locked);
				await assert.rejects(restoredSecrets.replace({ thing, token, value }, context), locked);
				await assert.rejects(restoredSecrets.put({ thing, value }, context), locked);

				await copyFile(fileVaultKeyPath(server.dataDir, vault), key);
				assert.ok(
					await withSecret(restoredSecrets, { thing, token }, (bytes) => timingSafeEqual(bytes, value), context),
				);
			} finally {
				await restored.close(context);
			}
		} finally {
			await server.close(context);
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
