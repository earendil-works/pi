// The Secrets store: opaque owner-bound tokens mapped to immutable vault items, with retryable stale-item cleanup.

import {
	BACKGROUND_CONTEXT,
	type Context,
	defineTable,
	type FacetHost,
	type P3Principal,
	PluginError,
	query,
	type RowOf,
	reportError,
	str,
} from "@earendil-works/p3/v1";
import { MAX_SECRET_VALUE_BYTES, Secrets } from "./contract.server.ts";
import { messages } from "./messages.ts";
import {
	type SecretVaultBackend,
	type SecretVaultBackendMap,
	SecretVaultBackends,
	sanitizeSecretVaultError,
	secretVaultError,
} from "./vaults.ts";

/** Maps each token to its owner, selected vault backend, reference inside that vault and current revision; stores no secret value. */
const EntryColumns = {
	token: str(),
	owner: str(),
	vault: str(),
	reference: str(),
	revision: str(),
};

const Entries = defineTable("secrets.entries", {
	version: 1,
	columns: EntryColumns,
	key: ["token"],
});

type Entry = RowOf<typeof EntryColumns>;

const RetiredColumns = {
	vault: EntryColumns.vault,
	owner: EntryColumns.owner,
	reference: EntryColumns.reference,
};

type Retired = RowOf<typeof RetiredColumns>;

/** Vault items no token references after replacement, retained because removal failed and retried when Secrets starts. */
const Garbage = defineTable("secrets.garbage", {
	version: 1,
	columns: { id: str(), ...RetiredColumns },
	key: ["id"],
});

/** Serves the server-only Secrets API and its token bindings. */
export function serveSecrets(host: FacetHost<P3Principal>): void {
	host.serve(
		Secrets,
		(_params, self) => {
			const entries = self.table(Entries);
			const garbage = self.table(Garbage);
			const vaults = self.registry(SecretVaultBackends);

			const find = (token: string, context: Context) => self.tx((tx) => tx.get(entries, { token }), context);

			const required = async (token: string, owner: string, context: Context) => {
				const entry = await find(token, context);
				if (entry === undefined || entry.owner !== owner) throw secretFailure("unavailable");
				return entry;
			};

			const queue = async (retired: Retired, error: unknown): Promise<void> => {
				try {
					await self.tx(async (tx) => {
						tx.put(garbage, {
							id: crypto.randomUUID(),
							vault: retired.vault,
							owner: retired.owner,
							reference: retired.reference,
						});
						return null;
					}, BACKGROUND_CONTEXT);
				} catch (storeError) {
					reportError("secrets: could not remember a vault item for cleanup", storeError, BACKGROUND_CONTEXT);
				}
				reportError("secrets: a stale vault item will be retried at the next start", error, BACKGROUND_CONTEXT);
			};

			const retire = async (retired: Retired): Promise<void> => {
				try {
					const vault = availableVault(vaults.value, retired.vault);
					await vaultCall(() => vault.remove(retired.owner, retired.reference, BACKGROUND_CONTEXT));
				} catch (error) {
					await queue(retired, error);
				}
			};

			const collect = async (context: Context): Promise<void> => {
				const waiting = await self.tx(async (tx) => {
					const rows: { id: string; vault: string; owner: string; reference: string }[] = [];
					for await (const row of tx.rows(garbage, query(Garbage))) rows.push(row);
					return rows;
				}, context);
				for (const row of waiting) {
					try {
						const vault = availableVault(vaults.value, row.vault);
						await vaultCall(() => vault.remove(row.owner, row.reference, context));
						await self.tx(async (tx) => {
							tx.delete(garbage, { id: row.id });
							return null;
						}, context);
					} catch (error) {
						reportError("secrets: a stale vault item could not be removed", error, context);
					}
				}
			};

			self.onLive(async (context) => collect(context));

			return {
				put: async ({ owner, vault: vaultId, value }, context) => {
					const vault = writableVault(vaults.value, vaultId, value.byteLength);
					const reference = await vaultCall(() => vault.put(owner, value, context));
					if (!validReference(reference)) {
						if (typeof reference === "string") await retire({ vault: vaultId, owner, reference });
						throw secretVaultError("vault_failed");
					}
					try {
						return await self.tx(async (tx) => {
							for (let attempt = 0; attempt < 4; attempt++) {
								const token = crypto.randomUUID();
								if ((await tx.get(entries, { token })) !== undefined) continue;
								tx.put(entries, {
									token,
									owner,
									vault: vaultId,
									reference,
									revision: crypto.randomUUID(),
								});
								return token;
							}
							throw secretVaultError("vault_failed");
						}, context);
					} catch (error) {
						await retire({ vault: vaultId, owner, reference });
						throw error;
					}
				},
				get: async ({ owner, token }, context) => {
					const entry = await required(token, owner, context);
					const vault = availableVault(vaults.value, entry.vault);
					const value = await vaultCall(() => vault.get(owner, entry.reference, context));
					if (!(value instanceof Uint8Array) || value.byteLength > MAX_SECRET_VALUE_BYTES) {
						if (value instanceof Uint8Array) value.fill(0);
						throw secretVaultError("vault_failed");
					}
					return { value, revision: entry.revision };
				},
				replace: async ({ owner, token, expected, value }, context) => {
					const before = await required(token, owner, context);
					if (expected !== undefined && before.revision !== expected) throw secretFailure("changed");
					const vault = writableVault(vaults.value, before.vault, value.byteLength);
					// Values are immutable in a vault: the mapping's transaction decides which concurrent replacement wins, so a
					// slower stale writer can never overwrite the winner's value in place.
					const reference = await vaultCall(() => vault.put(owner, value, context));
					if (!validReference(reference)) {
						if (typeof reference === "string") await retire({ vault: before.vault, owner, reference });
						throw secretVaultError("vault_failed");
					}
					const revision = crypto.randomUUID();
					let previous: Entry;
					try {
						previous = await self.tx(async (tx) => {
							const current = await tx.get(entries, { token });
							if (current === undefined || current.owner !== owner) throw secretFailure("unavailable");
							if (expected !== undefined && current.revision !== expected) throw secretFailure("changed");
							tx.put(entries, { ...current, reference, revision });
							return current;
						}, context);
					} catch (error) {
						await retire({ vault: before.vault, owner, reference });
						throw error;
					}
					await retire(previous);
					return revision;
				},
				remove: async ({ owner, token }, context) => {
					for (;;) {
						const entry = await find(token, context);
						if (entry === undefined || entry.owner !== owner) return null;
						const vault = availableVault(vaults.value, entry.vault);
						await vaultCall(() => vault.remove(owner, entry.reference, context));
						const removed = await self.tx(async (tx) => {
							const current = await tx.get(entries, { token });
							if (current === undefined || current.owner !== owner) return true;
							if (current.revision !== entry.revision) return false;
							tx.delete(entries, { token });
							return true;
						}, context);
						if (removed) return null;
					}
				},
			};
		},
		{ untraced: true },
	);
}

