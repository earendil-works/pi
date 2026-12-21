// Role rows as the store writes them, inside its transactions (target §11): one row per party and place or thing, put
// or removed; the rows the system writes, by one function (`systemRow`: the owner's `(Pi, owner, Admin)` with the owner
// flag, a person maker's `(W or T, maker, Admin)` in the make's commit (agents get none: their power is their role rows
// and elevations, never left behind by a make), a session's own agents' `(S, agent:S, Editor)`); and a
// setup agent's session made Private in the same commit when `agent:S` gets a role outside S, or a thing it has a row
// on moves out of S (whoever may send to S's agent could act through that role), and kept so while such a row stands
// (`openRefusal`). And where a party may be named (decision 162): a workspace-managed group only on what lives at or
// below its managing workspace; never the owner's own row at Pi, which only the flag changes. None checks a caller: a
// checked write's check is the store's (`checks.ts`); the refusals read the caches by key at the write's turn and throw
// `invalid` with a message people see.

import {
	and,
	eq,
	invalid,
	ne,
	type PartyKey,
	type PersonId,
	prefix,
	query,
	type SessionId,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { AccessRules, Asks } from "./access-rules.ts";
import type { Reads } from "./caches.ts";
import {
	AGENT_KEY_PREFIX,
	asThing,
	asWorkspace,
	type ManagedBy,
	type Party,
	partyKey,
	type Source,
	type SystemRow,
	sessionOf,
	sourceKey,
} from "./contract.ts";
import { messages } from "./messages.ts";
import type { RoleAnswer } from "./role-at.ts";
import { admin, editor, type Role } from "./rungs.ts";
import { NO_PARENT, NOT_ARCHIVED, Roles, type Tables } from "./tables.ts";

/** Where a role row is set: at a workspace, or on a thing seen from it (living or coming down there). */
export type RoleTarget = { readonly workspace: WorkspaceId; readonly thing: ThingId | undefined };

/** A party's role at a target and the plugin roles a change of one part of its row keeps (`RoleWrites.held`). */
export type HeldRole = { readonly role: Role; readonly extras: readonly string[] };

/** A role row as a write puts it: where, for whom, which role and plugin roles, what wrote it and who set it. */
export type RoleRowArgs = {
	readonly at: ThingOrWorkspaceId;
	readonly party: Party;
	readonly role: Role;
	readonly extras: readonly string[];
	readonly source: Source;
	readonly by: Source;
};

/**
 * A row the system writes (`systemRow`): the owner's at Pi (with the owner flag), a maker's of what they made (a person
 * only; a session's agents, a plugin or the server get none), a session's own agents'.
 */
export type SystemRowOf =
	| { readonly kind: "owner"; readonly pi: WorkspaceId; readonly person: Party & { readonly kind: "person" } }
	| { readonly kind: "maker"; readonly at: ThingOrWorkspaceId; readonly by: Source }
	| { readonly kind: "own-agents"; readonly session: WorkspaceId };

/** No role at a target, so nothing to keep (`RoleWrites.held`). */
const NO_ROLE_HELD: HeldRole = { role: "none", extras: [] };

/** The role writes of one store object. */
export class RoleWrites {
	readonly #t: Tables;

	constructor(t: Tables) {
		this.#t = t;
	}

	/**
	 * Puts role row `row`, replacing the party's row there; a row for a session's agents outside their session (a role
	 * other than None at another place, or on a thing living elsewhere) makes that session Private (target §11).
	 */
	async put(tx: Tx, row: RoleRowArgs): Promise<null> {
		const { at, party, role, extras, source, by } = row;
		tx.put(this.#t.roles, {
			at,
			partyKey: partyKey(party),
			party,
			role,
			extras: [...extras],
			source,
			sourceKey: sourceKey(source),
			by,
			byKey: sourceKey(by),
		});
		if (party.kind === "agent" && role !== "none")
			await closeOutside(tx, this.#t, party.session, await this.#placeOf(tx, at));
		return null;
	}

	/**
	 * What a write changing one part of `party`'s row at `target` keeps of the rest (`Workspace.setRole`,
	 * `setRoleExtra`): its own row's rung and plugin roles there, read through `tx` (a change committed just before is
	 * kept); without one, its role there from its rows elsewhere (an own row above, a group's; never an elevation), with
	 * those of its plugin roles the target offers its audience (none it doesn't offer: the write's check would refuse
	 * it).
	 */
	async held(tx: Tx, rules: AccessRules, target: RoleTarget, party: Party): Promise<HeldRole> {
		const key = partyKey(party);
		const own = await tx.get(this.#t.roles, { at: target.thing ?? target.workspace, partyKey: key });
		if (own !== undefined) return { role: own.role, extras: own.extras };
		const there = roleThere(rules, target, key);
		if (there === undefined) return NO_ROLE_HELD;
		const roles = rules.rolesAt(target.workspace, target.thing);
		const offered = new Set((party.kind === "agent" ? roles.agents : roles.people).map(({ name }) => name));
		return { role: there.role, extras: there.extras.filter((extra) => offered.has(extra)) };
	}

	/**
	 * Thing `thing` moved to `place` in this write: each session whose agents have a row on it (not None) and which it
	 * now lives outside goes Private, as if the row were put now.
	 */
	async thingMoved(tx: Tx, thing: ThingId, place: WorkspaceId): Promise<void> {
		const agents = query(Roles).where((r) => and(eq(r.at, thing), prefix(r.partyKey, AGENT_KEY_PREFIX)));
		for await (const { party, role } of tx.rows(this.#t.roles, agents)) {
			if (party.kind === "agent" && role !== "none") await closeOutside(tx, this.#t, party.session, place);
		}
	}

	/**
	 * Removes `party`'s live row at `at`, if any. One an archive holds out (naming an archived session's agents) is left
	 * as for none: only an archive, a restore and a removal write archived rows (target §8).
	 */
	async remove(tx: Tx, at: ThingOrWorkspaceId, party: Party): Promise<null> {
		const key = { at, partyKey: partyKey(party) };
		if ((await tx.get(this.#t.roles, key))?.archivedAt === NOT_ARCHIVED) tx.delete(this.#t.roles, key);
		return null;
	}

	/** Removes the person's direct grants by party key, including grants on archived resources. */
	async revokeDirectAccess(tx: Tx, person: PersonId): Promise<null> {
		const key = partyKey({ kind: "person", person });
		// A None row can stop a group grant from taking effect. Keep those rows.
		tx.deleteWhere(this.#t.roles, (r) => and(eq(r.partyKey, key), ne(r.role, "none")));
		return null;
	}

	/**
	 * Deletes every maker's row naming a session's agents, archived ones too: an older store's, written before agents got
	 * none (target §8). Run as the store opens, before it serves anything; a seek of index `by_source_party`, which
	 * finds nothing once swept.
	 */
	async dropAgentMakerRows(tx: Tx): Promise<null> {
		const maker = sourceKey({ kind: "system", as: "maker" });
		tx.deleteWhere(this.#t.roles, (r) => and(eq(r.sourceKey, maker), prefix(r.partyKey, AGENT_KEY_PREFIX)));
		return null;
	}

	/** Writes the system's row `of` (see `SystemRowOf`), the one function that writes them. */
	async systemRow(tx: Tx, of: SystemRowOf): Promise<null> {
		switch (of.kind) {
			case "owner":
				return this.put(tx, systemRowArgs(of.pi, of.person, admin, "owner"));
			case "maker": {
				const maker = makerParty(of.by);
				return maker === undefined ? null : this.put(tx, systemRowArgs(of.at, maker, admin, "maker"));
			}
			case "own-agents": {
				const agents: Party = { kind: "agent", session: sessionOf(of.session) };
				return this.put(tx, systemRowArgs(of.session, agents, editor, "own-agents"));
			}
		}
	}

	/**
	 * Where a row at `at` holds: the workspace itself, or a thing's place, read through the transaction (a make puts it
	 * in this same commit).
	 */
	async #placeOf(tx: Tx, at: ThingOrWorkspaceId): Promise<WorkspaceId> {
		return (await tx.get(this.#t.places, { thing: asThing(at) }))?.workspace ?? asWorkspace(at);
	}
}

/**
 * Makes `session` Private when `place` (where a row or an elevation of its agents holds) is not `session` itself:
 * whoever may send to its agent could act through what they hold there (target §11).
 */
export async function closeOutside(tx: Tx, t: Tables, session: SessionId, place: WorkspaceId): Promise<void> {
	if (place === session) return;
	const line = await tx.get(t.workspaces, { workspace: session });
	if (line !== undefined && !line.private) tx.update(t.workspaces, { workspace: line.workspace }, { private: true });
}

/**
 * Party `key`'s role at `target` from its role rows alone (`AccessRules.grantedRole`: an elevation is never written into
 * a row, target §11); none on a thing not available there, which the write's check refuses.
 */
function roleThere(rules: AccessRules, { workspace, thing }: RoleTarget, key: PartyKey): RoleAnswer | undefined {
	const parties = rules.partiesOfKey(key);
	if (thing === undefined) return rules.grantedRole(parties, workspace, undefined);
	const given = rules.available(workspace, thing);
	return given === undefined ? undefined : rules.grantedRole(parties, workspace, { thing, given });
}

/** A row the system writes: its party's `role` at `at`, written and set by the system as `as`. */
function systemRowArgs(at: ThingOrWorkspaceId, party: Party, role: Role, as: SystemRow): RoleRowArgs {
	const system: Source = { kind: "system", as };
	return { at, party, role, extras: [], source: system, by: system };
}

/**
 * The party a maker's row names for what was made as `by`: a person; none for a session's agents (target §8: an agent's
 * power is its role rows, so taking those back leaves it nothing), a plugin or the server.
 */
function makerParty(by: Source): Party | undefined {
	return by.kind === "person" ? { kind: "person", person: by.person } : undefined;
}

/** Where a role row is written: at a workspace, or on a thing (where it lives decides who may be named there). */
export type RowAt =
	| { readonly kind: "workspace"; readonly workspace: WorkspaceId }
	| { readonly kind: "thing"; readonly thing: ThingId };

/**
 * Throws why `party` may not be given a row `at` a workspace or on a thing: a workspace-managed group outside its
 * subtree (decision 162; a thing's place is where it lives, wherever it is shared from); the owner's own row at Pi
 * (only the owner flag changes it).
 */
export function roleRowRefusal(
	c: Pick<Reads, "groups" | "persons" | "workspaces" | "places">,
	at: RowAt,
	party: Party,
): void {
	const place = at.kind === "workspace" ? at.workspace : c.places.get({ thing: at.thing })?.workspace;
	if (party.kind === "group" && place !== undefined) {
		const group = c.groups.get({ group: party.group });
		if (group !== undefined && !usableAt(c, place, group.managedBy)) throw outsideSubtree(party);
	}
	if (
		at.kind === "workspace" &&
		party.kind === "person" &&
		c.persons.get({ person: party.person })?.owner === 1 &&
		c.workspaces.get({ workspace: at.workspace })?.parent === NO_PARENT
	) {
		throw invalid("args", `things: ${partyKey(party)}'s role in Pi is the owner's`, {
			message: messages.message("ownerRow"),
		});
	}
}

/**
 * Refuses `extras` naming a role twice, or one `asks.rolesAt` doesn't offer `party`'s audience at `workspace` (on
 * `thing` there: its kind's) that the party's row there doesn't hold already (`roleUnknown`): a row adds only plugin
 * roles a kind there names, and a rung change keeps the ones it has whatever was uninstalled or removed since.
 */
export function extrasRefusal(
	asks: Pick<Asks, "rolesAt" | "reads">,
	{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId | undefined },
	party: Party,
	extras: readonly string[],
): void {
	if (extras.length === 0) return;
	const held = asks.reads.roles.get({ at: thing ?? workspace, partyKey: partyKey(party) })?.extras ?? [];
	const offered = asks.rolesAt(workspace, thing)[party.kind === "agent" ? "agents" : "people"];
	const names = new Set([...held, ...offered.map(({ name }) => name)]);
	const seen = new Set<string>();
	for (const extra of extras) {
		if (!names.has(extra) || seen.has(extra))
			throw invalid("args", `things: role ${extra} isn't offered here or is named twice`, {
				message: messages.message("roleUnknown"),
			});
		seen.add(extra);
	}
}

/** The refusal of a plugin role for `party` at `at` (`setRoleExtra`), where the party has no role: Share lists no row. */
export function noRoleThere(party: Party, at: ThingOrWorkspaceId): Error {
	return invalid("args", `things: ${partyKey(party)} has no role at ${at}: give it a role first`, {
		message: messages.message("noRoleThere"),
	});
}

/**
 * Throws why `workspace` may not stop being Private (target §11): a row of its session's agents outside it (a role
 * other than None at another place, or on a thing living elsewhere), or an elevation of theirs at another place, keeps
 * it Private until that row or elevation is gone.
 */
export function openRefusal(c: Pick<Reads, "roles" | "elevations" | "places">, workspace: WorkspaceId): void {
	const agents = partyKey({ kind: "agent", session: sessionOf(workspace) });
	for (const { at, role } of c.roles.index("byParty").get(agents).values()) {
		if (role === "none" || at === workspace || c.places.get({ thing: asThing(at) })?.workspace === workspace)
			continue;
		throw staysPrivate(workspace);
	}
	for (const { at } of c.elevations.index("byParty").get(agents).values())
		if (at !== workspace) throw staysPrivate(workspace);
}

/** The refusal of opening `workspace` while its agents hold a role or an elevation outside it. */
function staysPrivate(workspace: WorkspaceId): Error {
	return invalid("args", `things: ${workspace}'s agents have a role outside it: it stays Private`, {
		message: messages.message("staysPrivate"),
	});
}

/** Whether a group managed by `managedBy` may be named at `workspace`: anywhere, or at or below its managing workspace. */
export function usableAt(c: Pick<Reads, "workspaces">, workspace: WorkspaceId, managedBy: ManagedBy): boolean {
	if (managedBy.kind !== "workspace") return true;
	for (let at = workspace; at !== NO_PARENT; ) {
		const line = c.workspaces.get({ workspace: at });
		if (line === undefined) return false;
		if (at === managedBy.workspace) return true;
		at = line.parent;
	}
	return false;
}

/**
 * The refusal of `party`, a group a workspace manages, where that workspace is not on the path of where it would be
 * used: naming no place, as that one may be a thing's home the caller didn't name.
 */
export function outsideSubtree(party: Party): Error {
	return invalid("args", `things: ${partyKey(party)} is managed by another workspace: not usable there`, {
		message: messages.message("groupOutsideSubtree"),
	});
}

/** The key of `party`'s row: what the roles table is keyed by beside its place. */
export function roleKey(
	at: ThingOrWorkspaceId,
	party: Party,
): { readonly at: ThingOrWorkspaceId; readonly partyKey: PartyKey } {
	return { at, partyKey: partyKey(party) };
}
