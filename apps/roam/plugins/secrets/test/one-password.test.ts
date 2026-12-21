// Independent vault contributions, including unavailability, reload and fresh destinations.

import assert from "node:assert/strict";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { rename, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	PluginError,
	plugin,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner as machineOwner } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { FileVaults, fileVaultKeyPath } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { VaultBackends } from "../vault-backends.ts";
import { creationLock, VaultMigration } from "../vault-migration.ts";
import { OnePasswordVault, onePasswordPlugin, TestOnePassword } from "./one-password.ts";
import { secretsServer } from "./secrets-world.ts";

it("does not route the built-in vault to another plugin's contribution", async () => {
	const wrongPlugin = plugin("a-test-vault-backend");
	const key = randomBytes(32);
	let calls = 0;
	const wrong = defineFacet((host) =>
		// Even a matching declared namespace does not make this the kind's owning plugin.
		contribute(host, secretsPlugin.id("test-foreign-backend"), (self) => {
			self.contribute(VaultBackends, {
				kind: FileVaultKind.name,
				provisionKey: async () => {
					calls++;
					return createHash("sha256").update(key).digest("hex");
				},
				loadKey: async () => {
					calls++;
					return Uint8Array.from(key);
				},
			});
		}),
	);
	const server = await secretsServer([{ name: wrongPlugin.name, facet: wrong }]);
	try {
		const one = await server.host.get(OneThing, { kind: FileVaultKind.name }, context);
		const vault = one.thing.value;
		assert.ok(vault);
		const secrets = await server.host.get(Secrets, {}, context);
		const thing = await server.thing();
		const value = Uint8Array.of(1, 2);
		const token = await secrets.put({ thing, value }, context);
		assert.ok(await withSecret(secrets, { thing, token }, (bytes) => timingSafeEqual(bytes, value), context));
		assert.equal(calls, 0, "a foreign contribution handled built-in key operations");
		assert.ok((await stat(fileVaultKeyPath(dirname(server.w.path), vault))).isFile());
	} finally {
		await server.close();
		key.fill(0);
	}
});

