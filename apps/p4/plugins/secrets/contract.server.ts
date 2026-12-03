// The server-only API for storing secret bytes for things, retrieving them by opaque token, and rejecting stale
// replacements.

import { bytes, type Context, local, method, obj, opt, type Reference, str } from "@earendil-works/p4/v1";

/** The largest plaintext secret value accepted by the shared API. */
export const MAX_SECRET_VALUE_BYTES = 64 * 1024;

/** An opaque secret reference persisted by a feature plugin but interpreted only by Secrets. */
const SecretToken = str({ min: 1, max: 200 });

/** Plaintext bytes accepted or returned only through the server API. */
const SecretBytes = bytes({ max: MAX_SECRET_VALUE_BYTES });

/** An opaque revision ID compared only for equality. */
const Revision = str({ min: 1, max: 200 });

/** The identifiers returned by a successful secret write. */
const SecretWrite = obj({ token: SecretToken, revision: Revision });

/**
 * Server-only secret storage. `thing` is the ordinary thing whose lifecycle controls the secret; workers and pages
 * cannot hold this contract.
 */
export const Secrets = local("secrets.secrets", {
	version: 1,
	params: {},
	members: {
		/** Stores `value` for `thing` in the nearest eligible vault and returns its opaque token and initial revision. */
		put: method(obj({ thing: str(), workspace: str(), value: SecretBytes }), SecretWrite),
		/** Returns a fresh copy of the bytes and current revision only when `token` is bound to `thing`. */
		get: method(obj({ thing: str(), token: SecretToken }), obj({ value: SecretBytes, revision: Revision })),
		/** Replaces the bytes without moving their vault binding and returns the new revision. */
		replace: method(
			obj({
				thing: str(),
				token: SecretToken,
				value: SecretBytes,
				/** Revision returned by `get` or `replace`; replacement fails if the revision has changed since. */
				expectedRevision: opt(Revision),
			}),
			Revision,
		),
		/** Removes the value and its binding without a key lookup; safe to repeat. */
		remove: method(obj({ thing: str(), token: SecretToken })),
	},
});

/** Temporarily provides secret bytes to a callback, then clears the provided bytes whether the callback succeeds or fails. */
export async function withSecret<T>(
	secrets: Reference<typeof Secrets>,
	request: { readonly thing: string; readonly token: string },
	use: (value: Uint8Array, revision: string) => Promise<T> | T,
	context: Context,
): Promise<T> {
	const { value, revision } = await secrets.get(request, context);
	try {
		return await use(value, revision);
	} finally {
		value.fill(0);
	}
}
