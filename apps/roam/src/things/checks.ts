// A caller-checked write's check: its shape, the access rules it reads through, and the permissions the writes ask.
// Decided in the write's commit step (`tx.check`), at its turn: the caller's permission first, then the write's
// structure, so a caller the permission refuses learns nothing of the targets. Such a write's body only stages and
// refuses nothing. A write only server code or the store makes has no check: it refuses in its body, which holds the
// store's line from its start through its commit step, so its refusal is decided at its turn too.

import {
	type CheckRead,
	type Ctx,
	forbidden,
	type GroupId,
	invalid,
	type KindName,
	type PiRoamPrincipal,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AccessRules, type Asks, placeShortfall, stepAccess, stepRoles } from "./access-rules.ts";
import { type Caches, readsOf } from "./caches.ts";
import type { RegisteredKind } from "./contract.server.ts";
import { type Caller, type Party, partyKey } from "./contract.ts";
import type { OwnerHistories } from "./interface.ts";
import { kindsLookupOf } from "./lookup.ts";
import { catalogOf } from "./makes.ts";
import { messages, NEEDS_RUNG } from "./messages.ts";
import { offers } from "./picker.ts";
import type { PolicyNow } from "./policy.ts";
import { admin, type Rung } from "./rungs.ts";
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

/** Every one of `permissions`, the first refusing one's refusal. */
export function allOf(...permissions: readonly Permission[]): Permission {
	let refused: Permission | undefined;
	return {
		allowed: (asks) => {
			refused = permissions.find((permission) => !permission.allowed(asks));
			return refused === undefined;
		},
		refusal: () => refused!.refusal(),
	};
}

/** `permission` for a caller over the wire; none for server code (its writes are trusted, target §10). */
export function permitted(
	caller: Caller | undefined,
	permission: (caller: Caller) => Permission,
): Permission | undefined {
	return caller === undefined || caller.kind === "server" ? undefined : permission(caller);
}

/** What checks read besides the caches: the registries and the installed policy now, and the store's live context. */
export type CheckSources = {
	readonly kinds: () => ReadonlyMap<KindName, TableItem<RegisteredKind>>;
	readonly policy: () => PolicyNow;
	readonly workspaceKinds: () => ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>;
	readonly interfaces: () => OwnerHistories;
	readonly context: () => Ctx<PiRoamPrincipal>;
};

/** The store's checks over its caches `c`. */
export class Checks {
	readonly #c: Caches;
	readonly #s: CheckSources;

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

