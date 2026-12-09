// The key-loading contract and stable errors at the vault backend boundary.

import { type Context, PluginError, type ThingId } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { secretsPlugin } from "./plugin.ts";

/** Supplies caller-owned key bytes for the exact registered vault and fingerprint. */
export interface VaultKeyLoader {
	loadKey(vault: ThingId, fingerprint: string, context: Context): Promise<Uint8Array>;
}

/** Required size of an encryption key supplied to Secrets. */
export const SECRET_KEY_BYTES = 32;

const ERRORS = {
	"item-missing": { text: "Secret value is missing", message: messages.message("itemMissing") },
	"key-missing": { text: "Secret vault key is missing", message: messages.message("keyMissing") },
	"access-denied": { text: "Secret access denied", message: messages.message("accessDenied") },
	"vault-failed": { text: "Secret vault failed", message: messages.message("vaultFailed") },
} as const;

type SecretErrorCode = keyof typeof ERRORS;

/** Returns a known Secrets error containing no custodian details. */
export function secretError(code: SecretErrorCode): PluginError {
	const error = ERRORS[code];
	return new PluginError(secretsPlugin.id(code), error.text, { message: error.message });
}

/** Preserves an allowed custody error and replaces every other thrown value with `vault-failed`. */
export function sanitizeVaultError(error: unknown): PluginError {
	try {
		if (error instanceof PluginError) {
			switch (error.code) {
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
