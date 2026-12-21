// The macOS custodian's contract and migration through Settings, using temporary Keychains.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, keyedEntries, until } from "@earendil-works/pi-roam/v1";
import { RestoreCarryOvers } from "@earendil-works/pi-roam/v1/server/backup";
import { ids, owner, vaultBackendCases } from "@earendil-works/pi-roam/v1/testing";
import { Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind, VaultRecovery } from "../contract.ts";
import { MacKeychainKind } from "../keychain-kind.ts";
import { macKeychainBackend } from "../macos-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { serveSecrets } from "../server.ts";
import { secretError } from "../vault-backends.ts";
import { VaultMigration } from "../vault-migration.ts";
import { VaultSettings } from "../vault-settings.ts";
import { temporaryKeychain } from "./keychain-fixture.ts";
import { secretsServer } from "./secrets-world.ts";

const CarryOvers = defineFacet((host) => {
	host.serve(RestoreCarryOvers, {
		compose: (table, { report }) =>
			keyedEntries(table, (entries) => Object.fromEntries(entries.map((entry) => [entry.name, entry])), report),
	});
});

describe("macOS Keychain custody", { skip: process.platform !== "darwin" }, () => {
	vaultBackendCases("the Keychain vault", async (t) => ({
		backend: macKeychainBackend(await temporaryKeychain(t)),
		vaults: [ids.thing("keychain-first"), ids.thing("keychain-second")],
	}));

	it("concurrent provisions return the same stored fingerprint", async (t) => {
		const backend = macKeychainBackend(await temporaryKeychain(t));
		const vault = ids.thing("keychain-race");
		const fingerprints = await Promise.all(Array.from({ length: 4 }, () => backend.provisionKey(vault, context)));
		assert.equal(new Set(fingerprints).size, 1);
	});

	it("moves a saved secret to Keychain, reopens it after restart, then moves it back to a new file key", async (t) => {
		const backend = macKeychainBackend(await temporaryKeychain(t));
		let server = await secretsServer(
			[],
			defineFacet((host) => serveSecrets(host, backend)),
		);
		try {
			const principal = await owner(server, context);
			const thing = await server.thing();
			const secrets = await server.host.get(Secrets, {}, context);
			const token = await secrets.put({ thing, value: Uint8Array.of(42) }, context);
			const sealed = await secrets.seal({ value: Uint8Array.of(7) }, context);
			await server.host.root(
				async (ctx) => {
					const settings = await ctx.get(VaultSettings, {});
					const before = await until(settings.status, (now) => now?.at.kind === "idle", ctx);
					assert.ok(before);
					assert.equal(before.primaryKind, FileVaultKind.name);
					assert.ok(
						settings.backends.value.some(({ kind, selectable }) => kind === MacKeychainKind.name && selectable),
					);
					assert.deepEqual(
						await settings.change(
							{ at: before.at, action: { kind: "start", destination: MacKeychainKind.name } },
							ctx,
						),
						{
							destination: MacKeychainKind.name,
							rotated: false,
							recoveryKey: null,
						},
					);
					await assert.rejects((await ctx.get(VaultRecovery, {})).recoveryKey({}, ctx), {
						code: "pi.secrets.no-recovery-key",
					});
				},
				context,
				{ principal },
			);

			server = await server.restart();
			const reopened = await server.host.get(Secrets, {}, context);
			await withSecret(reopened, { thing, token }, (value) => assert.equal(value[0], 42), context);
			const keychainSealed = await reopened.seal({ value: Uint8Array.of(8) }, context);
			await server.host.root(
				async (ctx) => {
					const settings = await ctx.get(VaultSettings, {});
					const before = await until(settings.status, (now) => now?.at.kind === "idle", ctx);
					assert.ok(before);
					assert.equal(before.primaryKind, MacKeychainKind.name);
					const result = await settings.change(
						{ at: before.at, action: { kind: "start", destination: FileVaultKind.name } },
						ctx,
					);
					assert.equal(result?.destination, FileVaultKind.name);
					assert.ok(result.recoveryKey);
				},
				context,
				{ principal },
			);
			await withSecret(reopened, { thing, token }, (value) => assert.equal(value[0], 42), context);
			// Neither older key is retired by migration.
			assert.deepEqual([...(await reopened.unseal({ sealed }, context))], [7]);
			assert.deepEqual([...(await reopened.unseal({ sealed: keychainSealed }, context))], [8]);
		} finally {
			await server.close();
		}
	});

	for (const migrating of [false, true]) {
		it(`preserves an unreadable Keychain ${migrating ? "source" : "primary"} on macOS and adopts the file vault without Keychain`, async (t) => {
			const backend = macKeychainBackend(await temporaryKeychain(t));
			let supported = true;
			let readable = true;
			const custodian = {
				...backend,
				loadKey: (...args: Parameters<typeof backend.loadKey>) => {
					if (!readable) throw secretError("key-missing");
					return backend.loadKey(...args);
				},
			};
			const facet = defineFacet((host) => serveSecrets(host, supported ? custodian : undefined));
			let server = await secretsServer([{ name: "carry-over-test", facet: CarryOvers }], facet);
			try {
				const carryOver = async () => {
					const registry = await server.host.registry(RestoreCarryOvers, context);
					const carry = registry.value.get(secretsPlugin.id("vault"));
					assert.ok(carry);
					return carry.value;
				};
				const { person } = await owner(server, context);
				const secrets = await server.host.get(Secrets, {}, context);
				const migration = await server.host.get(VaultMigration, {}, context);
				const carried = await server.host.root((ctx) => carryOver().then((carry) => carry.exported(ctx)), context);
				assert.ok(carried);
				await migration.prepare({ kind: MacKeychainKind.name, person, name: "Keychain", input: {} }, context);
				await migration.switchVault({}, context);
				await migration.finish({}, context);
				await assert.rejects(
					server.host.root((ctx) => carryOver().then((carry) => carry.exported(ctx)), context),
					{
						code: "pi.secrets.restore-needs-file-vault",
					},
				);
				const thing = await server.thing();
				const token = await secrets.put({ thing, value: Uint8Array.of(42) }, context);
				if (migrating) {
					await migration.prepare(
						{ kind: FileVaultKind.name, person, name: "New file vault", input: {} },
						context,
					);
					await migration.switchVault({}, context);
				}
				const apply = () =>
					server.host.root((ctx) => carryOver().then((carry) => carry.apply(carried, ctx)), context);
				const before = await migration.status({}, context);
				readable = false;
				await assert.rejects(apply(), { code: "pi.secrets.key-missing" });
				assert.deepEqual(await migration.status({}, context), before);
				readable = true;
				await withSecret(
					await server.host.get(Secrets, {}, context),
					{ thing, token },
					(value) => assert.equal(value[0], 42),
					context,
				);
				supported = false;
				server = await server.restart();
				await apply();
				const after = await (await server.host.get(VaultMigration, {}, context)).status({}, context);
				assert.equal(after.activeMigration, null);
				assert.notEqual(after.primaryVault?.vault, before.primaryVault?.vault);
				await assert.rejects((await server.host.get(Secrets, {}, context)).get({ thing, token }, context), {
					code: "pi.secrets.item-missing",
				});
			} finally {
				await server.close();
			}
		});
	}
});
