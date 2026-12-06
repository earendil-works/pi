// Secrets' private ciphertext table: exact binding checks and atomic revision replacement, with no plaintext or keys.

import {
	type FacetHost,
	lit,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	queries,
	query,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import { secretsPlugin } from "./plugin.ts";
import { secretError } from "./vault-backends.ts";

// The token hash also prevents key-independent removal through another token's row reference.
const ASSOCIATION = { reference: str(), tokenHash: str(), thing: ThingId, vault: ThingId };
const ENCRYPTED = {
	keyReference: str({ min: 1, max: 200 }),
	nonce: str(),
	ciphertext: str(),
	tag: str(),
	revision: str({ min: 1, max: 200 }),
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
		revision: str(),
	},
	key: ["reference"],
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
	version: 2,
	params: {},
	members: {
		rows: queries(EncryptedValue, { all: obj({}) }),
		beginWrites: method(obj({ writer: str() })),
		insert: method(obj({ writer: str(), row: EncryptedValue }), InsertResult),
		read: method(obj(ASSOCIATION), union([EncryptedValue, nul()])),
		replace: method(obj({ row: EncryptedValue, expectedRevision: opt(str()) })),
		discard: method(obj({ reference: str(), revision: str() })),
		remove: method(obj(ASSOCIATION)),
	},
});

/** Serves one current encrypted-value row per reference, without tracing stored metadata or ciphertext. */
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
						reads: [
							"reference",
							"tokenHash",
							"thing",
							"vault",
							"keyReference",
							"nonce",
							"ciphertext",
							"tag",
							"revision",
						],
					},
					{
						all: (_params: Record<string, never>) =>
							query(EncryptedValues).orderBy((row) => row.reference, "asc"),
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
						if ((await tx.get(values, { reference: row.reference })) !== undefined) return { kind: "collision" };
						tx.put(values, row);
						return { kind: "inserted" };
					}, context),
				read: (binding, context) =>
					self.tx(async (tx) => {
						const row = await tx.get(values, { reference: binding.reference });
						if (row === undefined) return null;
						checkBinding(row, binding);
						return row;
					}, context),
				replace: ({ row, expectedRevision }, context) =>
					self.tx(async (tx) => {
						const { reference, keyReference, nonce, ciphertext, tag, revision } = row;
						const current = await tx.get(values, { reference });
						if (current === undefined) throw secretError("item_missing");
						checkBinding(current, row);
						if (expectedRevision !== undefined && current.revision !== expectedRevision) {
							throw secretError("changed");
						}
						tx.update(values, { reference }, { keyReference, nonce, ciphertext, tag, revision });
						return null;
					}, context),
				discard: ({ reference, revision }, context) =>
					self.tx(async (tx) => {
						// A provisional insert may have collided; never delete a newer winner.
						if ((await tx.get(values, { reference }))?.revision === revision) tx.delete(values, { reference });
						return null;
					}, context),
				remove: (binding, context) =>
					self.tx(async (tx) => {
						const { reference } = binding;
						const row = await tx.get(values, { reference });
						if (row !== undefined) {
							checkBinding(row, binding);
							tx.delete(values, { reference });
						}
						return null;
					}, context),
			};
		},
		{ untraced: true },
	);
}

/** Rejects a persisted row belonging to another token, thing or vault. */
function checkBinding(
	row: { readonly tokenHash: string; readonly thing: ThingId; readonly vault: ThingId },
	binding: { readonly tokenHash: string; readonly thing: ThingId; readonly vault: ThingId },
): void {
	if (row.tokenHash !== binding.tokenHash || row.thing !== binding.thing || row.vault !== binding.vault) {
		throw secretError("access_denied");
	}
}
