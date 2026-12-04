// The secrets plugin's server facet: server-only value operations, VaultV1's owner and the built-in file vault's key custody.

import { randomUUID } from "node:crypto";
import {
	BACKGROUND_CONTEXT,
	type Context,
	defineFacet,
	local,
	method,
	obj,
	type Reference,
	str,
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
import { fileVaultBackend, provisionFileVaultKey } from "./file-vault.ts";
import { decrypt, encrypt, type ValueBinding } from "./secret-encryption.ts";
import {
	SECRET_KEY_BYTES,
	sanitizeVaultError,
	secretError,
	serveVaultBackends,
	type VaultBackend,
	type VaultBackendMap,
	VaultBackends,
} from "./vault-backends.ts";

const PUT_ATTEMPTS = 4;
const CLEANUP_PAGE = 50;

type ThingSecretStore = Reference<typeof ThingSecrets>;
type SecretRecordStore = Pick<Reference<typeof SecretRecords>, "secrets" | "remove">;
type ValueStore = Reference<typeof EncryptedValueStore>;
type BoundValue = {
	readonly tokenHash: string;
	readonly thing: string;
	readonly vault: string;
	readonly vaultKind: string;
	readonly reference: string;
};

const FileVaultProvisioner = local("secrets.file.provisioner", {
	version: 1,
	params: {},
	members: { provision: method(obj({ vault: str() })) },
});

export default defineFacet((host) => {
	serveVaultBackends(host);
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
		self.contribute(VaultBackends, [fileVaultBackend(() => runtime.value.dataDir)]);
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
			checkOwner: (args, ctx) => records.checkOwner(args, ctx),
			add: (args, ctx) => records.add(args, ctx),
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
			const backends = self.registry(VaultBackends);
			const fileVault = self.get(OneThing, { kind: FileVaultKind.name });
			return {
				put: ({ thing, value }, context) =>
					put(
						things,
						values,
						() => backends.value,
						() => fileVault.thing.value,
						thing,
						value,
						context,
					),
				get: async ({ thing, token }, context) => {
					const binding = await requiredBinding(things, thing, token, context);
					const row = await requiredRow(values, binding, context);
					if (!validOpaqueId(row.keyReference) || !validOpaqueId(row.revision)) {
						throw secretError("access_denied");
					}
					const backend = backendFor(backends.value, binding.vaultKind);
					const value = await vaultCall(async () => {
						const key: unknown = await backend.keyByReference(binding.vault, row.keyReference, context);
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
					const row = await encryptForVault(
						backendFor(backends.value, binding.vaultKind),
						{ ...valueBinding(binding), revision },
						value,
						context,
					);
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
	backends: () => VaultBackendMap,
	fileVault: () => string,
	thing: string,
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
		const row = await encryptForVault(
			backendFor(backends(), FileVaultKind.name),
			{ reference, tokenHash, thing, vault, revision },
			value,
			context,
		);
		const discard = () => values.discard({ reference, revision }, BACKGROUND_CONTEXT);
		try {
			if (!(await values.insert(row, context))) continue;
		} catch (error) {
			// Cancellation may hide a committed insert. The revision guard cannot delete a colliding winner.
			await discard().catch(() => {});
			throw error;
		}
		try {
			const result = await things.add({ thing, tokenHash, reference, vault }, context);
			if (result.kind === "added") return { token, revision };
		} catch (error) {
			// A cancelled delivery may hide an add queued for commit. Read behind it on the same Things object.
			await things
				.isBound({ thing, tokenHash, reference, vault }, BACKGROUND_CONTEXT)
				.then((bound) => (bound ? null : discard()))
				.catch(() => {});
			throw error;
		}
		await discard().catch(() => {});
	}
	throw secretError("vault_failed");
}

/** Finds the Things row only when `token` belongs to `thing`; otherwise fails before any vault key lookup. */
async function requiredBinding(
	things: ThingSecretStore,
	thing: string,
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
	return row;
}

/** Obtains an owned active key copy and encrypts without passing value bytes to the backend. */
async function encryptForVault(
	backend: VaultBackend,
	binding: Omit<ValueBinding, "keyReference">,
	value: Uint8Array,
	context: Context,
) {
	return vaultCall(async () => {
		const key: unknown = await backend.activeKey(binding.vault, context);
		// Key custody is a trust boundary despite the backend's TypeScript declaration.
		if (key === null || typeof key !== "object" || !("value" in key) || !("keyReference" in key)) {
			throw secretError("vault_failed");
		}
		return withKey(key.value, (bytes) => {
			const keyReference = key.keyReference;
			if (!validOpaqueId(keyReference)) throw secretError("vault_failed");
			context.abortSignal?.throwIfAborted();
			const row = { ...binding, keyReference };
			return { ...row, ...encrypt(row, value, bytes) };
		});
	});
}

/** An installed backend for the fixed or recorded kind, never a fallback. */
function backendFor(backends: VaultBackendMap, kind: string): VaultBackend {
	const backend = backends.get(kind)?.value;
	if (backend === undefined) throw secretError("vault_failed");
	return backend;
}

/** Replaces backend diagnostics before they can cross the public Secrets API. */
async function vaultCall<T>(call: () => Promise<T>): Promise<T> {
	try {
		return await call();
	} catch (error) {
		throw sanitizeVaultError(error);
	}
}

/** Validates a custodian key copy and clears it after both success and failure. */
function withKey<T>(key: unknown, use: (bytes: Uint8Array) => T): T {
	if (!(key instanceof Uint8Array)) throw secretError("vault_failed");
	try {
		if (key.byteLength !== SECRET_KEY_BYTES) throw secretError("vault_failed");
		return use(key);
	} finally {
		Uint8Array.prototype.fill.call(key, 0);
	}
}

/** Bounds custodian and persisted identifiers before using them across their trust boundaries. */
function validOpaqueId(value: unknown): value is string {
	return typeof value === "string" && value.length > 0 && value.length <= 200;
}

/** One Thing's secret row by the hash of its opaque token. */
async function bindingByHash(things: ThingSecretStore, thing: string, tokenHash: string, context: Context) {
	return (await things.secrets.one.page({ tokenHash, thing }, 1, context)).items[0];
}

/** The encrypted-value store does not carry the concrete backend kind. */
function valueBinding({ tokenHash, thing, vault, reference }: BoundValue) {
	return { tokenHash, thing, vault, reference };
}

/** Retires all values controlled by a Thing after its kind's `deleted` hook, without using a vault backend. */
async function retireThingSecrets(
	things: SecretRecordStore,
	values: ValueStore,
	thing: string,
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
