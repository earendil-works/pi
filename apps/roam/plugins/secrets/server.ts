// The secrets plugin's server facet: server-only value operations, VaultV1's owner, the built-in file vault's key custody,
// the vault's part of a restore's carry-over (`restore-carry-over.ts`), the owner's recovery key (`vault-recovery.ts`)
// and its check against a staged restore (`staged-recovery-key.ts`).

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	type Reference,
	ThingId,
} from "@earendil-works/pi-roam/v1";
import {
	newToken,
	OneThing,
	ServerRuntime,
	ThingCleanups,
	ThingRecords,
	thingInterface,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "./contract.server.ts";
import { FileVaultKind, VaultV1 } from "./contract.ts";
import { EncryptedValueStore, serveEncryptedValueStore } from "./encrypted-value-store.ts";
import { fileVaultBackend, fileVaultOf } from "./file-vault.ts";
import { MacKeychainKind } from "./keychain-kind.ts";
import { macKeychainBackend } from "./macos-vault.ts";
import { SECRETS_OWNER } from "./own.server.ts";
import { secretsPlugin } from "./plugin.ts";
import { serveVaultCarryOver, VaultCarryOver } from "./restore-carry-over.ts";
import {
	decrypt,
	encryptForVault,
	provisionVault,
	seal,
	unseal,
	type ValueBinding,
	withVaultKey,
} from "./secret-encryption.ts";
import { stageRecoveryKey } from "./staged-recovery-key.ts";
import {
	sanitizeVaultError,
	secretError,
	serveVaultBackends,
	type VaultBackend,
	type VaultBackendLookup,
	VaultBackends,
	vaultBackendByKind,
	vaultBackendLookup,
} from "./vault-backends.ts";
import { creationLock, serveVaultMigration } from "./vault-migration.ts";
import { serveVaultRecovery } from "./vault-recovery.ts";
import { keyFor, type RegisteredVault, usesVault } from "./vault-selection.ts";
import { serveVaultSettings } from "./vault-settings.server.ts";
import { VaultSettingsKind } from "./vault-settings.ts";

const PUT_ATTEMPTS = 4;
const CLEANUP_PAGE = 50;
const RECOVERY_PAGE = 50;

type SecretRecordStore = Reference<typeof ThingRecords>;
type ValueStore = Reference<typeof EncryptedValueStore>;
type BoundValue = Pick<ValueBinding, "token" | "thing">;

const FileVaultProvisioner = secretsPlugin.local("file-provisioner", {
	version: 1,
	params: {},
	members: { provision: method(obj({ vault: ThingId })) },
});

export default defineFacet((host) =>
	serveSecrets(host, process.platform === "darwin" ? macKeychainBackend() : undefined),
);

/** Serves Secrets and the custodians available on this server. */
export function serveSecrets(host: FacetHost<PiRoamPrincipal>, keychain: VaultBackend | undefined): void {
	// A deleted thing's secrets are retired with it, in the things store's retirement of the thing.
	contribute(host, secretsPlugin.id("cleanup"), (self) => {
		const things = self.get(ThingRecords, {});
		const values = self.get(EncryptedValueStore, {});
		self.contribute(ThingCleanups, {
			owner: SECRETS_OWNER,
			retire: (thing, ctx) => removeAllBut(things, values, thing, new Set(), ctx),
		});
	});
	serveEncryptedValueStore(host);
	serveVaultMigration(host);
	serveVaultBackends(host);
	serveVaultCarryOver(host, keychain !== undefined);
	serveVaultRecovery(host);
	serveVaultSettings(host);
	thingServer(host, VaultSettingsKind, { implement: () => ({}) });
	contribute(host, secretsPlugin.id("file-backend"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(
			VaultBackends,
			fileVaultBackend(() => runtime.value.dataDir),
		);
	});
	thingInterface(host, VaultV1);
	if (keychain !== undefined) {
		thingServer(host, MacKeychainKind, { implement: () => ({}) });
		contribute(host, secretsPlugin.id("keychain-backend"), (self) => self.contribute(VaultBackends, keychain));
	}
	thingServer(host, FileVaultKind, {
		implement: () => ({}),
		making: async ({ thing, by }, ctx) => {
			// Only the plugin-made seed vault provisions the initial key.
			if (by.kind === "plugin" && by.plugin === secretsPlugin.name) {
				await (await ctx.get(FileVaultProvisioner, {})).provision({ vault: thing }, ctx);
			}
		},
	});
	host.serve(FileVaultProvisioner, (_params, self) => {
		const values = self.get(EncryptedValueStore, {});
		const byKind = vaultBackendByKind(self);
		return {
			provision: async ({ vault }, context) => {
				// During initial making the seed's Things row does not yet exist, and migration cannot have begun.
				const backend = byKind(FileVaultKind.name);
				const { primaryVault: active } = await values.vaultSelection({}, context);
				if (active !== null) {
					// Publication can survive an interrupted Thing make. Keep its exact key when seeding retries.
					await withVaultKey(backend, active, context, () => {});
					return null;
				}
				const registered = await provisionVault(backend, vault, context);
				return values.registerKey(registered, context);
			},
		};
	});
	host.serve(
		Secrets,
		(_params, self) => {
			const things = self.get(ThingRecords, {});
			const values = self.get(EncryptedValueStore, {});
			const runtime = self.registry(ServerRuntime);
			const backends = vaultBackendLookup(self);
			const builtInVault = self.get(OneThing, { kind: FileVaultKind.name });
			const carryOver = self.get(VaultCarryOver, {});
			self.open(
				(ctx) => recoverWrites(things, values, ctx),
				() => {},
			);
			return {
				put: ({ thing, value }, context) =>
					put(
						things,
						values,
						backends,
						() => builtInVault.thing.value,
						runtime.value.dataDir,
						thing,
						value,
						context,
					),
				get: async ({ thing, token }, context) => {
					const binding = await requiredBinding(things, thing, token, context);
					const current = await requiredRow(values, binding, context);
					try {
						return await withVaultKey(
							backends.forKey(current.vault.vault, context),
							current.vault,
							context,
							(key) => decrypt(current.row, key),
						);
					} catch (error) {
						const next = await requiredRow(values, binding, context);
						if (next.row.vault === current.row.vault) throw error;
						return withVaultKey(backends.forKey(next.vault.vault, context), next.vault, context, (key) =>
							decrypt(next.row, key),
						);
					}
				},
				replace: async ({ thing, token, value }, context) => {
					const binding = await requiredBinding(things, thing, token, context);
					// Retry a concurrent cutover once, with the same bytes rather than another provider refresh.
					for (let attempt = 0; attempt < 2; attempt++) {
						const { active } = await requiredRow(values, binding, context);
						let row: Awaited<ReturnType<typeof encryptForVault>>;
						try {
							row = await encryptForVault(backends, binding, active, value, context);
						} catch (error) {
							if ((await requiredVault(values, context)).vault === active.vault) throw error;
							continue;
						}
						if (await values.replace({ row }, context)) return null;
					}
					throw secretError("vault-failed");
				},
				remove: async ({ thing, token }, context) => {
					const binding = await bindingFor(things, thing, token, context);
					if (binding !== undefined) await removeValue(things, values, binding, context);
					return null;
				},
				keepOnly: async ({ thing, tokens }, context) => {
					// Puts queued on the things store's line (a caller gone meanwhile) land first, so none outlives this.
					await things.pending({ owner: SECRETS_OWNER }, context);
					await removeAllBut(things, values, thing, new Set(tokens), context);
					return null;
				},
				seal: async ({ value }, context) => {
					const vault = await requiredVault(values, context);
					return withVaultKey(backends.forKey(vault.vault, context), vault, context, (key) => ({
						fingerprint: vault.fingerprint,
						...seal(vault.vault, value, key),
					}));
				},
				// The key the sealed value names, through the file vault's path for one no thing here records (the new
				// Pi's, once a restore replaced its store): only that exact key opens it.
				unseal: ({ sealed }, context) =>
					withVaultKey(backends.forKey(sealed.vault, context), sealed, context, (key) => unseal(sealed, key)),
				stageRecoveryKey: ({ staged, key }, context) =>
					stageRecoveryKey(
						staged,
						key,
						async () => {
							// The attempt the vault's record carries: exported at this restore's start.
							const attempt = await carryOver.attempt({}, context);
							if (attempt === null) throw secretError("vault-failed");
							return attempt;
						},
						fileVaultOf(backends.byKind(FileVaultKind.name)),
						context,
					),
				unstageRecoveryKey: async ({ vault }, context) => {
					// A vault this Pi uses or records is never one a failed restore wrote: the new Pi's own key stays.
					const used = usesVault(await values.vaultSelection({}, context), vault);
					if (used || (await backends.forVault(vault, context)) !== undefined) return null;
					await fileVaultOf(backends.byKind(FileVaultKind.name)).removeKey(vault, context);
					return null;
				},
			};
		},
		{ untraced: true },
	);
}

/** Ciphertext may outlive a failed put, but a Things row never points at a not-yet-written encrypted value. */
async function put(
	things: SecretRecordStore,
	values: ValueStore,
	backends: VaultBackendLookup,
	builtInVault: () => ThingId,
	dataDir: string,
	thing: ThingId,
	value: Uint8Array,
	context: Context,
): Promise<string> {
	for (let attempt = 0; attempt < PUT_ATTEMPTS; attempt++) {
		await things.checkThing({ thing }, context);
		if (builtInVault() === "") throw secretError("vault-failed");
		const vault = await requiredVault(values, context);
		const token = newToken();
		const pending = { token, thing };
		// Its record on the things store: the secrets plugin's own.
		const record = { owner: SECRETS_OWNER, ...pending };
		// If reserve's reply is lost, leave any reservation for startup rather than cancel a colliding put.
		const reserved = await things.reserve(record, context);
		if (reserved.kind !== "reserved") {
			if (reserved.kind === "collision") continue;
			throw secretError("vault-failed");
		}
		const cancel = () => things.cancelPending(record, BACKGROUND_CONTEXT);
		const discard = () => values.discard(pending, BACKGROUND_CONTEXT);
		const abandon = async () => {
			await discard().catch(() => {});
			await cancel().catch(() => {});
		};
		let row: Awaited<ReturnType<typeof encryptForVault>>;
		try {
			row = await encryptForVault(backends, pending, vault, value, context);
		} catch (error) {
			await cancel().catch(() => {});
			throw error;
		}
		// Cutover excludes insertion through promotion, not potentially slow key retrieval.
		const committed = await navigator.locks.request(
			creationLock(dataDir),
			{ mode: "shared", ifAvailable: true },
			async (lock) => {
				if (lock === null) {
					await cancel().catch(() => {});
					throw secretError("vault-failed");
				}
				let inserted: Awaited<ReturnType<typeof values.insert>>;
				try {
					inserted = await values.insert({ row }, context);
				} catch (error) {
					await abandon();
					throw error;
				}
				if (inserted.kind !== "inserted") {
					await cancel().catch(() => {});
					if (inserted.kind === "collision") return false;
					throw secretError("vault-failed");
				}
				try {
					const result = await things.commit(record, context);
					if (result.kind === "committed") return true;
				} catch (error) {
					// A cancelled delivery may hide a commit. Keep ciphertext if the read-behind itself is inconclusive.
					try {
						if (!(await things.isBound(record, BACKGROUND_CONTEXT))) await abandon();
					} catch {
						// Startup recovery resolves the ambiguous pending or unreferenced row.
					}
					throw error;
				}
				await abandon();
				return false;
			},
		);
		if (committed) return token;
	}
	throw secretError("vault-failed");
}

/** Removes abandoned writes before going live; Chord has sealed any previous Secrets attempt. */
async function recoverWrites(things: SecretRecordStore, values: ValueStore, context: Context): Promise<void> {
	for (;;) {
		const pending = await things.pending({ owner: SECRETS_OWNER }, context);
		if (pending === null) break;
		await values.discard({ token: pending.token, thing: pending.thing }, context);
		await things.cancelPending(pending, context);
	}
	let after: string | undefined;
	for (;;) {
		const page = await values.rows.all.page({}, RECOVERY_PAGE, context, after === undefined ? {} : { after });
		for (const { token, thing } of page.items) {
			const binding = { token, thing };
			if (!(await things.isBound({ owner: SECRETS_OWNER, ...binding }, context)))
				await values.discard(binding, context);
		}
		if (page.next === undefined) return;
		after = page.next;
	}
}

/** Finds the Things row only when `token` belongs to `thing`; otherwise fails before any vault key lookup. */
async function requiredBinding(
	things: SecretRecordStore,
	thing: ThingId,
	token: string,
	context: Context,
): Promise<BoundValue> {
	const binding = await bindingFor(things, thing, token, context);
	if (binding === undefined) throw secretError("access-denied");
	return binding;
}

/** Resolves a row against the current vault selection, allowing for completion between the two reads. */
async function requiredRow(values: ValueStore, binding: BoundValue, context: Context) {
	const read = async () => {
		const row = await values.read(binding, context).catch(() => {
			throw secretError("access-denied");
		});
		if (row === null) throw secretError("item-missing");
		return row;
	};
	let row = await read();
	const state = await values.vaultSelection({}, context).catch((error: unknown) => {
		throw sanitizeVaultError(error);
	});
	const { primaryVault, activeMigration } = state;
	if (primaryVault === null) throw secretError("key-missing");
	// A concurrent migration may have moved the row and dropped its old source mapping.
	if (
		row.vault !== primaryVault.vault &&
		(activeMigration === null || !("source" in activeMigration) || row.vault !== activeMigration.source.vault)
	)
		row = await read();
	return { row, vault: keyFor(state, row.vault), active: primaryVault };
}

/** Requires a published vault; a missing registration never triggers provisioning. */
async function requiredVault(values: ValueStore, context: Context): Promise<RegisteredVault> {
	const { primaryVault: vault } = await values.vaultSelection({}, context).catch((error: unknown) => {
		throw sanitizeVaultError(error);
	});
	if (vault === null) throw secretError("key-missing");
	return vault;
}

/** One Thing's secret row by its opaque token. */
async function bindingFor(
	things: SecretRecordStore,
	thing: ThingId,
	token: string,
	context: Context,
): Promise<BoundValue | undefined> {
	const record = (await things.records.one.page({ owner: SECRETS_OWNER, token, thing }, 1, context)).items[0];
	return record === undefined ? undefined : { token: record.token, thing: record.thing };
}

/**
 * Removes every value of `thing` but `kept`'s (empty: every one), without using the key custodian: a deleted thing's
 * retirement, and `keepOnly`.
 */
async function removeAllBut(
	things: SecretRecordStore,
	values: ValueStore,
	thing: ThingId,
	kept: ReadonlySet<string>,
	context: Context,
): Promise<void> {
	let after: string | undefined;
	do {
		const page = await things.records.ofThing.page(
			{ owner: SECRETS_OWNER, thing },
			CLEANUP_PAGE,
			context,
			after === undefined ? {} : { after },
		);
		for (const { token } of page.items)
			if (!kept.has(token)) await removeValue(things, values, { token, thing }, context);
		after = page.next;
	} while (after !== undefined);
}

/** Unbinds the secret first so startup recovery cleans up ciphertext if deletion is interrupted. */
async function removeValue(
	things: SecretRecordStore,
	values: ValueStore,
	binding: BoundValue,
	context: Context,
): Promise<void> {
	await things.remove({ owner: SECRETS_OWNER, token: binding.token, thing: binding.thing }, context);
	await values.remove(binding, context);
}
