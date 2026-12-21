// Server-only vault contributions and stable errors at the key custody boundary.

import {
	type Context,
	type FacetHost,
	type KindName,
	keyedEntries,
	type PiRoamPrincipal,
	PluginError,
	type Self,
	selectBinding,
	type TableItem,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { ThingInterfaces, ThingKinds, Things } from "@earendil-works/pi-roam/v1/server";
import { FileVaultKind, VaultV1 } from "./contract.ts";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";

/**
 * Key-only storage for a kind implementing VaultV1. Account access must be independent of Secrets.
 * Honor context cancellation, never log keys or credentials, and retain keys for older backups.
 * Report absent keys as `pi.secrets.key-missing` and access refusals as `pi.secrets.access-denied`.
 */
export interface VaultBackend {
	readonly kind: KindName;
	/** Optional Settings label and make input. Omit a contribution on a host where the backend cannot run. */
	readonly migration?: { readonly label: string; readonly input?: unknown };
	/**
	 * Durably creates a random 256-bit key if absent, returning its SHA-256 fingerprint in lowercase hex.
	 * A retry returns the existing key's fingerprint, never overwrites it. Provision only on request.
	 */
	provisionKey(vault: ThingId, context: Context): Promise<string>;
	/** Returns a fresh, owned 32-byte key buffer, which Secrets verifies and clears. Never provisions or replaces a key. */
	loadKey(vault: ThingId, fingerprint: string, context: Context): Promise<Uint8Array>;
}

/** Each server plugin contributes a backend for its own vault kind. No secret payload enters this registry. */
export const VaultBackends = secretsPlugin.registry<VaultBackend, ReadonlyMap<string, TableItem<VaultBackend>>>(
	"backends",
	{ version: 1 },
);

/** Index contributions by both kind and actual plugin path, so a foreign contribution cannot displace the kind's owner. */
export function serveVaultBackends(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VaultBackends, {
		compose: (table, { report }) =>
			keyedEntries(
				table.map((entry) => ({ ...entry, value: entry })),
				({ plugin, value }) => ({ [backendKey(value.kind, plugin)]: value }),
				report,
			),
	});
}

function backendKey(kind: KindName, plugin: string): string {
	return JSON.stringify([kind, plugin]);
}

/** Resolves the backend contributed by the plugin that serves the vault kind. Also used before the seed exists. */
export function vaultBackendByKind(self: Pick<Self<PiRoamPrincipal>, "registry">) {
	const kinds = self.registry(ThingKinds);
	const interfaces = self.registry(ThingInterfaces);
	const backends = self.registry(VaultBackends);
	return (kind: KindName): VaultBackend => {
		const owner = kinds.value.get(kind);
		if (
			owner === undefined ||
			selectBinding(VaultV1.identity, kind, owner, interfaces.value.get(VaultV1.name)).kind === "refused"
		)
			throw secretError("vault-failed");
		const backend = backends.value.get(backendKey(kind, owner.plugin))?.value;
		if (backend === undefined) throw secretError("vault-failed");
		return backend;
	};
}

export type VaultBackendLookup = ReturnType<typeof vaultBackendLookup>;

/** Resolves a vault's kind from Things and its backend from the current registry. */
export function vaultBackendLookup(self: Pick<Self<PiRoamPrincipal>, "get" | "registry">) {
	const things = self.get(Things, {});
	const byKind = vaultBackendByKind(self);
	const forVault = async (vault: ThingId, context: Context): Promise<VaultBackend | undefined> => {
		const kind = await things.kindOf({ thing: vault }, context);
		return kind === null ? undefined : byKind(kind);
	};
	return {
		byKind,
		forVault,
		forKey: async (vault: ThingId, context: Context): Promise<VaultBackend> => {
			// A legacy interrupted seed (or removed file Thing) can have a registered key without a Things row.
			// Only loading an exact registered key may use that compatibility path.
			return (await forVault(vault, context)) ?? byKind(FileVaultKind.name);
		},
	};
}

/** Required size of an encryption key supplied to Secrets. */
export const SECRET_KEY_BYTES = 32;

const ERRORS = {
	"item-missing": { text: "Secret value is missing", message: messages.message("itemMissing") },
	"item-unreadable": { text: "Secret value is unreadable", message: messages.message("itemUnreadable") },
	"key-missing": { text: "Secret vault key is missing", message: messages.message("keyMissing") },
	"access-denied": { text: "Secret access denied", message: messages.message("accessDenied") },
	"vault-failed": { text: "Secret vault failed", message: messages.message("vaultFailed") },
	"recovery-key-wrong": {
		text: "The recovery key opens none of the backup's values",
		message: messages.message("recoveryKeyWrong"),
	},
	"no-recovery-key": { text: "The vault keeps its own key", message: messages.message("noRecoveryKey") },
} as const;

type SecretErrorCode = keyof typeof ERRORS;

/** Returns a known Secrets error containing no custodian details. */
export function secretError(code: SecretErrorCode): PluginError {
	const error = ERRORS[code];
	return new PluginError(secretsPlugin.id(code), error.text, { message: error.message });
}

/** Preserves a known key or decryption error without diagnostics; replaces other failures with `vault-failed`. */
export function sanitizeVaultError(error: unknown): PluginError {
	try {
		if (error instanceof PluginError) {
			switch (error.code) {
				case secretsPlugin.id("item-unreadable"):
					return secretError("item-unreadable");
				case secretsPlugin.id("key-missing"):
					return secretError("key-missing");
				case secretsPlugin.id("access-denied"):
					return secretError("access-denied");
			}
		}
	} catch {
		// A filesystem boundary's thrown value can itself throw when inspected.
	}
	return secretError("vault-failed");
}