it("migrates through an independent 1Password-style backend, without replacing registered or retired keys", async () => {
	const account = new TestOnePassword();
	let server = await secretsServer([{ name: onePasswordPlugin.name, facet: account.facet }]);
	try {
		const { person } = await machineOwner(server, context);
		const builtIn = await server.host.get(OneThing, { kind: FileVaultKind.name }, context);
		const source = builtIn.thing.value;
		assert.ok(source);
		assert.equal(account.provisions, 0, "installing a backend must not provision a key");
		const thing = await server.thing();
		const value = Uint8Array.of(11, 22, 33);
		let secrets = await server.host.get(Secrets, {}, context);
		let migration = await server.host.get(VaultMigration, {}, context);
		const prepareExternal = () =>
			migration.prepare({ kind: OnePasswordVault.name, person, name: "External vault", input: {} }, context);
		const prepareFile = () =>
			migration.prepare({ kind: FileVaultKind.name, person, name: "File vault", input: {} }, context);
		const saved = { thing, token: await secrets.put({ thing, value }, context) };
		const checkSaved = async (record: typeof saved) =>
			assert.ok(await withSecret(secrets, record, (bytes) => timingSafeEqual(bytes, value), context));

		account.available = false;
		await assert.rejects(prepareExternal(), { code: "pi.secrets.vault-failed" });
		await checkSaved(saved);
		const { primaryVault, activeMigration } = await migration.status({}, context);
		assert.equal(primaryVault?.vault, source);
		assert.ok(primaryVault && activeMigration && "target" in activeMigration);
		const target = activeMigration.target.vault;
		assert.equal(activeMigration.target.fingerprint, null);
		await assert.rejects(prepareFile(), { code: "pi.secrets.vault-failed" });
		assert.equal(account.items.size, 0);
		account.available = true;
		const sourceKey = await new FileVaults(() => dirname(server.w.path)).loadKey(
			source,
			primaryVault.fingerprint,
			context,
		);
		// A destination that already contains the source key is not an independent custodian.
		account.items.set(target, sourceKey);
		try {
			await assert.rejects(prepareExternal(), { code: "pi.secrets.vault-failed" });
		} finally {
			account.items.delete(target);
			sourceKey.fill(0);
		}
		const prepared = await prepareExternal();
		assert.ok(prepared.activeMigration && "target" in prepared.activeMigration);
		assert.equal(prepared.activeMigration.target.vault, target);
		const originalKey = account.items.get(target);
		assert.ok(originalKey);
		const beforeRetry = account.provisions;
		account.items.delete(target);
		try {
			await assert.rejects(prepareExternal(), { code: "pi.secrets.key-missing" });
			assert.equal(account.provisions, beforeRetry);
			assert.deepEqual(await migration.status({}, context), prepared);
		} finally {
			account.items.set(target, originalKey);
		}
		const lock = creationLock(dirname(server.w.path));
		const locked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const hold = navigator.locks.request(lock, async () => {
			locked.resolve();
			await release.promise;
		});
		await locked.promise;
		const switching = migration.switchVault({}, context);
		const refused = assert.rejects(
			switching,
			{ code: "pi.secrets.vault-failed" },
			"cutover published with no backend",
		);
		try {
			await eventually(
				async () => (await navigator.locks.query()).pending?.some(({ name }) => name === lock),
				Boolean,
			);
			await server.w.reload(
				onePasswordPlugin.name,
				context,
				defineFacet(() => {}),
			);
		} finally {
			release.resolve();
			await hold;
			await refused;
		}
		assert.deepEqual(await migration.status({}, context), prepared);
		await server.w.reload(onePasswordPlugin.name, context, account.facet);
		const switched = await migration.switchVault({}, context);
		assert.equal(switched.primaryVault?.vault, target);
		await assert.rejects(prepareFile(), { code: "pi.secrets.vault-failed" });
		assert.deepEqual(await prepareExternal(), switched);
		account.items.delete(target);
		try {
			await assert.rejects(prepareExternal(), { code: "pi.secrets.key-missing" });
			assert.equal(account.provisions, beforeRetry);
			assert.deepEqual(await migration.status({}, context), switched);
		} finally {
			account.items.set(target, originalKey);
		}
		assert.equal(account.items.size, 1);
		const fresh = { thing, token: await secrets.put({ thing, value }, context) };
		const provisionCount = account.provisions;
		assert.equal(
			(await (await server.host.get(EncryptedValueStore, {}, context)).read(fresh, context))?.vault,
			target,
		);
		await checkSaved(saved);
		await checkSaved(fresh);

		// Unloading the destination doesn't change its selection or prevent reading source ciphertext.
		await server.w.reload(
			onePasswordPlugin.name,
			context,
			defineFacet(() => {}),
		);
		await assert.rejects(
			server.things.remove({ workspace: server.pi, thing: target }, context),
			/fixed in its workspace/,
		);
		await checkSaved(saved);
		await assert.rejects(secrets.get(fresh, context), { code: "pi.secrets.vault-failed" });
		await assert.rejects(secrets.put({ thing, value }, context), { code: "pi.secrets.vault-failed" });
		await assert.rejects(migration.finish({}, context), { code: "pi.secrets.vault-failed" });
		assert.deepEqual(await migration.status({}, context), switched);
		assert.equal(account.provisions, provisionCount);
		await server.w.reload(onePasswordPlugin.name, context, account.facet);
		await migration.finish({}, context);
		const completed = await migration.status({}, context);
		assert.equal(completed.activeMigration, null);
		const sourcePath = fileVaultKeyPath(dirname(server.w.path), source);
		await rename(sourcePath, `${sourcePath}.retained`);
		await checkSaved(saved);
		await checkSaved(fresh);
		await assert.rejects(stat(fileVaultKeyPath(dirname(server.w.path), target)), { code: "ENOENT" });

		server = await server.restart();
		secrets = await server.host.get(Secrets, {}, context);
		migration = await server.host.get(VaultMigration, {}, context);
		assert.deepEqual(await migration.status({}, context), completed);
		await checkSaved(saved);
		// A backend's unreadable key is not an unreadable saved credential.
		account.readFailure = new PluginError("pi.secrets.item-unreadable", "test external key item unreadable");
		await assert.rejects(secrets.get(saved, context), {
			code: "pi.secrets.vault-failed",
			message: "Secret vault failed",
		});
		account.readFailure = undefined;
		const original = account.items.get(target);
		assert.ok(original);
		const wrong = randomBytes(32);
		try {
			account.items.set(target, wrong);
			await assert.rejects(secrets.get(saved, context), { code: "pi.secrets.key-missing" });
			await assert.rejects(secrets.replace({ ...saved, value }, context), { code: "pi.secrets.key-missing" });
			await assert.rejects(secrets.put({ thing, value }, context), { code: "pi.secrets.key-missing" });
		} finally {
			wrong.fill(0);
			account.items.set(target, original);
		}
		assert.equal(account.provisions, provisionCount);
		await checkSaved(saved);
		const file = await prepareFile();
		assert.ok(file.activeMigration && "target" in file.activeMigration);
		assert.notEqual(file.activeMigration.target.vault, source);
		await assert.rejects(stat(sourcePath), { code: "ENOENT" }, "retired file key was recreated");
		await migration.switchVault({}, context);
		await migration.finish({}, context);
		await checkSaved(saved);
		await checkSaved(fresh);

		// Returning to the same kind makes a new Thing and does not touch the earlier key needed by backups.
		const cancelled = await prepareExternal();
		assert.ok(cancelled.activeMigration && "target" in cancelled.activeMigration);
		const cancelledVault = cancelled.activeMigration.target.vault;
		assert.notEqual(cancelledVault, target);
		const cancelledKey = account.items.get(cancelledVault);
		assert.ok(cancelledKey);
		await migration.cancel({}, context);
		const next = await prepareExternal();
		assert.ok(next.activeMigration && "target" in next.activeMigration);
		const second = next.activeMigration.target.vault;
		assert.notEqual(second, target);
		assert.notEqual(second, cancelledVault);
		await migration.switchVault({}, context);
		await migration.finish({}, context);
		await checkSaved(saved);
		await checkSaved(fresh);
		assert.equal(account.provisions, provisionCount + 2);
		assert.equal(account.items.size, 3);
		assert.equal(account.items.get(target), original);
		assert.equal(account.items.get(cancelledVault), cancelledKey);
		for (const vault of [target, cancelledVault]) {
			await assert.rejects(
				server.things.remove({ workspace: server.pi, thing: vault }, context),
				/fixed in its workspace/,
			);
		}
		assert.ok(account.delivered.length > 0 && account.delivered.every((key) => key.every((byte) => byte === 0)));
	} finally {
		await server.close();
		for (const key of account.items.values()) key.fill(0);
	}
});