/** A present and available vault, with invalid extension values treated as unavailable. */
function availableVault(vaults: SecretVaultBackendMap, id: string): SecretVaultBackend {
	const vault = vaults.get(id)?.value;
	if (vault === undefined || safeLimit(vault) === 0) throw secretVaultError("vault_unavailable");
	const availability = safeAvailability(vault);
	if (availability === "user-action-required") throw secretVaultError("user_action_required");
	if (availability === "unavailable") throw secretVaultError("vault_unavailable");
	return vault;
}

/** An available vault that accepts this value's size, rejecting oversized credentials before a backend write. */
function writableVault(vaults: SecretVaultBackendMap, id: string, bytes: number): SecretVaultBackend {
	const vault = availableVault(vaults, id);
	if (bytes > safeLimit(vault)) throw secretFailure("value_too_large");
	return vault;
}

/** Calls a vault while replacing every extension-supplied failure with finite safe text. */
async function vaultCall<T>(operation: () => Promise<T>): Promise<T> {
	try {
		return await operation();
	} catch (error) {
		throw sanitizeSecretVaultError(error);
	}
}

/** A vault's availability at the runtime extension boundary. */
function safeAvailability(vault: SecretVaultBackend): "available" | "unavailable" | "user-action-required" {
	try {
		const availability = vault.availability();
		if (availability === "available" || availability === "unavailable" || availability === "user-action-required") {
			return availability;
		}
	} catch {}
	return "unavailable";
}

/** A vault's positive bounded value limit at the runtime extension boundary. */
function safeLimit(vault: SecretVaultBackend): number {
	return Number.isSafeInteger(vault.maxValueBytes) && vault.maxValueBytes > 0
		? Math.min(vault.maxValueBytes, MAX_SECRET_VALUE_BYTES)
		: 0;
}

/** Whether a runtime vault returned a bounded non-empty opaque reference. */
function validReference(reference: unknown): reference is string {
	return typeof reference === "string" && reference.length > 0 && reference.length <= 1_000;
}

/** One safe Secrets-core failure, with no owner, token, reference or payload. */
function secretFailure(code: "changed" | "unavailable" | "value_too_large"): PluginError {
	const errors = {
		changed: { text: "Secret value changed", message: messages.message("changed") },
		unavailable: { text: "Secret is unavailable", message: messages.message("unavailable") },
		value_too_large: {
			text: "Secret value is too large for this vault",
			message: messages.message("valueTooLarge"),
		},
	} as const;
	const error = errors[code];
	return new PluginError(`secrets.${code}`, error.text, { message: error.message });
}
