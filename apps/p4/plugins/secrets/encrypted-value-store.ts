// Secrets' private ciphertext table: exact binding checks and atomic replacement, with no plaintext or keys.

import {
	and,
	bool,
	eq,
	type FacetHost,
	lit,
	method,
	ne,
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
import {
	advanceVaultSelection,
	checkedVaultSelection,
	keyFor,
	RegisteredVault,
	VaultSelection,
	VaultSelectionChange,
} from "./vault-selection.ts";

const ASSOCIATION = { token: str(), thing: ThingId };
const VALUE_COLUMNS = { ...ASSOCIATION, vault: ThingId, nonce: str(), ciphertext: str(), tag: str() };
const EncryptedValue = obj(VALUE_COLUMNS);
const Binding = obj(ASSOCIATION);

const EncryptedValues = secretsPlugin.table("encrypted-values", {
	version: 1,
	columns: VALUE_COLUMNS,
	key: ["token"],
});

const VaultSelectionDocument = secretsPlugin.document("vault-custody", {
	schema: VaultSelection,
	version: 2,
	initial: (): VaultSelection => ({ primaryVault: null, activeMigration: null }),
	migrate: (old) => ({ primaryVault: old.active as RegisteredVault | null, activeMigration: null }),
	persist: true,
	checkpointWhen: () => true,
});

const InsertResult = union([
	obj({ kind: lit("inserted") }),
	obj({ kind: lit("collision") }),
	obj({ kind: lit("changed") }),
]);

/** Local encrypted-value storage. Neither plaintext nor encryption keys are accepted by this contract. */
export const EncryptedValueStore = secretsPlugin.local("encrypted-value-store", {
	// 2: `adopt`. 3: `dropSource`. 4: Settings' binding query and selection watch.
	version: 4,
	params: {},
	members: {
		rows: queries(EncryptedValue, { all: obj({}) }),
		bindings: queries(Binding, { all: obj({}) }),
		selection: union([VaultSelection, nul()]),
		vaultSelection: method(obj({}), VaultSelection),
		advance: method(VaultSelectionChange, VaultSelection),
		registerKey: method(RegisteredVault),
		/**
		 * Makes `primary` the primary vault and drops every value of another vault: a restored Pi whose own key is not
		 * on this machine adopting the new Pi's (a restore's carry-over). The values dropped could never be read here;
		 * their things ask to sign in again, as for a missing value. `source`, the restored migration's source whose key
		 * is here, stays the migration's source with its values, for `finish` to move to `primary`; a selection whose
		 * source is no longer `source` keeps none.
		 */
		adopt: method(obj({ primary: RegisteredVault, source: union([RegisteredVault, nul()]) })),
		/**
		 * Ends the migration from source `source` and drops its values: a restored Pi whose backup was taken during a
		 * migration, the source's key not on this machine (a restore's carry-over); nothing when `source` is not the
		 * migration's source.
		 */
		dropSource: method(RegisteredVault),
		insert: method(obj({ row: EncryptedValue }), InsertResult),
		read: method(obj(ASSOCIATION), union([EncryptedValue, nul()])),
		replace: method(obj({ row: EncryptedValue }), bool()),
		move: method(obj({ row: EncryptedValue })),
		discard: method(obj({ ...ASSOCIATION, vault: opt(ThingId) })),
		remove: method(obj(ASSOCIATION)),
	},
});

/** Serves one current encrypted-value row per token, without tracing stored metadata or ciphertext. */
export function serveEncryptedValueStore(host: FacetHost<P4Principal>): void {
	host.serve(
		EncryptedValueStore,
		(_params, self) => {
			const values = self.table(EncryptedValues);
			const selection = self.document(VaultSelectionDocument);
			const byToken = {
				all: (_params: Record<string, never>) => query(EncryptedValues).orderBy((row) => row.token, "asc"),
			};
			return {
				rows: self.queries(
					values,
					{
						map: (row) => row,
						reads: ["token", "thing", "vault", "nonce", "ciphertext", "tag"],
					},
					byToken,
				),
				bindings: self.queries(
					values,
					{ map: ({ token, thing }) => ({ token, thing }), reads: ["token", "thing"] },
					byToken,
				),
				selection: self.derive([selection], ([state]) => {
					try {
						return checkedVaultSelection(state);
					} catch {
						// Invalid custody closes the settings; key-free cleanup can still use the store.
						return null;
					}
				}),
				vaultSelection: async () => checkedVaultSelection(selection.value),
				advance: async (change, context) => {
					await self.tx(async (tx) => {
						const next = advanceVaultSelection(checkedVaultSelection(selection.value), change);
						const state = await tx.draft(selection);
						state.primaryVault = next.primaryVault;
						state.activeMigration = next.activeMigration;
					}, context);
					return selection.value;
				},
				registerKey: (key, context) =>
					self.tx(async (tx) => {
						checkedVaultSelection(selection.value);
						const state = await tx.draft(selection);
						if (state.primaryVault === null) state.primaryVault = key;
						else if (
							state.primaryVault.vault !== key.vault ||
							state.primaryVault.fingerprint !== key.fingerprint
						) {
							throw secretError("key-missing");
						}
						return null;
					}, context),
				adopt: ({ primary, source }, context) =>
					self.tx(async (tx) => {
						const { activeMigration } = checkedVaultSelection(selection.value);
						const kept =
							source !== null &&
							activeMigration !== null &&
							"source" in activeMigration &&
							activeMigration.source.vault === source.vault &&
							activeMigration.source.fingerprint === source.fingerprint &&
							source.vault !== primary.vault &&
							source.fingerprint !== primary.fingerprint
								? source
								: null;
						const state = await tx.draft(selection);
						state.primaryVault = primary;
						state.activeMigration = kept === null ? null : { source: kept };
						tx.deleteWhere(values, (row) =>
							kept === null
								? ne(row.vault, primary.vault)
								: and(ne(row.vault, primary.vault), ne(row.vault, kept.vault)),
						);
						return null;
					}, context),
				dropSource: (source, context) =>
					self.tx(async (tx) => {
						const { activeMigration } = checkedVaultSelection(selection.value);
						if (activeMigration === null || !("source" in activeMigration)) return null;
						if (activeMigration.source.vault !== source.vault) return null;
						const state = await tx.draft(selection);
						state.activeMigration = null;
						tx.deleteWhere(values, (row) => eq(row.vault, source.vault));
						return null;
					}, context),
				insert: ({ row }, context) =>
					self.tx(async (tx) => {
						if ((await tx.get(values, { token: row.token })) !== undefined) return { kind: "collision" };
						if (checkedVaultSelection(selection.value).primaryVault?.vault !== row.vault)
							return { kind: "changed" };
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
						const { token, vault, nonce, ciphertext, tag } = row;
						const current = await tx.get(values, { token });
						if (current === undefined) throw secretError("item-missing");
						checkBinding(current, row);
						const state = checkedVaultSelection(selection.value);
						keyFor(state, current.vault);
						if (state.primaryVault?.vault !== vault) return false;
						tx.update(values, { token }, { vault, nonce, ciphertext, tag });
						return true;
					}, context),
				move: ({ row }, context) =>
					self.tx(async (tx) => {
						const { primaryVault, activeMigration } = checkedVaultSelection(selection.value);
						if (activeMigration === null || !("source" in activeMigration) || primaryVault?.vault !== row.vault) {
							throw secretError("vault-failed");
						}
						const { token, vault, nonce, ciphertext, tag } = row;
						const current = await tx.get(values, { token });
						if (current === undefined) return null;
						checkBinding(current, row);
						// Once active changes, ordinary replacements can only write the destination.
						if (current.vault === vault) return null;
						if (current.vault !== activeMigration.source.vault) throw secretError("access-denied");
						tx.update(values, { token }, { vault, nonce, ciphertext, tag });
						return null;
					}, context),
				discard: (binding, context) =>
					self.tx(async (tx) => {
						const { token } = binding;
						const row = await tx.get(values, { token });
						// Sweep cleanup must not discard a destination row based on an earlier source snapshot.
						if (row?.thing === binding.thing && (binding.vault === undefined || row.vault === binding.vault)) {
							tx.delete(values, { token });
						}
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
