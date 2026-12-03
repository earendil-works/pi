// The server-side key custody contract and backend registry for kinds implementing `secrets.vault`.

import {
	type Context,
	defineRegistry,
	type FacetHost,
	keyedEntries,
	type P4Principal,
	PluginError,
	type TableItem,
} from "@earendil-works/p4/v1";

/** Required size of an encryption key supplied to Secrets. */
export const SECRET_KEY_BYTES = 32;

/** An opaque reference that always resolves to the same key, plus a fresh key buffer that must be cleared after use. */
type VaultKey = { readonly keyReference: string; readonly value: Uint8Array };

/** A concrete vault kind's server backend. It supplies keys and never receives secret values. */
export type VaultBackend = {
	readonly kind: string;
	/** Supplies the active key for a new write; it may provision the vault's first key. */
	activeKey(vault: string, context: Context): Promise<VaultKey>;
	/** Returns the retained key for `keyReference`, allowing values written before rotation to remain readable. */
	keyByReference(vault: string, keyReference: string, context: Context): Promise<Uint8Array>;
};

/** Installed vault backends by concrete kind name. */
export type VaultBackendMap = ReadonlyMap<string, TableItem<VaultBackend>>;

/** Vault backends contributed by their concrete kinds' server facets. */
export const VaultBackends = defineRegistry<readonly VaultBackend[], VaultBackendMap>("secrets.vault-backends", {
	version: 1,
});

/** Serves the backend registry. Duplicate kind names are reported and the first contribution is used. */
export function serveVaultBackends(host: FacetHost<P4Principal>): void {
	host.serve(VaultBackends, {
		compose: (table, { report }) =>
			keyedEntries(
				table,
				(backends) => Object.fromEntries(backends.map((backend) => [backend.kind, backend])),
				report,
			),
	});
}

const ERRORS = {
	item_missing: "Secret value is missing",
	key_missing: "Secret vault key is missing",
	access_denied: "Secret access denied",
	vault_failed: "Secret vault failed",
	changed: "Secret value changed",
} as const;

type SecretErrorCode = keyof typeof ERRORS;

/** Returns a known Secrets error containing no backend details. */
export function secretError(code: SecretErrorCode): PluginError {
	return new PluginError(`secrets.${code}`, ERRORS[code]);
}

/** Preserves an allowed backend error and replaces every other thrown value with `secrets.vault_failed`. */
export function sanitizeVaultError(error: unknown): PluginError {
	try {
		if (error instanceof PluginError) {
			switch (error.code) {
				case "secrets.key_missing":
					return secretError("key_missing");
				case "secrets.access_denied":
					return secretError("access_denied");
			}
		}
	} catch {
		// A backend's thrown value can itself throw when inspected.
	}
	return secretError("vault_failed");
}
