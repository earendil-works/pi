// Secrets' private ciphertext table: exact binding checks and atomic replacement, with no plaintext or keys.

import {
	type FacetHost,
	lit,
	method,
	nul,
	obj,
	type P4Principal,
	queries,
	query,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import { secretsPlugin } from "./plugin.ts";
import { secretError } from "./vault-backends.ts";

const ASSOCIATION = { token: str(), thing: ThingId, vault: ThingId };
const ENCRYPTED = {
	keyReference: str({ min: 1, max: 200 }),
	nonce: str(),
	ciphertext: str(),
	tag: str(),
};
const EncryptedValue = obj({ ...ASSOCIATION, ...ENCRYPTED });

const EncryptedValues = secretsPlugin.table("encrypted-values", {
	version: 1,
	columns: {
		...ASSOCIATION,
		keyReference: str(),
		nonce: str(),
		ciphertext: str(),
		tag: str(),
	},
	key: ["token"],
});

const SecretWriter = secretsPlugin.table("writer", {
	version: 1,
	columns: { row: str(), writer: str() },
	key: ["row"],
});

const InsertResult = union([
	obj({ kind: lit("inserted") }),
	obj({ kind: lit("collision") }),
	obj({ kind: lit("changed") }),
]);

/** Local encrypted-value storage. Neither plaintext nor encryption keys are accepted by this contract. */
export const EncryptedValueStore = secretsPlugin.local("encrypted-value-store", {
	version: 4,
	params: {},
	members: {
		rows: queries(EncryptedValue, { all: obj({}) }),
		beginWrites: method(obj({ writer: str() })),
		insert: method(obj({ writer: str(), row: EncryptedValue }), InsertResult),
		read: method(obj(ASSOCIATION), union([EncryptedValue, nul()])),
		replace: method(obj({ row: EncryptedValue })),
		discard: method(obj(ASSOCIATION)),
		remove: method(obj(ASSOCIATION)),
	},
});

/** Serves one current encrypted-value row per token, without tracing stored metadata or ciphertext. */
export function serveEncryptedValueStore(host: FacetHost<P4Principal>): void {
	host.serve(
		EncryptedValueStore,
		(_params, self) => {
			const values = self.table(EncryptedValues);
			const writers = self.table(SecretWriter);
			return {
				rows: self.queries(
					values,
					{
						map: (row) => row,
						reads: ["token", "thing", "vault", "keyReference", "nonce", "ciphertext", "tag"],
					},
					{
						all: (_params: Record<string, never>) => query(EncryptedValues).orderBy((row) => row.token, "asc"),
					},
				),
				beginWrites: ({ writer }, context) =>
					self.tx(async (tx) => {
						if ((await tx.get(writers, { row: "current" })) === undefined) {
							tx.put(writers, { row: "current", writer });
						} else {
							tx.update(writers, { row: "current" }, { writer });
						}
						return null;
					}, context),
				insert: ({ writer, row }, context) =>
					self.tx(async (tx) => {
						if ((await tx.get(writers, { row: "current" }))?.writer !== writer) return { kind: "changed" };
						if ((await tx.get(values, { token: row.token })) !== undefined) return { kind: "collision" };
						tx.put(values, row);
						return { kind: "inserted" };
					}, context),
				read: (binding, context) =>
					self.tx(async (tx) => {
						const row = await tx.get(values, { token: binding.token });
						if (row === undefined) return null;
						checkBinding(row, binding);
						return row;
					}, context),
				replace: ({ row }, context) =>
					self.tx(async (tx) => {
						const { token, keyReference, nonce, ciphertext, tag } = row;
						const current = await tx.get(values, { token });
						if (current === undefined) throw secretError("item-missing");
						checkBinding(current, row);
						tx.update(values, { token }, { keyReference, nonce, ciphertext, tag });
						return null;
					}, context),
				discard: (binding, context) =>
					self.tx(async (tx) => {
						const { token } = binding;
						const row = await tx.get(values, { token });
						// A provisional insert may have collided with another association.
						if (row !== undefined && sameBinding(row, binding)) tx.delete(values, { token });
						return null;
					}, context),
				remove: (binding, context) =>
					self.tx(async (tx) => {
						const { token } = binding;
						const row = await tx.get(values, { token });
						if (row !== undefined) {
							checkBinding(row, binding);
							tx.delete(values, { token });
						}
						return null;
					}, context),
			};
		},
		{ untraced: true },
	);
}

/** Rejects a persisted row belonging to another thing or vault. */
function checkBinding(
	row: { readonly thing: ThingId; readonly vault: ThingId },
	binding: { readonly thing: ThingId; readonly vault: ThingId },
): void {
	if (!sameBinding(row, binding)) {
		throw secretError("access-denied");
	}
}

function sameBinding(
	row: { readonly thing: ThingId; readonly vault: ThingId },
	binding: { readonly thing: ThingId; readonly vault: ThingId },
): boolean {
	return row.thing === binding.thing && row.vault === binding.vault;
}
