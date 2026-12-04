// The Secrets server API: owner-scoped opaque tokens, versioned reads and short-lived payload use.

import { bytes, type Context, local, method, obj, opt, type Reference, str } from "@earendil-works/p3/v1";

/** Stable identifier for the built-in vault that stores encrypted values locally. */
export const FILE_VAULT = "secrets.file";

/** The largest secret value accepted by the shared API; a vault may impose a smaller limit. */
export const MAX_SECRET_VALUE_BYTES = 64 * 1024;

/** An opaque token persisted by a feature plugin but interpreted only by Secrets. */
export const SecretToken = str({ min: 1, max: 200 });

/** ID of the thing that owns the secret and must accompany every use of its token. */
export const SecretOwner = str({ min: 1, max: 500 });

/** A secret's bytes and current revision ID. */
export const SecretValue = obj({
	value: bytes({ max: MAX_SECRET_VALUE_BYTES }),
	revision: str({ min: 1, max: 200 }),
});

/** Server-only secret storage. Workers and pages cannot hold this contract. */
export const Secrets = local("secrets.store", {
	version: 1,
	params: {},
	members: {
		/** Stores `value` in `vault` for `owner` and returns an opaque token the owner can persist as its secret reference. */
		put: method(
			obj({ owner: SecretOwner, vault: str({ min: 1, max: 200 }), value: bytes({ max: MAX_SECRET_VALUE_BYTES }) }),
			SecretToken,
		),
		/** Securely retrieves the underlying value of `token` only for its `owner`. */
		get: method(obj({ owner: SecretOwner, token: SecretToken }), SecretValue),
		/** Replaces a secret value, optionally requiring its current revision to match. */
		replace: method(
			obj({
				owner: SecretOwner,
				token: SecretToken,
				/** Revision ID returned by `get`; replacement fails if the secret has changed since. */
				expected: opt(str({ min: 1, max: 200 })),
				value: bytes({ max: MAX_SECRET_VALUE_BYTES }),
			}),
			str({ min: 1, max: 200 }),
		),
		/** Removes a token and its vault value; safe to repeat. */
		remove: method(obj({ owner: SecretOwner, token: SecretToken })),
	},
});

/** Temporarily provides secret bytes to a callback, then clears the provided bytes whether the callback succeeds or fails. */
export async function withSecret<T>(
	secrets: Reference<typeof Secrets>,
	request: { readonly owner: string; readonly token: string },
	use: (value: Uint8Array, revision: string) => Promise<T> | T,
	context: Context,
): Promise<T> {
	const read = await secrets.get(request, context);
	try {
		return await use(read.value, read.revision);
	} finally {
		read.value.fill(0);
	}
}
