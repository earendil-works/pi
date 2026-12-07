// The secrets plugin's server facet: server-only value operations, VaultV1's owner and the built-in file vault's key custody.

import {
	BACKGROUND_CONTEXT,
	type Context,
	defineFacet,
	method,
	obj,
	type Reference,
	ThingId,
} from "@earendil-works/p4/v1";
import {
	newToken,
	OneThing,
	SecretRecords,
	Secrets,
	ServerRuntime,
	ThingSecrets,
	thingInterface,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { FileVaultKind, VaultV1 } from "./contract.ts";
import { EncryptedValueStore, serveEncryptedValueStore, type VaultKey } from "./encrypted-value-store.ts";
import { FileVaultCustodian, provisionFileVaultKey } from "./file-vault.ts";
import { secretsPlugin } from "./plugin.ts";
import { decrypt, encrypt, type ValueBinding } from "./secret-encryption.ts";
import { SECRET_KEY_BYTES, sanitizeVaultError, secretError } from "./vault-backends.ts";

const PUT_ATTEMPTS = 4;
const CLEANUP_PAGE = 50;
const RECOVERY_PAGE = 50;

type ThingSecretStore = Reference<typeof ThingSecrets>;
type SecretRecordStore = Pick<Reference<typeof SecretRecords>, "secrets" | "remove">;
type ValueStore = Reference<typeof EncryptedValueStore>;
type BoundValue = Pick<ValueBinding, "token" | "thing">;

const FileVaultProvisioner = secretsPlugin.local("file-provisioner", {
	version: 1,
	params: {},
	members: { provision: method(obj({ vault: ThingId })) },
});

export default defineFacet((host) => {
	serveEncryptedValueStore(host);
	thingInterface(host, VaultV1);
	thingServer(host, FileVaultKind, {
		implement: () => ({}),
		making: async ({ thing }, ctx) => {
			await (await ctx.get(FileVaultProvisioner, {})).provision({ vault: thing }, ctx);
		},
	});
	host.serve(FileVaultProvisioner, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const values = self.get(EncryptedValueStore, {});
		const custodian = new FileVaultCustodian(() => runtime.value.dataDir);
		return {
			provision: async ({ vault }, context) => {
				const active = await values.custody({}, context);
				if (active !== null) {
					// Publication can survive an interrupted Thing make. Keep its exact key when seeding retries.
					(await custodian.loadKey(active.vault, active.fingerprint, context)).fill(0);
					return null;
				}
				const fingerprint = await provisionFileVaultKey(runtime.value.dataDir, vault);
				return values.registerKey({ vault, fingerprint }, context);
			},
		};
	});
	host.serve(ThingSecrets, (_params, self) => {
		const records = self.get(SecretRecords, {});
		const values = self.get(EncryptedValueStore, {});
		return {
			secrets: records.secrets,
			checkOwner: (args, ctx) => records.checkOwner(args, ctx),
			reserve: (args, ctx) => records.reserve(args, ctx),
			commit: (args, ctx) => records.commit(args, ctx),
			pending: (args, ctx) => records.pending(args, ctx),
			cancelPending: (args, ctx) => records.cancelPending(args, ctx),
			isBound: (args, ctx) => records.isBound(args, ctx),
			remove: (args, ctx) => records.remove(args, ctx),
			retire: async ({ thing }, ctx) => {
				await retireThingSecrets(records, values, thing, ctx);
				return null;
			},
		};
	});
	host.serve(
		Secrets,
		(_params, self) => {
			const things = self.get(ThingSecrets, {});
			const values = self.get(EncryptedValueStore, {});
			const runtime = self.registry(ServerRuntime);
			const custodian = new FileVaultCustodian(() => runtime.value.dataDir);
			const fileVault = self.get(OneThing, { kind: FileVaultKind.name });
			self.open(
				(ctx) => recoverWrites(things, values, ctx),
				() => {},
			);
			return {
				put: ({ thing, value }, context) =>
					put(things, values, custodian, () => fileVault.thing.value, thing, value, context),
				get: async ({ thing, token }, context) => {
					const binding = await requiredBinding(things, thing, token, context);
					const { row, vault } = await requiredRow(values, binding, context);
					return withVaultKey(custodian, vault, context, (key) => decrypt(row, key));
				},
				replace: async ({ thing, token, value }, context) => {
					const binding = await requiredBinding(things, thing, token, context);
					const { vault } = await requiredRow(values, binding, context);
					const row = await encryptForVault(custodian, binding, vault, value, context);
					return values.replace({ row }, context);
				},
				remove: async ({ thing, token }, context) => {
					const binding = await bindingFor(things, thing, token, context);
					if (binding !== undefined) await removeValue(things, values, binding, context);
					return null;
				},
			};
		},
		{ untraced: true },
	);
});