	/** The access rules over the caches through a step check's `read` (memos for that one check). */
	#rulesOf(read: CheckRead): AccessRules {
		const reads = readsOf(this.#c, read);
		const registered = this.#s.kinds();
		const policy = this.#s.policy();
		const catalog = catalogs(registered)(this.#s.workspaceKinds())(policy);
		// An uninstalled kind's ticks as the step sees them recorded.
		const kinds = kindsLookups(registered)(this.#s.interfaces())(policy)((kind) => reads.forms.get({ kind })?.ticks);
		return new AccessRules({
			reads,
			kinds: () => kinds,
			policy: () => policy,
			catalog: () => catalog,
			accessOf: stepAccess(reads, kinds),
			memo: stepRoles(),
			whos: new Map(),
			context: this.#s.context(),
		});
	}
}

/**
 * `build` once per key, its answer kept by the key itself (a weak map): gone with the key, so nothing is kept past it.
 * Nested, one level per registry value or snapshot a value is built from, it keeps nothing past any of them (a
 * plugin's apply leaves its retired kind collectable while the store lives, a policy installed anew its old catalog),
 * and nothing is built again per check; each level a call of one argument, so a check allocates nothing to look up.
 */
function weakCache<K extends object, T>(build: (key: K) => T): (key: K) => T {
	const built = new WeakMap<K, T>();
	return (key) => {
		let value = built.get(key);
		if (value === undefined) {
			value = build(key);
			built.set(key, value);
		}
		return value;
	};
}

/** The kinds a check reads, by the kinds' and the interfaces' registry values and the policy (see `weakCache`). */
const kindsLookups = weakCache((kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>) =>
	weakCache((interfaces: OwnerHistories) =>
		weakCache((policy: PolicyNow) => kindsLookupOf(kinds, interfaces, policy)),
	),
);

/** The Make catalog a check reads, by the kinds' and the workspace kinds' registry values and the policy (see `weakCache`). */
const catalogs = weakCache((kinds: ReadonlyMap<KindName, TableItem<RegisteredKind>>) =>
	weakCache((workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>) =>
		weakCache((policy: PolicyNow) => catalogOf(kinds, workspaceKinds, policy)),
	),
);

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
 * Moving's check (target §8, `moveThing`), at the write's turn: Move in `workspace` and in `from`, Share's check on
 * `thing` at `from` (a move changes who gets it, so only who may share it moves it: an Editor's Admin of a place they
 * made never takes in what they hold less on), and, when `from` is above `workspace` (on its path, keyed: O(depth)),
 * the thing available in `workspace` (not hidden on its way down). Refused with `mayNotMove`.
 */
export function moveCheck(
	{ workspace, from, thing }: { readonly workspace: WorkspaceId; readonly from: WorkspaceId; readonly thing: ThingId },
	caller: Caller,
): Permission {
	return {
		allowed: (asks) => {
			if (!holds(asks, workspace, "move", caller) || !holds(asks, from, "move", caller)) return false;
			if (!sharesThing(asks, from, thing, caller)) return false;
			const line = asks.reads.workspaces.get({ workspace });
			const above = asks.reads.workspaces.get({ workspace: from });
			if (line === undefined) return false;
			const below = above !== undefined && line.pathText.startsWith(above.pathText);
			return !below || asks.available(workspace, thing) !== undefined;
		},
		refusal: () =>
			invalid("args", `things: no Move where ${thing} is and here`, {
				message: messages.message("mayNotMove"),
			}),
	};
}

/**
 * `caller` an owner now (a person with the owner flag, read at the write's turn): what removing a person and giving or
 * taking the owner flag ask (target §10). Refused with `ownersOnly`.
 */
export function ownerCheck(caller: Caller): Permission {
	return {
		allowed: (asks) => caller.kind === "person" && asks.reads.persons.get({ person: caller.person })?.owner === 1,
		refusal: () => forbidden("things: only an owner may do this", { message: messages.message("ownersOnly") }),
	};
}

/**
 * `caller` manages group `group` (target §10, the manager check `AccessRules.manages`: Share at a workspace-managed
 * group's workspace, an owner for one the people manage, nobody for a provider's or a plugin's), at the write's turn;
 * refused with `notGiven` alike for a group they don't manage and one that doesn't exist.
 */
export function managerCheck(group: GroupId, caller: Caller): Permission {
	return {
		allowed: (asks) => asks.mayChange(group, caller),
		refusal: () => forbidden(`things: not the manager of ${group}`, { message: messages.message("notGiven") }),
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

/**
 * `caller`'s role at `workspace` reaches what the kind of thing `thing` asks of whoever hides or shows, moves or removes
 * one of its things there (its `placeAtLeast`, target §3; none: the place's own tick alone decides), for the caller's
 * party kind, at the write's turn; refused naming the rung (`needs…`). Asked only where `candidate` holds (the thing
 * is what the write would act on: one living there, one coming down to it): any other write is refused by its
 * structure's check, as for every kind, so a refusal never tells a thing's kind the caller can't reach.
 */
export function placeCheck(
	workspace: WorkspaceId,
	thing: ThingId,
	caller: Caller,
	candidate: (asks: Asks) => boolean,
): Permission {
	// The rung the refusal names: set by `allowed` before any refusal is asked for.
	let needed: Rung = admin;
	return {
		allowed: (asks) => {
			if (!candidate(asks)) return true;
			const kind = asks.reads.things.get({ thing })?.kind;
			const short = kind === undefined ? undefined : placeShortfall(asks, asks.who(caller), workspace, kind);
			if (short === undefined) return true;
			needed = short;
			return false;
		},
		refusal: () =>
			forbidden(`things: ${thing} asks ${needed} in ${workspace}`, {
				message: messages.message(NEEDS_RUNG[needed]),
			}),
	};
}

/**
 * `caller` holds `Workspace` tick `tick` in `workspace` (Request, Move, Rename, Hide, Share) at the write's turn;
 * refused with `notGiven`.
 */
export function tickCheck(workspace: WorkspaceId, tick: string, caller: Caller): Permission {
	return {
		allowed: (asks) => holds(asks, workspace, tick, caller),
		refusal: () => forbidden(`things: no ${tick} in ${workspace}`, { message: messages.message("notGiven") }),
	};
}

/**
 * Share's check for a row or an invite (target §10, §11), at the write's turn: Share (Admin) in `workspace`, and for
 * one on `thing` the thing available there and the caller Admin on it as seen from there (rule (c): Admin where it
 * lives, or by a row on it), so nobody hands out more on a thing than they hold. Refused with `notGiven`.
 */
export function shareCheck(
	{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing?: ThingId },
	caller: Caller,
): Permission {
	return {
		allowed: (asks) =>
			thing === undefined ? holds(asks, workspace, "share", caller) : sharesThing(asks, workspace, thing, caller),
		refusal: () =>
			forbidden(`things: no Share in ${workspace}${thing === undefined ? "" : ` on ${thing}`}`, {
				message: messages.message("notGiven"),
			}),
	};
}

/**
 * Move in `parent` and in `to` and Share in `workspace` for `caller`, at the write's turn (moving `workspace` right below
 * `parent`, target §8): a move changes who gets the workspace, so only who may share it moves it (an Editor's Admin of
 * a place they made never takes in a workspace they hold less in, a Private one they don't see included).
 */
export function moveWorkspaceCheck(
	{
		parent,
		workspace,
		to,
	}: { readonly parent: WorkspaceId; readonly workspace: WorkspaceId; readonly to: WorkspaceId },
	caller: Caller,
): Permission {
	return {
		allowed: (asks) =>
			holds(asks, parent, "move", caller) &&
			holds(asks, to, "move", caller) &&
			holds(asks, workspace, "share", caller),
		refusal: () =>
			forbidden(`things: no Move in ${parent} and in ${to}, or no Share in ${workspace}`, {
				message: messages.message("mayNotMoveWorkspace"),
			}),
	};
}

/** Whether `caller` may share `thing` in `workspace` now: Share there, and Admin on it as seen from there. */
function sharesThing(asks: Asks, workspace: WorkspaceId, thing: ThingId, caller: Caller): boolean {
	if (!holds(asks, workspace, "share", caller)) return false;
	const given = asks.available(workspace, thing);
	return given !== undefined && asks.roleOn(asks.who(caller), workspace, thing, given).role === admin;
}

/** Whether `caller` holds `Workspace` tick `tick` in `workspace` now. */
function holds(asks: Asks, workspace: WorkspaceId, tick: string, caller: Caller): boolean {
	return asks.answer(workspace, workspace, caller)?.ticks.includes(tick) === true;
}

/** The refusal of `below`, no (live, to rename or archive; archived, to restore) workspace right below `workspace`. */
export function notWorkspaceBelow(below: string, workspace: WorkspaceId) {
	return invalid("args", `things: ${below} is not a workspace below ${workspace}`, {
		message: messages.message("notWorkspaceBelow"),
	});
}
