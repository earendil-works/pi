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
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import { secretsPlugin } from "./plugin.ts";
import { secretError } from "./vault-backends.ts";

const ASSOCIATION = { token: str(), thing: ThingId };
const VALUE_COLUMNS = { ...ASSOCIATION, vault: ThingId, nonce: str(), ciphertext: str(), tag: str() };
const EncryptedValue = obj(VALUE_COLUMNS);

const EncryptedValues = secretsPlugin.table("encrypted-values", {
	version: 1,
	columns: VALUE_COLUMNS,
	key: ["token"],
});

const VaultKey = obj({ vault: ThingId, fingerprint: str({ pattern: "^[a-f0-9]{64}$" }) });

/** The active physical vault and its immutable key fingerprint. */
export type VaultKey = Static<typeof VaultKey>;

const CustodyState = obj({ active: union([VaultKey, nul()]) });
const VaultCustody = secretsPlugin.document("vault-custody", {
	schema: CustodyState,
	version: 1,
	initial: () => ({ active: null }),
	persist: true,
	checkpointWhen: () => true,
});

const InsertResult = union([obj({ kind: lit("inserted") }), obj({ kind: lit("collision") })]);

/** Local encrypted-value storage. Neither plaintext nor encryption keys are accepted by this contract. */
export const EncryptedValueStore = secretsPlugin.local("encrypted-value-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(EncryptedValue, { all: obj({}) }),
		custody: method(obj({}), union([VaultKey, nul()])),
		registerKey: method(VaultKey),
		insert: method(obj({ row: EncryptedValue }), InsertResult),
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
			const custody = self.document(VaultCustody);
			return {
				rows: self.queries(
					values,
					{
						map: (row) => row,
						reads: ["token", "thing", "vault", "nonce", "ciphertext", "tag"],
					},
					{
						all: (_params: Record<string, never>) => query(EncryptedValues).orderBy((row) => row.token, "asc"),
					},
				),
				custody: async () => {
					// Persisted documents at the current version are loaded without rechecking their schema.
					if (checkValue(CustodyState, custody.value) !== undefined) throw secretError("access-denied");
					return custody.value.active;
				},
				registerKey: (key, context) =>
					self.tx(async (tx) => {
						const state = await tx.draft(custody);
						if (state.active === null) state.active = key;
						else if (state.active.vault !== key.vault || state.active.fingerprint !== key.fingerprint) {
							throw secretError("key-missing");
						}
						return null;
					}, context),
				insert: ({ row }, context) =>
					self.tx(async (tx) => {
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
						const { token, nonce, ciphertext, tag } = row;
						const current = await tx.get(values, { token });
						if (current === undefined) throw secretError("item-missing");
						checkBinding(current, row);
						if (current.vault !== row.vault) throw secretError("access-denied");
						tx.update(values, { token }, { nonce, ciphertext, tag });
						return null;
					}, context),
				discard: (binding, context) =>
					self.tx(async (tx) => {
						const { token } = binding;
						const row = await tx.get(values, { token });
						// A provisional insert may have collided with another association.
						if (row?.thing === binding.thing) tx.delete(values, { token });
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

/** Rejects a persisted row belonging to another thing. */
function checkBinding(row: { readonly thing: ThingId }, binding: { readonly thing: ThingId }): void {
	if (row.thing !== binding.thing) throw secretError("access-denied");
}
