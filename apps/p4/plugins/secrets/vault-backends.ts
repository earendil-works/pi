// The secrets plugin's stable errors and encryption-key requirements at the file-custody boundary.

import { PluginError } from "@earendil-works/p4/v1";

/** Required size of an encryption key supplied to Secrets. */
export const SECRET_KEY_BYTES = 32;

const ERRORS = {
	item_missing: "Secret value is missing",
	key_missing: "Secret vault key is missing",
	access_denied: "Secret access denied",
	vault_failed: "Secret vault failed",
	changed: "Secret value changed",
} as const;

type SecretErrorCode = keyof typeof ERRORS;

/** Returns a known Secrets error containing no custodian details. */
export function secretError(code: SecretErrorCode): PluginError {
	return new PluginError(`secrets.${code}`, ERRORS[code]);
}

/** Preserves an allowed custody error and replaces every other thrown value with `secrets.vault_failed`. */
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
		// A filesystem boundary's thrown value can itself throw when inspected.
	}
	return secretError("vault_failed");
}
