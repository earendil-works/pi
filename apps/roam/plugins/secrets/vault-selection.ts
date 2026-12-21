// The selected primary vault and the bounded state of an active migration.

import { checkValue, lit, nul, obj, type Static, str, ThingId, union } from "@earendil-works/pi-roam/v1";
import { secretError } from "./vault-backends.ts";

const Fingerprint = str({ pattern: "^[a-f0-9]{64}$" });
export const RegisteredVault = obj({ vault: ThingId, fingerprint: Fingerprint });
export type RegisteredVault = Static<typeof RegisteredVault>;

const PrimaryVault = union([RegisteredVault, nul()]);
// In the stored format, the presence of target or source distinguishes the alternatives.
const ActiveMigration = union([
	nul(),
	obj({ target: obj({ vault: ThingId, fingerprint: union([Fingerprint, nul()]) }) }),
	obj({ source: RegisteredVault }),
]);

/** New writes use the primary vault; only a migration source remains readable alongside it. */
export const VaultSelection = obj({ primaryVault: PrimaryVault, activeMigration: ActiveMigration });
export type VaultSelection = Static<typeof VaultSelection>;

/** Validates vault selection loaded from Chord's persisted document. */
export function checkedVaultSelection(state: VaultSelection): VaultSelection {
	if (checkValue(VaultSelection, state) !== undefined) throw secretError("access-denied");
	const { primaryVault, activeMigration } = state;
	if (activeMigration !== null) {
		const other = "target" in activeMigration ? activeMigration.target : activeMigration.source;
		if (
			primaryVault === null ||
			other.vault === primaryVault.vault ||
			other.fingerprint === primaryVault.fingerprint
		) {
			throw secretError("access-denied");
		}
	}
	return state;
}

/** Resolves only a custodian recorded as readable in this state. */
export function keyFor(state: VaultSelection, vault: ThingId): RegisteredVault {
	const { primaryVault, activeMigration } = state;
	if (primaryVault === null) throw secretError("key-missing");
	if (primaryVault.vault === vault) return primaryVault;
	if (activeMigration !== null && "source" in activeMigration && activeMigration.source.vault === vault) {
		return activeMigration.source;
	}
	throw secretError("access-denied");
}

/** Whether `state` uses vault `vault`: its primary vault, or its migration's source or target. */
export function usesVault(state: VaultSelection, vault: ThingId): boolean {
	const { primaryVault, activeMigration } = state;
	if (primaryVault?.vault === vault) return true;
	if (activeMigration === null) return false;
	return ("source" in activeMigration ? activeMigration.source : activeMigration.target).vault === vault;
}

export const VaultSelectionChange = union([
	obj({ kind: lit("prepare"), vault: ThingId }),
	obj({ kind: lit("verify"), target: RegisteredVault }),
	obj({ kind: lit("switch") }),
	obj({ kind: lit("cancel") }),
	obj({ kind: lit("complete") }),
]);
export type VaultSelectionChange = Static<typeof VaultSelectionChange>;

/** Returns the next vault selection for a valid migration command; rejects commands invalid for the current stage. */
export function advanceVaultSelection(state: VaultSelection, change: VaultSelectionChange): VaultSelection {
	const { primaryVault, activeMigration } = state;
	if (primaryVault === null) throw secretError("vault-failed");
	switch (change.kind) {
		case "prepare":
			if (activeMigration === null && primaryVault.vault !== change.vault) {
				return { primaryVault, activeMigration: { target: { vault: change.vault, fingerprint: null } } };
			}
			break;
		case "verify":
			if (
				activeMigration !== null &&
				"target" in activeMigration &&
				activeMigration.target.fingerprint === null &&
				activeMigration.target.vault === change.target.vault &&
				primaryVault.fingerprint !== change.target.fingerprint
			) {
				return { primaryVault, activeMigration: { target: change.target } };
			}
			break;
		case "switch":
			if (activeMigration !== null && "target" in activeMigration) {
				const { vault, fingerprint } = activeMigration.target;
				if (fingerprint !== null)
					return { primaryVault: { vault, fingerprint }, activeMigration: { source: primaryVault } };
			}
			break;
		case "cancel":
			if (activeMigration === null || "target" in activeMigration) return { primaryVault, activeMigration: null };
			break;
		case "complete":
			if (activeMigration !== null && "source" in activeMigration) return { primaryVault, activeMigration: null };
			break;
	}
	throw secretError("vault-failed");
}
