// The secrets plugin's server facet: server-only value operations, VaultV1's owner and the built-in file vault's key custody.

import { randomUUID } from "node:crypto";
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
	hashToken,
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
import { EncryptedValueStore, serveEncryptedValueStore } from "./encrypted-value-store.ts";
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
type BoundValue = {
	readonly tokenHash: string;
	readonly thing: ThingId;
	readonly vault: ThingId;
	readonly reference: string;
};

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
		return {
			provision: async ({ vault }) => {
				await provisionFileVaultKey(runtime.value.dataDir, vault);
				return null;
			},
		};
	});
	host.serve(ThingSecrets, (_params, self) => {
		const records = self.get(SecretRecords, {});
		const values = self.get(EncryptedValueStore, {});
		return {
			secrets: records.secrets,
			beginWrites: (args, ctx) => records.beginWrites(args, ctx),
			checkOwner: (args, ctx) => records.checkOwner(args, ctx),
			reserve: (args, ctx) => records.reserve(args, ctx),
			commit: (args, ctx) => records.commit(args, ctx),
			claimPending: (args, ctx) => records.claimPending(args, ctx),
			settlePending: (args, ctx) => records.settlePending(args, ctx),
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
			const writer = randomUUID();
			self.open(
				(ctx) => activateWrites(things, values, writer, ctx),
				() => {},
			);
			return {
				put: ({ thing, value }, context) =>
					put(things, values, custodian, () => fileVault.thing.value, writer, thing, value, context),
				get: async ({ thing, token }, context) => {
					const binding = await requiredBinding(things, thing, token, context);
					const row = await requiredRow(values, binding, context);
					const value = await vaultCall(async () => {
						const key = await custodian.keyByReference(binding.vault, row.keyReference, context);
						return withKey(key, (bytes) => {
							context.abortSignal?.throwIfAborted();
							return decrypt(row, bytes);
						});
					});
					return { value, revision: row.revision };
				},
				replace: async ({ thing, token, value, expectedRevision }, context) => {
					const binding = await requiredBinding(things, thing, token, context);
					const before = await requiredRow(values, binding, context);
					if (expectedRevision !== undefined && before.revision !== expectedRevision) {
						throw secretError("changed");
					}
					const revision = randomUUID();
					const row = await encryptForVault(custodian, { ...valueBinding(binding), revision }, value, context);
					await values.replace({ row, expectedRevision }, context);
					return revision;
				},
				remove: async ({ thing, token }, context) => {
					const binding = await bindingByHash(things, thing, hashToken(token), context);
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
	writer: string,
	thing: ThingId,
	value: Uint8Array,
	context: Context,
): Promise<{ token: string; revision: string }> {
	for (let attempt = 0; attempt < PUT_ATTEMPTS; attempt++) {
		await things.checkOwner({ thing }, context);
		const vault = fileVault();
		if (vault === "") throw secretError("vault_failed");
		const token = newToken();
		const tokenHash = hashToken(token);
		const reference = randomUUID();
		const revision = randomUUID();
		const pending = { writer, reference, tokenHash, thing, vault, revision };
		const cancel = () => things.cancelPending(pending, BACKGROUND_CONTEXT);
		let reserved: Awaited<ReturnType<typeof things.reserve>>;
		try {
			reserved = await things.reserve(pending, context);
		} catch (error) {
			// Cancellation may hide a committed reservation; exact cancellation cannot remove another writer's row.
			await cancel().catch(() => {});
			throw error;
		}
		if (reserved.kind !== "reserved") {
			await cancel().catch(() => {});
			if (reserved.kind === "collision") continue;
			throw secretError("vault_failed");
		}
		const discard = () => values.discard({ reference, revision }, BACKGROUND_CONTEXT);
		const abandon = async () => {
			await discard().catch(() => {});
			await cancel().catch(() => {});
		};
		let row: Awaited<ReturnType<typeof encryptForVault>>;
		try {
			row = await encryptForVault(custodian, { reference, tokenHash, thing, vault, revision }, value, context);
		} catch (error) {
			await abandon();
			throw error;
		}
		try {
			const inserted = await values.insert({ writer, row }, context);
			if (inserted.kind !== "inserted") {
				await cancel().catch(() => {});
				if (inserted.kind === "collision") continue;
				throw secretError("vault_failed");
			}
		} catch (error) {
			// Cancellation may hide a committed insert. The revision guard cannot delete a colliding winner.
			await abandon();
			throw error;
		}
		try {
			const result = await things.commit(pending, context);
			if (result.kind === "committed") return { token, revision };
		} catch (error) {
			// A cancelled delivery may hide a commit. Keep ciphertext if the read-behind itself is inconclusive.
			try {
				if (!(await things.isBound({ thing, tokenHash, reference, vault }, BACKGROUND_CONTEXT))) await abandon();
			} catch {
				// Startup recovery resolves the ambiguous pending or unreferenced row without risking committed ciphertext.
			}
			throw error;
		}
		await abandon();
	}
	throw secretError("vault_failed");
}

/** Fences older writers, then removes every pending write before this Secrets object goes live. */
async function activateWrites(
	things: ThingSecretStore,
	values: ValueStore,
	writer: string,
	context: Context,
): Promise<void> {
	// Fence ciphertext insertion first: an older object cannot write after recovery finds no row to discard.
	await values.beginWrites({ writer }, context);
	await things.beginWrites({ writer }, context);
	for (;;) {
		const pending = await things.claimPending({ writer }, context);
		if (pending === null) break;
		await values.discard({ reference: pending.reference, revision: pending.revision }, context);
		await things.settlePending(pending, context);
	}
	let after: string | undefined;
	for (;;) {
		const page = await values.rows.all.page({}, RECOVERY_PAGE, context, after === undefined ? {} : { after });
		for (const row of page.items) {
			if (!(await things.isBound(valueBinding(row), context))) {
				await values.discard({ reference: row.reference, revision: row.revision }, context);
			}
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
	const binding = await bindingByHash(things, thing, hashToken(token), context);
	if (binding === undefined) throw secretError("access_denied");
	return binding;
}

/** Reads only the encrypted value associated with the Things row. */
async function requiredRow(values: ValueStore, binding: BoundValue, context: Context) {
	const row = await values.read(valueBinding(binding), context).catch(() => {
		throw secretError("access_denied");
	});
	if (row === null) throw secretError("item_missing");
	// Persisted encrypted values are a storage trust boundary; same-host result schemas are not validated.
	if (!validOpaqueId(row.keyReference) || !validOpaqueId(row.revision)) throw secretError("access_denied");
	return row;
}

/** Obtains an owned active key copy and encrypts without passing value bytes to the custodian. */
async function encryptForVault(
	custodian: FileVaultCustodian,
	binding: Omit<ValueBinding, "keyReference">,
	value: Uint8Array,
	context: Context,
) {
	return vaultCall(async () => {
		const { keyReference, value: key } = await custodian.activeKey(binding.vault, context);
		return withKey(key, (bytes) => {
			context.abortSignal?.throwIfAborted();
			const row = { ...binding, keyReference };
			return { ...row, ...encrypt(row, value, bytes) };
		});
	});
}

/** Replaces custody diagnostics before they can cross the public Secrets API. */
async function vaultCall<T>(call: () => Promise<T>): Promise<T> {
	try {
		return await call();
	} catch (error) {
		throw sanitizeVaultError(error);
	}
}

/** Validates a custodian key copy and clears it after both success and failure. */
function withKey<T>(key: Uint8Array, use: (bytes: Uint8Array) => T): T {
	try {
		if (key.byteLength !== SECRET_KEY_BYTES) throw secretError("vault_failed");
		return use(key);
	} finally {
		Uint8Array.prototype.fill.call(key, 0);
	}
}

/** Bounds identifiers read from storage before they reach custody or the public Secrets result. */
function validOpaqueId(value: unknown): value is string {
	return typeof value === "string" && value.length > 0 && value.length <= 200;
}

/** One Thing's secret row by the hash of its opaque token. */
async function bindingByHash(things: ThingSecretStore, thing: ThingId, tokenHash: string, context: Context) {
	return (await things.secrets.one.page({ tokenHash, thing }, 1, context)).items[0];
}

/** The encrypted-value store and Things record share these exact association fields. */
function valueBinding({ tokenHash, thing, vault, reference }: BoundValue) {
	return { tokenHash, thing, vault, reference };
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
	await values.remove(valueBinding(binding), context);
	await things.remove({ tokenHash: binding.tokenHash, thing: binding.thing }, context);
}
