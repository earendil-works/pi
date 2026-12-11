// The server-only API for storing and replacing secret bytes for things by opaque token (`Secrets`), and what a vault
// kind's plugin implements: the key custody of a kind implementing `VaultV1` (`VaultBackend`, contributed to
// `VaultBackends`; its stable errors through `secretError`; `vaultBackendCases` in `/v1/testing` checks one).

import { bytes, type Context, method, obj, opt, type Reference, str, ThingId } from "@earendil-works/p4/v1";
import { secretsPlugin } from "./plugin.ts";

export { SECRET_KEY_BYTES, secretError, type VaultBackend, VaultBackends } from "./vault-backends.ts";

/** The largest plaintext secret value accepted by the shared API. */
export const MAX_SECRET_VALUE_BYTES = 64 * 1024;

/** An opaque random secret ID persisted by a feature plugin, never deliberately reused. */
const SecretToken = str({ min: 1, max: 200 });

/** Plaintext bytes accepted or returned only through the server API. */
const SecretBytes = bytes({ max: MAX_SECRET_VALUE_BYTES });

/**
 * Server-only secret storage. `thing` is the ordinary thing whose lifecycle controls the secret; workers and pages
 * cannot hold this contract.
 */
export const Secrets = secretsPlugin.local("secrets", {
	// 2: `keepOnly`; `retire` is the plugin's own (its cleanup of a deleted thing).
	version: 2,
	params: {},
	members: {
		/** Stores `value` for `thing` using Pi's primary key vault and returns its opaque token. */
		put: method(obj({ thing: ThingId, value: SecretBytes }), SecretToken),
		/** Returns a fresh copy of the bytes only when `token` is bound to `thing`. */
		get: method(obj({ thing: ThingId, token: SecretToken }), SecretBytes),
		/** Replaces the bytes using the current primary key vault. The caller coordinates concurrent replacements. */
		replace: method(obj({ thing: ThingId, token: SecretToken, value: SecretBytes })),
		/** Removes the value and its binding without a key lookup; safe to repeat. */
		remove: method(obj({ thing: ThingId, token: SecretToken })),
		/**
		 * Removes every secret of `thing` but `token` (none given: every one), without a key lookup, once the writes
		 * already queued on the things store have landed (a put whose caller went meanwhile); safe to repeat. What a
		 * plugin keeping one current secret per thing runs as it starts, for the ones it replaced or never kept.
		 */
		keepOnly: method(obj({ thing: ThingId, token: opt(SecretToken) })),
	},
});

/**
 * Temporarily provides secret bytes to a callback, then clears the provided bytes whether the callback succeeds or
 * fails.
 */
export async function withSecret<T>(
	secrets: Reference<typeof Secrets>,
	request: { readonly thing: ThingId; readonly token: string },
	use: (value: Uint8Array) => Promise<T> | T,
	context: Context,
): Promise<T> {
	const value = await secrets.get(request, context);
	try {
		return await use(value);
	} finally {
		value.fill(0);
	}
}
