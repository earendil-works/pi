// The Secrets store: owner-bound tokens and authenticated ciphertext in Chord, with keys held by vaults.

import { type Context, defineTable, type FacetHost, type P3Principal, PluginError, str } from "@earendil-works/p3/v1";
import { Secrets } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { openValue, SECRET_KEY_BYTES, type SecretBinding, sealValue } from "./sealed-value.ts";
import {
	type SecretVaultBackend,
	type SecretVaultBackendMap,
	SecretVaultBackends,
	sanitizeSecretVaultError,
	secretVaultError,
} from "./vaults.ts";

const Entries = defineTable("secrets.entries", {
	version: 1,
	columns: {
		token: str(),
		owner: str(),
		vault: str(),
		keyReference: str(),
		nonce: str(),
		ciphertext: str(),
		tag: str(),
		revision: str(),
	},
	key: ["token"],
});

/** Serves the server-only Secrets API without tracing plaintext call arguments or results. */
export function serveSecrets(host: FacetHost<P3Principal>): void {
	host.serve(
		Secrets,
		(_params, self) => {
			const entries = self.table(Entries);
			const vaults = self.registry(SecretVaultBackends);

			const required = async (token: string, owner: string, context: Context) => {
				const entry = await self.tx((tx) => tx.get(entries, { token }), context);
				if (entry === undefined || entry.owner !== owner) throw secretFailure("unavailable");
				return entry;
			};

			return {
				put: async ({ owner, vault: id, value }, context) => {
					const vault = availableVault(vaults.value, id);
					const token = crypto.randomUUID();
					const binding = { token, owner, vault: id, revision: crypto.randomUUID() };
					const row = await sealForVault(vault, binding, value, context);
					return self.tx(async (tx) => {
						if ((await tx.get(entries, { token })) !== undefined) throw secretVaultError("vault_failed");
						tx.put(entries, row);
						return token;
					}, context);
				},
				get: async ({ owner, token }, context) => {
					const row = await required(token, owner, context);
					const vault = availableVault(vaults.value, row.vault);
					const value = await vaultCall(async () => {
						const key = await vault.keyByReference(row.keyReference, context);
						return withKey(key, (bytes) => openValue(row, bytes));
					});
					return { value, revision: row.revision };
				},
				replace: async ({ owner, token, expected, value }, context) => {
					const before = await required(token, owner, context);
					if (expected !== undefined && before.revision !== expected) throw secretFailure("changed");
					const vault = availableVault(vaults.value, before.vault);
					const revision = crypto.randomUUID();
					const change = await sealForVault(
						vault,
						{ token, owner, vault: before.vault, revision },
						value,
						context,
					);
					return self.tx(async (tx) => {
						const current = await tx.get(entries, { token });
						if (current === undefined || current.owner !== owner) throw secretFailure("unavailable");
						// Key lookup runs outside the transaction; a stale write must still lose at commit.
						if (expected !== undefined && current.revision !== expected) throw secretFailure("changed");
						const { keyReference, nonce, ciphertext, tag } = change;
						tx.update(entries, { token }, { keyReference, nonce, ciphertext, tag, revision });
						return revision;
					}, context);
				},
				remove: ({ owner, token }, context) =>
					self.tx(async (tx) => {
						const row = await tx.get(entries, { token });
						if (row?.owner === owner) tx.delete(entries, { token });
						return null;
					}, context),
			};
		},
		{ untraced: true },
	);
}

/** Resolves one selected vault, never a fallback. Availability is supplied by an extension. */
function availableVault(vaults: SecretVaultBackendMap, id: string): SecretVaultBackend {
	const vault = vaults.get(id)?.value;
	if (vault === undefined) throw secretVaultError("vault_unavailable");
	let availability: ReturnType<SecretVaultBackend["availability"]>;
	try {
		availability = vault.availability();
	} catch {
		throw secretVaultError("vault_unavailable");
	}
	if (availability === "available") return vault;
	if (availability === "user-action-required") throw secretVaultError("user_action_required");
	throw secretVaultError("vault_unavailable");
}

/** Prepares authenticated ciphertext before entering a Chord transaction. */
function sealForVault(
	vault: SecretVaultBackend,
	binding: Omit<SecretBinding, "keyReference">,
	value: Uint8Array,
	context: Context,
) {
	return vaultCall(async () => {
		const key = await vault.activeKey(context);
		return withKey(key.value, (bytes) => {
			const reference = key.reference;
			// Key references come from the backend and are persisted as bounded, non-secret metadata.
			if (typeof reference !== "string" || reference.length === 0 || reference.length > 200) {
				throw secretVaultError("vault_failed");
			}
			const row = { ...binding, keyReference: reference };
			return { ...row, ...sealValue(value, bytes, row) };
		});
	});
}

/** Validates key bytes from an extension and clears them even when they are invalid or cannot be used. */
function withKey<T>(key: unknown, use: (bytes: Uint8Array) => T): T {
	if (!(key instanceof Uint8Array)) throw secretVaultError("vault_failed");
	try {
		if (key.byteLength !== SECRET_KEY_BYTES) throw secretVaultError("vault_failed");
		return use(key);
	} finally {
		key.fill(0);
	}
}

/** Calls a vault while replacing every extension-supplied failure with finite safe text. */
async function vaultCall<T>(operation: () => Promise<T>): Promise<T> {
	try {
		return await operation();
	} catch (error) {
		throw sanitizeSecretVaultError(error);
	}
}

/** One safe Secrets-core refusal, with no owner, token, reference or payload. */
function secretFailure(code: "changed" | "unavailable"): PluginError {
	if (code === "changed") {
		return new PluginError("secrets.changed", "Secret value changed", { message: messages.message("changed") });
	}
	return new PluginError("secrets.unavailable", "Secret is unavailable", { message: messages.message("unavailable") });
}