/** Ciphertext may outlive a failed put, but a Things row never points at a not-yet-written encrypted value. */
async function put(
	things: ThingSecretStore,
	values: ValueStore,
	custodian: FileVaultCustodian,
	fileVault: () => ThingId,
	thing: ThingId,
	value: Uint8Array,
	context: Context,
): Promise<string> {
	for (let attempt = 0; attempt < PUT_ATTEMPTS; attempt++) {
		await things.checkOwner({ thing }, context);
		if (fileVault() === "") throw secretError("vault-failed");
		const vault = await requiredVault(values, context);
		const token = newToken();
		const pending = { token, thing };
		// If reserve's reply is lost, leave any reservation for startup rather than cancel a colliding put.
		const reserved = await things.reserve(pending, context);
		if (reserved.kind !== "reserved") {
			if (reserved.kind === "collision") continue;
			throw secretError("vault-failed");
		}
		const cancel = () => things.cancelPending(pending, BACKGROUND_CONTEXT);
		const discard = () => values.discard(pending, BACKGROUND_CONTEXT);
		const abandon = async () => {
			await discard().catch(() => {});
			await cancel().catch(() => {});
		};
		let row: Awaited<ReturnType<typeof encryptForVault>>;
		try {
			row = await encryptForVault(custodian, pending, vault, value, context);
		} catch (error) {
			await cancel().catch(() => {});
			throw error;
		}
		let inserted: Awaited<ReturnType<typeof values.insert>>;
		try {
			inserted = await values.insert({ row }, context);
		} catch (error) {
			// Cancellation may hide a committed insert. The association guard cannot delete a different secret.
			await abandon();
			throw error;
		}
		if (inserted.kind === "collision") {
			await cancel().catch(() => {});
			continue;
		}
		try {
			const result = await things.commit(pending, context);
			if (result.kind === "committed") return token;
		} catch (error) {
			// A cancelled delivery may hide a commit. Keep ciphertext if the read-behind itself is inconclusive.
			try {
				if (!(await things.isBound(pending, BACKGROUND_CONTEXT))) await abandon();
			} catch {
				// Startup recovery resolves the ambiguous pending or unreferenced row without risking committed ciphertext.
			}
			throw error;
		}
		await abandon();
	}
	throw secretError("vault-failed");
}

/** Removes abandoned writes before going live; Chord has sealed any previous Secrets attempt. */
async function recoverWrites(things: ThingSecretStore, values: ValueStore, context: Context): Promise<void> {
	for (;;) {
		const pending = await things.pending({}, context);
		if (pending === null) break;
		await values.discard(pending, context);
		await things.cancelPending(pending, context);
	}
	let after: string | undefined;
	for (;;) {
		const page = await values.rows.all.page({}, RECOVERY_PAGE, context, after === undefined ? {} : { after });
		for (const { token, thing } of page.items) {
			const binding = { token, thing };
			if (!(await things.isBound(binding, context))) await values.discard(binding, context);
		}
		if (page.next === undefined) return;
		after = page.next;
	}
}

/** Finds the Things row only when `token` belongs to `thing`; otherwise fails before any vault key lookup. */
async function requiredBinding(
	things: ThingSecretStore,
	thing: ThingId,
	token: string,
	context: Context,
): Promise<BoundValue> {
	const binding = await bindingFor(things, thing, token, context);
	if (binding === undefined) throw secretError("access-denied");
	return binding;
}

/** Reads only the owner's encrypted value in the registered active vault. */
async function requiredRow(values: ValueStore, binding: BoundValue, context: Context) {
	const row = await values.read(binding, context).catch(() => {
		throw secretError("access-denied");
	});
	if (row === null) throw secretError("item-missing");
	const vault = await requiredVault(values, context);
	if (row.vault !== vault.vault) throw secretError("access-denied");
	return { row, vault };
}

/** Requires a published vault; a missing registration never triggers provisioning. */
async function requiredVault(values: ValueStore, context: Context): Promise<VaultKey> {
	const vault = await values.custody({}, context).catch((error: unknown) => {
		throw sanitizeVaultError(error);
	});
	if (vault === null) throw secretError("key-missing");
	return vault;
}

/** Encrypts without passing value bytes to the key custodian. */
function encryptForVault(
	custodian: FileVaultCustodian,
	binding: BoundValue,
	vault: VaultKey,
	value: Uint8Array,
	context: Context,
) {
	const row = { ...binding, vault: vault.vault };
	return withVaultKey(custodian, vault, context, (key) => ({
		...row,
		...encrypt(row, value, key),
	}));
}

/** Uses the vault's registered key for both reads and writes, then clears the owned copy. */
async function withVaultKey<T>(
	custodian: FileVaultCustodian,
	vault: VaultKey,
	context: Context,
	use: (key: Uint8Array) => T,
): Promise<T> {
	let key: Uint8Array | undefined;
	try {
		key = await custodian.loadKey(vault.vault, vault.fingerprint, context);
		if (key.byteLength !== SECRET_KEY_BYTES) throw secretError("vault-failed");
		context.abortSignal?.throwIfAborted();
		return use(key);
	} catch (error) {
		throw sanitizeVaultError(error);
	} finally {
		if (key !== undefined) Uint8Array.prototype.fill.call(key, 0);
	}
}

/** One Thing's secret row by its opaque token. */
async function bindingFor(things: ThingSecretStore, thing: ThingId, token: string, context: Context) {
	return (await things.secrets.one.page({ token, thing }, 1, context)).items[0];
}

/** Retires all values controlled by a Thing after its kind's `deleted` hook, without using the key custodian. */
async function retireThingSecrets(
	things: SecretRecordStore,
	values: ValueStore,
	thing: ThingId,
	context: Context,
): Promise<void> {
	for (;;) {
		const page = await things.secrets.ofThing.page({ thing }, CLEANUP_PAGE, context);
		if (page.items.length === 0) return;
		for (const binding of page.items) await removeValue(things, values, binding, context);
	}
}

/** Deletes local ciphertext before releasing its Things row. Either deletion may already have happened. */
async function removeValue(
	things: SecretRecordStore,
	values: ValueStore,
	binding: BoundValue,
	context: Context,
): Promise<void> {
	await values.remove(binding, context);
	await things.remove({ token: binding.token, thing: binding.thing }, context);
}
