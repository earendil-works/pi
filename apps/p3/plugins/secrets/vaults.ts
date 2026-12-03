// The server-only vault backend extension point: registration and custody of versioned encryption keys.

import {
	type Context,
	defineRegistry,
	type FacetHost,
	keyedEntries,
	type P3Principal,
	PluginError,
	type TableItem,
} from "@earendil-works/p3/v1";
import { messages } from "./messages.ts";

/** Whether a vault can currently serve operations without disclosing a secret. */
export type SecretVaultAvailability = "available" | "unavailable" | "user-action-required";

/** A stable, non-secret reference to a key version and an owned copy of its 32-byte key. */
export type SecretVaultKey = {
	readonly reference: string;
	readonly value: Uint8Array;
};

/** A server-only key custodian. Each configured vault has its own keys; no secret payload reaches a backend. */
export type SecretVaultBackend = {
	readonly id: string;
	availability(): SecretVaultAvailability;
	/** Supplies the active key for new writes, provisioned if necessary. */
	activeKey(context: Context): Promise<SecretVaultKey>;
	/** Looks up the exact version without provisioning or falling back. Secrets clears both methods' returned bytes. */
	keyByReference(reference: string, context: Context): Promise<Uint8Array>;
};

/** The installed vaults by id, each with its contributing plugin. */
export type SecretVaultBackendMap = ReadonlyMap<string, TableItem<SecretVaultBackend>>;

/** Vault backends contributed by server plugins; duplicate ids are reported and the first is kept. */
export const SecretVaultBackends = defineRegistry<readonly SecretVaultBackend[], SecretVaultBackendMap>(
	"secrets.vault-backends",
	{ version: 1 },
);

/** Serves the vault backend registry on a server host. */
export function serveSecretVaultBackends(host: FacetHost<P3Principal>): void {
	host.serve(SecretVaultBackends, {
		compose: (table, { report }) =>
			keyedEntries(table, (vaults) => Object.fromEntries(vaults.map((vault) => [vault.id, vault])), report),
	});
}

/** One finite failure a vault backend may report to Secrets. */
export type SecretVaultErrorCode =
	| "vault_unavailable"
	| "user_action_required"
	| "item_missing"
	| "access_denied"
	| "vault_failed";

const SECRET_VAULT_ERRORS = {
	vault_unavailable: {
		text: "Secret vault is unavailable",
		message: messages.message("vaultUnavailable"),
	},
	user_action_required: {
		text: "Secret vault requires user action",
		message: messages.message("userActionRequired"),
	},
	item_missing: { text: "Secret value is missing", message: messages.message("itemMissing") },
	access_denied: { text: "Secret vault denied access", message: messages.message("accessDenied") },
	vault_failed: { text: "Secret vault failed", message: messages.message("vaultFailed") },
} as const;

/** Creates a finite backend failure containing no secret or backend diagnostics. */
export function secretVaultError(code: SecretVaultErrorCode): PluginError {
	const error = SECRET_VAULT_ERRORS[code];
	return new PluginError(`secrets.${code}`, error.text, { message: error.message });
}

/** Recreates an allowed backend failure with safe text, replacing every other error with `vault_failed`. */
export function sanitizeSecretVaultError(error: unknown): PluginError {
	if (error instanceof PluginError) {
		switch (error.code) {
			case "secrets.vault_unavailable":
				return secretVaultError("vault_unavailable");
			case "secrets.user_action_required":
				return secretVaultError("user_action_required");
			case "secrets.item_missing":
				return secretVaultError("item_missing");
			case "secrets.access_denied":
				return secretVaultError("access_denied");
			case "secrets.vault_failed":
				return secretVaultError("vault_failed");
		}
	}
	return secretVaultError("vault_failed");
}
