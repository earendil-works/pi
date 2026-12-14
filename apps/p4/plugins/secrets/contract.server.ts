// The server-only API for storing and replacing secret bytes for things by opaque token (`Secrets`), sealing bytes kept
// outside it (`seal`, `unseal`: a restore's carry-over across the restart), which refusals say a value is not to be
// had here (`valueUnavailable`, `valueDamaged`), and what a vault kind's plugin implements: the key custody of a kind
// implementing `VaultV1` (`VaultBackend`, contributed to `VaultBackends`; its stable errors through `secretError`;
// `vaultBackendCases` in `/v1/testing` checks one).

import {
	arr,
	bytes,
	type Context,
	method,
	nul,
	obj,
	opt,
	PluginError,
	type Reference,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import { secretsPlugin } from "./plugin.ts";

export { SECRET_KEY_BYTES, secretError, type VaultBackend, VaultBackends } from "./vault-backends.ts";

/** The largest plaintext secret value accepted by the shared API. */
export const MAX_SECRET_VALUE_BYTES = 64 * 1024;

/** An opaque random secret ID persisted by a feature plugin, never deliberately reused. */
const SecretToken = str({ min: 1, max: 200 });

/** Plaintext bytes accepted or returned only through the server API. */
const SecretBytes = bytes({ max: MAX_SECRET_VALUE_BYTES });

/**
 * Bytes sealed with a vault's key (`Secrets.seal`): the vault and its key's fingerprint, the nonce, ciphertext and tag.
 * Opened only with that exact key, wherever the sealed value is kept.
 */
export const Sealed = obj({
	vault: ThingId,
	fingerprint: str({ pattern: "^[a-f0-9]{64}$" }),
	nonce: str({ max: 100 }),
	ciphertext: str({ max: 4 * Math.ceil(MAX_SECRET_VALUE_BYTES / 3) }),
	tag: str({ max: 100 }),
});

/** Bytes sealed with a vault's key. */
export type Sealed = Static<typeof Sealed>;

/**
 * Server-only secret storage. `thing` is the ordinary thing whose lifecycle controls the secret; workers and pages
 * cannot hold this contract.
 */
export const Secrets = secretsPlugin.local("secrets", {
	// 2: `keepOnly`; `retire` is the plugin's own. 3: `seal`, `unseal`, and `keepOnly` keeps several (`tokens`).
	// 4: `stageRecoveryKey`, `unstageRecoveryKey`.
	version: 4,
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
		 * Removes every secret of `thing` but `tokens` (none given: every one), without a key lookup, once the writes
		 * already queued on the things store have landed (a put whose caller went meanwhile); safe to repeat. What a
		 * plugin keeping its current secrets per thing runs as it starts, for the ones it replaced or never kept.
		 */
		keepOnly: method(obj({ thing: ThingId, tokens: opt(arr(SecretToken)) })),
		/**
		 * Seals `value` with the primary vault's key, for bytes kept outside Secrets (a file a restart reads again). The
		 * caller keeps the sealed value where no backup reaches it.
		 */
		seal: method(obj({ value: SecretBytes }), Sealed),
		/**
		 * Opens a sealed value with the exact key it names, whether or not that vault is still this Pi's selection (a
		 * restored Pi opening what the new Pi sealed before the restore replaced its store).
		 */
		unseal: method(obj({ sealed: Sealed }), SecretBytes),
		/**
		 * Checks the owner's recovery key `key` against the Pi a restore staged in the staging folder `staged`: it must be
		 * the staged Pi's primary vault's key and open one of that vault's values. Stages the decision (that vault, for
		 * this restore attempt: the one the vault's carried record names), then writes the key as that vault's key
		 * beside the data directory, before the restore is marked: the restored Pi keeps its logins only for this
		 * restore's key. Refused with `recovery-key-wrong` when it
		 * is not that key or opens none of its values, nothing written; nothing to check when the staged Pi keeps no
		 * secret. Answers the vault whose key file it wrote (`null`: none written, also when that key was here already).
		 */
		stageRecoveryKey: method(obj({ staged: str({ min: 1 }), key: str({ max: 200 }) }), union([ThingId, nul()])),
		/**
		 * Removes the key file `stageRecoveryKey` wrote for vault `vault`, for a restore that failed or was cancelled
		 * before its mark: none is left behind. Nothing for a vault this Pi uses or records; safe to repeat.
		 */
		unstageRecoveryKey: method(obj({ vault: ThingId })),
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

/**
 * Whether `error` says the value is not to be had on this Pi (missing, damaged, not bound to the thing, or sealed with a
 * key this machine lacks), as opposed to a vault failing now (`vault-failed`, worth a retry), which passes as `false`.
 */
export function valueUnavailable(error: unknown): boolean {
	return error instanceof PluginError && UNAVAILABLE.has(error.code);
}

/** The refusals `valueUnavailable` answers `true` for. */
const UNAVAILABLE = new Set<string>(
	(["item-missing", "item-unreadable", "key-missing", "access-denied"] as const).map((code) => secretsPlugin.id(code)),
);

/** Whether `error` says the value is damaged (`item-unreadable`: its ciphertext or tag fails): it will never open. */
export function valueDamaged(error: unknown): boolean {
	return error instanceof PluginError && error.code === secretsPlugin.id("item-unreadable");
}
