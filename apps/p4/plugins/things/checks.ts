// A caller-checked write's check (target §8, §10, §11, §14): decided in the write's commit step
// (`tx.check`), at its turn, by the access rules (`access-rules.ts`) over the caches through the step: the caller's
// permission first (none for server code), then the write's structure (a missing or wrong target, ...), so a caller
// the permission refuses learns nothing of the targets. Such a write's body only stages; it may read what it stages
// (the caches, as of its turn) but refuses nothing. A write only server code or the store makes has no check: it
// refuses in its body, which holds the store's line from its start through its commit step, so its refusal is decided
// at its turn too. Here: the check's shape, the access rules a check reads through, and the permissions the store's
// writes ask.

import {
	type CheckRead,
	type Ctx,
	forbidden,
	invalid,
	type KindName,
	type P4Principal,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { AccessRules, type Asks, stepAccess } from "./access-rules.ts";
import { type Caches, readsOf } from "./caches.ts";
import { type Caller, type Party, partyKey } from "./contract.ts";
import type { OwnerHistories } from "./interface.ts";
import type { KindInfo } from "./kind.ts";
import { type KindsOver, kindsLookupOf } from "./lookup.ts";
import { catalogOf, type MakeCatalog } from "./makes.ts";
import { messages } from "./messages.ts";
import { offers } from "./picker.ts";
import { NO_PARENT } from "./tables.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";

/**
 * A caller's permission for a write: whether it may (asked over the caches through the write's step), and its
 * refusal.
 */
export type Permission = { allowed(asks: Asks): boolean; refusal(): Error };

/**
 * A write's check (see the file's head): the caller's permission (none for server code), then `structure`, which throws
 * why the write may not run.
 */
export type Checked = { readonly permission?: Permission; readonly structure?: (asks: Asks) => void };

/** Puts a check into the running write: one that reads what its check needs first (an invite's row). */
export type CheckIn = (checked: Checked) => void;

/** `permission` for a caller over the wire (none for server code), then `structure`. */
export function guarded(
	caller: Caller | undefined,
	permission: (caller: Caller) => Permission,
	structure: (asks: Asks) => void,
): Checked {
	return { permission: permitted(caller, permission), structure };
}

/** `permission` for a caller over the wire; none for server code (its writes are trusted, target §10). */
export function permitted(
	caller: Caller | undefined,
	permission: (caller: Caller) => Permission,
): Permission | undefined {
	return caller === undefined || caller.kind === "server" ? undefined : permission(caller);
}

/** What checks read besides the caches: the registries now, and the store's live context. */
export type CheckSources = {
	readonly kinds: () => ReadonlyMap<KindName, TableItem<KindInfo>>;
	readonly workspaceKinds: () => ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>;
	readonly interfaces: () => OwnerHistories;
	readonly context: () => Ctx<P4Principal>;
};

/** The store's checks over its caches `c`. */
export class Checks {
	readonly #c: Caches;
	readonly #s: CheckSources;
	/** The grants a kind cannot read, as checks meet them: reported once each for the store attempt's life. */
	readonly #reported = new Set<string>();
	/** The kinds and the Make catalog a check reads, built again when a registry's value changed. */
	#kinds:
		| { readonly inputs: readonly unknown[]; readonly kinds: KindsOver; readonly catalog: MakeCatalog }
		| undefined;

	constructor(c: Caches, sources: CheckSources) {
		this.#c = c;
		this.#s = sources;
	}

	/** Puts `checked` into `tx`: decided at the write's turn, the permission's refusal thrown first. */
	put(tx: Tx, { permission, structure }: Checked): void {
		tx.check((read) => {
			const asks = this.#rulesOf(read);
			if (permission !== undefined && !permission.allowed(asks)) throw permission.refusal();
			structure?.(asks);
		});
	}

	/** The access rules over the caches through a step check's `read` (a memo for that one check). */
	#rulesOf(read: CheckRead): AccessRules {
		const reads = readsOf(this.#c, read);
		const now = this.#kindsNow();
		// An uninstalled kind's ticks as the step sees them recorded.
		const kinds = now.kinds((kind) => reads.forms.get({ kind })?.ticks);
		const context = this.#s.context();
		return new AccessRules({
			reads,
			kinds: () => kinds,
			catalog: () => now.catalog,
			accessOf: stepAccess(reads, kinds, this.#reported, context),
			reported: this.#reported,
			context,
		});
	}

	/** The registries' kinds and catalog now (a step check's: the registries' current values). */
	#kindsNow() {
		const inputs = [this.#s.kinds(), this.#s.workspaceKinds(), this.#s.interfaces()] as const;
		const known = this.#kinds;
		if (known === undefined || inputs.some((value, i) => value !== known.inputs[i])) {
			this.#kinds = {
				inputs,
				kinds: kindsLookupOf(inputs[0], inputs[2]),
				catalog: catalogOf(inputs[0], inputs[1], inputs[2]),
			};
		}
		return this.#kinds!;
	}
}

/** The picker's check, at the write's turn: the picker offers `caller` the party there; refused with `notOffered`. */
export function offerCheck({
	workspace,
	caller,
	party,
}: {
	readonly workspace?: WorkspaceId;
	readonly caller: Caller;
	readonly party: Party;
}): Permission {
	return {
		allowed: (asks) => offers(asks, { ...(workspace === undefined ? {} : { workspace }), caller, party }),
		refusal: () =>
			invalid("args", `things: ${partyKey(party)} is not offered to the caller here`, {
				message: messages.message("notOffered"),
			}),
	};
}

/**
 * A cell's check (`Workspace.setTick`, target §8: Manage ticks sets ticks on every thing here), at the write's turn:
 * `thing` is available in `workspace` (linked here, or coming down and not hidden). Refused with `notHere`.
 */
export function hereCheck({
	workspace,
	thing,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingOrWorkspaceId;
}): Permission {
	return {
		allowed: (asks) => asks.available(workspace, thing),
		refusal: () =>
			invalid("args", `things: ${thing} is not available in ${workspace}`, {
				message: messages.message("notHere"),
			}),
	};
}

/**
 * Linking's check (target §8, §14 "Linkable"), at the write's turn: `thing` linked in a workspace above `workspace`
 * (its path) where `caller` has Link and is let in on the thing, and available in `workspace` (not hidden on its way
 * down); `Workspace.linkThing` is given only with Link here. Refused with `mayNotLink`. Only the workspaces above are
 * asked, one keyed read of the link each (the line's depth), never the thing's other links.
 */
export function linkCheck(
	{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId },
	caller: Caller,
): Permission {
	return {
		allowed: (asks) => {
			const { workspaces, links } = asks.reads;
			const line = workspaces.get({ workspace });
			if (line === undefined || !asks.available(workspace, thing)) return false;
			for (let at = line.parent; at !== NO_PARENT; at = workspaces.get({ workspace: at })?.parent ?? NO_PARENT) {
				if (links.get({ workspace: at, thing }) === undefined) continue;
				const there = asks.answer(at, at, caller);
				if (there?.ticks.includes("link") === true && asks.answer(at, thing, caller) !== undefined) return true;
			}
			return false;
		},
		refusal: () =>
			invalid("args", `things: no Link where ${thing} comes from above`, {
				message: messages.message("mayNotLink"),
			}),
	};
}

/**
 * Moving's check (target §8, `moveThing`), at the write's turn: Link in `workspace` and in `from`, the caller let in on
 * `thing` at `from`, and, when `from` is above `workspace` (on its path, keyed: O(depth)), the thing available in
 * `workspace` (not hidden on its way down). Refused with `mayNotMove`.
 */
export function moveCheck(
	{ workspace, from, thing }: { readonly workspace: WorkspaceId; readonly from: WorkspaceId; readonly thing: ThingId },
	caller: Caller,
): Permission {
	return {
		allowed: (asks) => {
			const link = (at: WorkspaceId) => asks.answer(at, at, caller)?.ticks.includes("link") === true;
			if (!link(workspace) || !link(from)) return false;
			if (asks.answer(from, thing, caller) === undefined) return false;
			const line = asks.reads.workspaces.get({ workspace });
			const above = asks.reads.workspaces.get({ workspace: from });
			if (line === undefined) return false;
			const below = above !== undefined && line.pathText.startsWith(above.pathText);
			return !below || asks.available(workspace, thing);
		},
		refusal: () =>
			invalid("args", `things: no Link where ${thing} is and here`, {
				message: messages.message("mayNotMove"),
			}),
	};
}

/**
 * `caller` let in on `thing` in `workspace` (a workspace's own: `thing` is it), at the write's turn (a person's mark on
 * a row they see there); refused with `notGiven` alike for a row they don't see and one that doesn't exist.
 */
export function letInCheck(workspace: WorkspaceId, thing: ThingOrWorkspaceId, caller: Caller): Permission {
	return {
		allowed: (asks) => asks.answer(workspace, thing, caller) !== undefined,
		refusal: () =>
			forbidden(`things: ${thing} is not given in ${workspace}`, { message: messages.message("notGiven") }),
	};
}

/** Link in `workspace` for `caller`, at the write's turn (archiving a workspace right below, target §8). */
export function linkHereCheck(workspace: WorkspaceId, caller: Caller): Permission {
	return {
		allowed: (asks) => asks.answer(workspace, workspace, caller)?.ticks.includes("link") === true,
		refusal: () => forbidden(`things: no Link in ${workspace}`, { message: messages.message("notGiven") }),
	};
}

/**
 * Link in `parent` and in `to` for `caller`, at the write's turn (moving a workspace right below `parent` to right below
 * `to`, target §8). Refused with `mayNotMoveWorkspace`.
 */
export function moveWorkspaceCheck(
	{ parent, to }: { readonly parent: WorkspaceId; readonly to: WorkspaceId },
	caller: Caller,
): Permission {
	return {
		allowed: (asks) => {
			const link = (at: WorkspaceId) => asks.answer(at, at, caller)?.ticks.includes("link") === true;
			return link(parent) && link(to);
		},
		refusal: () =>
			forbidden(`things: no Link in ${parent} and in ${to}`, { message: messages.message("mayNotMoveWorkspace") }),
	};
}

/** The refusal of `below`, no (live, to rename or archive; archived, to restore) workspace right below `workspace`. */
export function notWorkspaceBelow(below: string, workspace: WorkspaceId) {
	return invalid("args", `things: ${below} is not a workspace below ${workspace}`, {
		message: messages.message("notWorkspaceBelow"),
	});
}
