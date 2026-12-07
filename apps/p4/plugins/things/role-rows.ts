// Role rows as the store writes them, inside its transactions (target §11): one row per party and place or thing, put
// or removed; the rows the system writes, by one function (`systemRow`: the owner's `(Pi, owner, Admin)` with the owner
// flag, a maker's `(W or T, maker, Admin)` in the make's commit, a session's own agents' `(S, agent:S, Editor)`); and a
// setup agent's session made Private in the same commit when `agent:S` gets a role outside S (whoever may send to S's
// agent could act through that role). And where a party may be named (decision 162): a workspace-managed group only at
// or below its managing workspace; never the owner's own row at Pi, which only the flag changes. None checks a caller:
// a checked write's check is the store's (`checks.ts`); these read the caches by key at the write's turn and throw
// `invalid` with a message people see.

import {
	invalid,
	type PartyKey,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Reads } from "./caches.ts";
import { type ManagedBy, type Party, partyKey, type Source, type SystemRow, sessionOf, sourceKey } from "./contract.ts";
import { messages } from "./messages.ts";
import { admin, editor, type Role } from "./rungs.ts";
import { NO_PARENT, type Tables } from "./tables.ts";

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
 * or a session's agents; other makers, a plugin or the server, get none), a session's own agents'.
 */
export type SystemRowOf =
	| { readonly kind: "owner"; readonly pi: WorkspaceId; readonly person: Party & { readonly kind: "person" } }
	| { readonly kind: "maker"; readonly at: ThingOrWorkspaceId; readonly by: Source }
	| { readonly kind: "own-agents"; readonly session: WorkspaceId };

/** The role writes of one store object. */
export class RoleWrites {
	readonly #t: Tables;
	readonly #c: Reads;

	constructor(t: Tables, c: Reads) {
		this.#t = t;
		this.#c = c;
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
		});
		if (party.kind === "agent" && role !== "none") await this.#privateOutside(tx, party.session, at);
		return null;
	}

	/** Removes `party`'s row at `at`, if any. */
	remove(tx: Tx, at: ThingOrWorkspaceId, party: Party): null {
		tx.delete(this.#t.roles, { at, partyKey: partyKey(party) });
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

	/** Makes `session` Private when `at` (a place, or a thing's place) is not `session` itself. */
	async #privateOutside(tx: Tx, session: string, at: ThingOrWorkspaceId): Promise<void> {
		if (at === session) return;
		const place =
			(await tx.get(this.#t.workspaces, { workspace: at as WorkspaceId })) === undefined
				? this.#c.links
						.index("byThing")
						.get(at as ThingId)
						.values()
						.next().value?.workspace
				: (at as WorkspaceId);
		if (place === session) return;
		const line = await tx.get(this.#t.workspaces, { workspace: session as WorkspaceId });
		if (line !== undefined && !line.private)
			tx.update(this.#t.workspaces, { workspace: line.workspace }, { private: true });
	}
}

/** A row the system writes: its party's `role` at `at`, written and set by the system as `as`. */
function systemRowArgs(at: ThingOrWorkspaceId, party: Party, role: Role, as: SystemRow): RoleRowArgs {
	const system: Source = { kind: "system", as };
	return { at, party, role, extras: [], source: system, by: system };
}

/** The party who made something as `by`: a person, or a session's agents; none for a plugin or the server. */
export function makerParty(by: Source): Party | undefined {
	switch (by.kind) {
		case "person":
			return { kind: "person", person: by.person };
		case "agent":
			return { kind: "agent", session: by.session };
		default:
			return undefined;
	}
}

/**
 * Throws why `party` may not be given a row at `workspace` (or on a thing there): a workspace-managed group outside its
 * subtree (decision 162); the owner's own row at Pi (only the owner flag changes it).
 */
export function roleRowRefusal(
	c: Pick<Reads, "groups" | "persons" | "workspaces">,
	workspace: WorkspaceId,
	party: Party,
	onThing: boolean,
): void {
	if (party.kind === "group") {
		const group = c.groups.get({ group: party.group });
		if (group !== undefined && !usableAt(c, workspace, group.managedBy)) throw outsideSubtree(party, workspace);
	}
	if (
		!onThing &&
		party.kind === "person" &&
		c.persons.get({ person: party.person })?.owner === 1 &&
		c.workspaces.get({ workspace })?.parent === NO_PARENT
	) {
		throw invalid("args", `things: ${partyKey(party)}'s role in Pi is the owner's`, {
			message: messages.message("ownerRow"),
		});
	}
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

/** The refusal of `party`, a group a workspace manages, where that workspace is not on `workspace`'s path. */
export function outsideSubtree(party: Party, workspace: WorkspaceId): Error {
	return invalid("args", `things: ${partyKey(party)} is managed by another workspace: not usable in ${workspace}`, {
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
