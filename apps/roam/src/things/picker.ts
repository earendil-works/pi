// What the people picker offers (target §10, §14): the persons, groups and sessions' agents with a role in a workspace
// where the caller is present (a role there: rows come down, None rows and Private places stop them), plus, for a role
// in a workspace, the groups that workspace manages, also when they have a role nowhere; an owner every person and
// group, and the agents as anyone else gets them. Roster groups are held out until their source has synced.
// Anyone else comes by an invite link. The write checks the same offering at its turn (`tx.check`), except that
// saved group grants remain editable if their roster loses its verification (`rosterGrantRefusal`).
//
// A picker's rows by purpose: "people", every person and group offered (including the enrolled rosters; a group a
// workspace manages only at or below it, where its role row is allowed), and
// "inviteGroup", the groups an invite from here may join (`inviteGroupRows`): whole lists the World keeps live
// (`pickerList`, asked again by every commit that changes who is present anywhere, the page filtering by words).
// The sessions' agents (`agentsList`) are a live World view too, but paged on the wire (tens of thousands in a team):
// found from the caller's own places (the agents' rows on the workspaces on their paths from Pi and below them), never
// by walking every session, offered all at once over those rows (`agents-offer.ts`: no walk per place of the
// caller's); newest first, or by folded name from what is searched; a name searched matches only the agents the
// reader may name (an agent offered but not named is in the list unsearched only: its session's name is no field the
// reader sees).

import type { GroupId, ManagedByKey, PartyKey, PersonId, Role, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Asks, Who } from "./access-rules.ts";
import { type AgentGrant, offeredAgents } from "./agents-offer.ts";
import { groupMemberCount } from "./all-groups.ts";
import type { GroupLine, Reads, WorkspaceLine } from "./caches.ts";
import {
	AGENT_KEY_PREFIX,
	type Caller,
	groupRosterPlugin,
	type ManagedBy,
	managedByKey,
	managedByOf,
	type Party,
	partyKey,
	partyOf,
} from "./contract.ts";
import { foldName } from "./fold.ts";
import { agentLabel } from "./labels.ts";
import type { ListReads } from "./list-rows.ts";
import type { AgentPickRow, PickerRow } from "./lists.ts";
import { unverifiedRosterGroup } from "./plugin-groups.ts";
import { usableAt } from "./role-rows.ts";
import { NO_PARENT } from "./tables.ts";
import type { Computed, RowKey } from "./world-rows.ts";

/**
 * Whether the picker offers `caller` the party `party` in `workspace` (none: a group's page): an owner any person or
 * group that exists (read by key: what the owner's list holds); a group `workspace` manages; else a party with a role
 * where the caller has one (`AccessRules.offers`: keyed reads, never the tree below the caller).
 */
export function offers(
	asks: Asks,
	{ workspace, caller, party }: { readonly workspace?: WorkspaceId; readonly caller: Caller; readonly party: Party },
): boolean {
	const reads = asks.reads;
	const owner = caller.kind === "person" && reads.persons.get({ person: caller.person })?.owner === 1;
	if (owner && party.kind === "person") return reads.persons.get({ person: party.person }) !== undefined;
	if (owner && party.kind === "group") return reads.groups.get({ group: party.group }) !== undefined;
	const key = partyKey(party);
	if (workspace !== undefined && party.kind === "group" && managesGroup(reads, workspace, party.group)) return true;
	return asks.offers(asks.offering(asks.who(caller)), key);
}

/** Whether `workspace` manages group `group` (one of its own groups). */
export function managesGroup(reads: Reads, workspace: WorkspaceId, group: GroupId): boolean {
	return reads.groups.get({ group })?.managedByKey === managedByKey({ kind: "workspace", workspace });
}

/** Which whole picker (`PickerList`): its purpose, in which workspace, for whom. */
export type PickerSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly purpose: "people" | "inviteGroup";
};

/** Which agents list (`AgentsPicker`): in which workspace, for whom, what was searched (as typed). */
export type AgentsSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly query: string;
	readonly parent?: WorkspaceId;
};

/**
 * The rows of `source`'s picker, whole (see the file's head), and a party's row by key over the same offering (a
 * name's change patches it). Counted: `counted`, each person or group line read.
 */
export function pickerList(r: ListReads, source: PickerSource, counted: () => void): Computed<PickerRow> {
	const { workspace, asker, purpose } = source;
	if (purpose === "inviteGroup") {
		const rows = inviteGroupRows(r, workspace, asker);
		const byKey = new Map(rows.map((row) => [row.partyKey, row]));
		// A picker is keyed by party keys.
		return {
			rows,
			rowOf: (key) => {
				const party = byKey.get(key as PartyKey)?.party;
				return party?.kind === "group" ? groupRowOf(r, party.group) : undefined;
			},
		};
	}
	const who = r.rules.who(asker);
	// An owner every person and group; anyone else what the rule offers them, the topmost of their places found once.
	const offering = who.entries?.owner === true ? undefined : r.rules.offering(who);
	const offered = (key: PartyKey) => offering === undefined || r.rules.offers(offering, key);
	const managedHere = managedByKey({ kind: "workspace", workspace });
	const offeredGroup = (row: GroupLine) => {
		if (unverifiedRosterGroup(row, r.verifiedGroupSource)) return undefined;
		// A group a workspace manages is usable only at or below it: never offered where its role row would be refused.
		if (!usableAt(r.c, workspace, row.managedBy)) return undefined;
		const shown = groupRow(row);
		const met = offered(shown.partyKey);
		// This workspace's own groups are offered even with no role anywhere.
		if (!met && row.managedByKey !== managedHere) return undefined;
		const meeting = met ? "met" : "none";
		return r.rules.groupAccess(row.group, who, { kind: meeting }) === "none"
			? shown
			: { ...shown, members: groupMemberCount(r.c, row.group) };
	};
	const rowOf = (key: PartyKey): PickerRow | undefined => {
		const party = partyOf(key);
		if (party.kind === "person") return offered(key) ? personRowOf(r, party.person) : undefined;
		if (party.kind !== "group") return undefined;
		const row = r.c.groups.get({ group: party.group });
		return row === undefined ? undefined : offeredGroup(row);
	};
	const rows: PickerRow[] = [];
	for (const { person, name } of r.c.persons.rows()) {
		counted();
		if (offered(partyKey({ kind: "person", person }))) rows.push(personRow(person, name));
	}
	for (const row of r.c.groups.rows()) {
		counted();
		const shown = offeredGroup(row);
		if (shown !== undefined) rows.push(shown);
	}
	// A picker is keyed by party keys.
	return { rows, rowOf: (key) => rowOf(key as PartyKey) };
}

/**
 * The groups an invite from `workspace` may join, for `asker` (`PickerList`'s `inviteGroup`; target §10): those
 * managed by `workspace` or a workspace above it whose manager check they pass (Share, Admin, at the managing
 * workspace: O(depth) walks, memoized), for an owner also those `people` manage; a provider's or a plugin's never.
 */
export function inviteGroupRows(r: ListReads, workspace: WorkspaceId, asker: Caller): PickerRow[] {
	const who = r.rules.who(asker);
	const managers: ManagedByKey[] = [];
	for (let at = workspace; at !== NO_PARENT; at = r.c.workspaces.get({ workspace: at })?.parent ?? NO_PARENT) {
		const by: ManagedBy = { kind: "workspace", workspace: at };
		if (r.rules.manages(by, who, new Set())) managers.push(managedByKey(by));
	}
	if (who.entries?.owner === true) managers.push(managedByKey({ kind: "people" }));
	const rows: PickerRow[] = [];
	for (const key of managers) {
		for (const row of r.c.groups.index("ofManager").get(key).values()) rows.push(groupRow(row));
	}
	return rows;
}

/** A group's picker row. */
function groupRow(row: {
	readonly group: GroupId;
	readonly name: string;
	readonly managedByKey: ManagedByKey;
}): PickerRow {
	const { group, name } = row;
	const party = { kind: "group", group } as const;
	const manager = managedByOf(row.managedByKey);
	const rosterPlugin = manager.kind === "provider" ? groupRosterPlugin(manager.name) : undefined;
	return {
		partyKey: partyKey(party),
		party,
		name,
		unnamed: false,
		...(rosterPlugin === undefined ? {} : { rosterPlugin }),
	};
}

/** Person `person`'s picker row now (`undefined`: gone). */
function personRowOf(r: ListReads, person: PersonId): PickerRow | undefined {
	const row = r.c.persons.get({ person });
	return row === undefined ? undefined : personRow(person, row.name);
}

/** The picker row of `group` now (`undefined`: gone). */
function groupRowOf(r: ListReads, group: GroupId): PickerRow | undefined {
	const row = r.c.groups.get({ group });
	return row === undefined ? undefined : groupRow(row);
}

/** A person's picker row. */
function personRow(person: PersonId, name: string): PickerRow {
	const party: Party = { kind: "person", person };
	return { partyKey: partyKey(party), party, name, unnamed: false };
}

/** The folded prefix an agents list searches for (`""`: nothing searched, the list newest first). */
function searchedPrefix(source: Pick<AgentsSource, "query">): string {
	return foldName(source.query.trim());
}

/** Whether an agents list is newest first (nothing searched): a session's activity moves its rows (`world.ts`). */
export function newestFirst(source: Pick<AgentsSource, "query">): boolean {
	return searchedPrefix(source) === "";
}

type AgentFilter = { readonly prefix: string; readonly parent?: WorkspaceId };

/**
 * The agents `source`'s caller is offered, whole for the World's view (paged on the wire), and an agent's row by key
 * (a session active patches it; a session made, removed or renamed is a presence change, which asks the list whole):
 * candidates are the agents with a role row on a workspace on the caller's places' paths from Pi or below them (a row
 * on a thing never makes its party present at a workspace: none is read), so a session outside the caller's reach is
 * never read; a query matches named sessions by title or, without a parent filter, by workspace name; offered as
 * `AccessRules.offers` offers, decided for all of them at once over those rows (`offeredAgents`: no walk per place of
 * the caller's). Counted: `counted`, each agent's session line read (once an agent).
 */
export function agentsList(r: ListReads, source: AgentsSource, counted: () => void): Computed<AgentPickRow> {
	const filter = { prefix: searchedPrefix(source), parent: source.parent };
	const who = r.rules.who(source.asker);
	const offering = r.rules.offering(who);
	const { grants, sessions } = agentGrants(r, offering.roots, filter, counted);
	const rows: AgentPickRow[] = [];
	for (const key of offeredAgents(r, offering, grants)) {
		const row = agentRowOf(r, who, key, sessions.get(key)!, filter);
		if (row !== undefined) rows.push(row);
	}
	return { rows, rowOf: listedRowOf(r, who, filter, new Set(rows.map(({ partyKey }) => partyKey))) };
}

/**
 * The role rows and elevations (as Admin rows) of the agents whose session the list may show (`sessionLine`), on the
 * workspaces on `roots`' paths from Pi (a row above a root comes down to it) and below them, by party key, with each
 * one's session line. Counted: `counted`, each agent's session line read (once an agent, however many rows it has).
 */
function agentGrants(
	r: ListReads,
	roots: readonly WorkspaceLine[],
	filter: AgentFilter,
	counted: () => void,
): { readonly grants: Map<PartyKey, AgentGrant[]>; readonly sessions: Map<PartyKey, WorkspaceLine> } {
	const grants = new Map<PartyKey, AgentGrant[]>();
	const sessions = new Map<PartyKey, WorkspaceLine>();
	// Each agent's session asked once: an agent whose session the list doesn't show is passed over after.
	const passed = new Set<PartyKey>();
	const visited = new Set<WorkspaceId>();
	const grant = (line: WorkspaceLine, key: PartyKey, role: Role) => {
		if (!key.startsWith(AGENT_KEY_PREFIX) || passed.has(key)) return;
		const rows = grants.get(key);
		if (rows !== undefined) {
			rows.push({ line, role });
			return;
		}
		counted();
		const session = sessionLine(r, key, filter);
		if (session === undefined) passed.add(key);
		else {
			sessions.set(key, session);
			grants.set(key, [{ line, role }]);
		}
	};
	const place = (line: WorkspaceLine) => {
		if (visited.has(line.workspace)) return;
		visited.add(line.workspace);
		for (const { partyKey: key, role } of r.c.roles.index("here").get(line.workspace).values())
			grant(line, key, role);
		// An elevation counts as an Admin row there (target §11, "Elevations").
		for (const { partyKey: key } of r.c.elevations.index("here").get(line.workspace).values())
			grant(line, key, "admin");
	};
	for (const root of roots) {
		for (let at = root.parent; at !== NO_PARENT; ) {
			const line = r.c.workspaces.get({ workspace: at });
			if (line === undefined) break;
			place(line);
			at = line.parent;
		}
		for (const line of r.c.workspaces.index("under").get(root.pathText).values()) place(line);
	}
	return { grants, sessions };
}

/**
 * The row function a list's patches use (a session active): the row of an agent the list shows (`listed`) now, none
 * for any other (a patch comes only while nothing the list's computation read changed: a presence change asks it
 * whole, so an agent not listed stays so until then). Made apart, so it keeps the listed keys alone, none of the
 * computation's rows or places.
 */
function listedRowOf(
	r: ListReads,
	who: Who,
	filter: AgentFilter,
	listed: ReadonlySet<PartyKey>,
): (key: RowKey) => AgentPickRow | undefined {
	return (key) => {
		if (!listed.has(key as PartyKey)) return undefined;
		const line = sessionLine(r, key as PartyKey, filter);
		return line === undefined ? undefined : agentRowOf(r, who, key as PartyKey, line, filter);
	};
}

/**
 * The line of the session agent party `key` names, when the list may show it: live, of a kind putting in its agent,
 * with the requested parent and folded session title or workspace name.
 */
function sessionLine(r: ListReads, key: PartyKey, { prefix, parent }: AgentFilter): WorkspaceLine | undefined {
	const party = partyOf(key);
	if (party.kind !== "agent") return undefined;
	// A session's agents' party names the session, whose workspace id is the same id.
	const line = r.c.workspaces.get({ workspace: party.session as string as WorkspaceId });
	if (line === undefined || r.rules.catalog().workspaceKind(line.kind)?.agent !== true) return undefined;
	if (parent !== undefined && line.parent !== parent) return undefined;
	if (prefix === "" || line.sort.startsWith(prefix)) return line;
	if (parent !== undefined) return undefined;
	const place = r.c.workspaces.get({ workspace: line.parent });
	return place !== undefined && place.parent !== NO_PARENT && place.sort.startsWith(prefix) ? line : undefined;
}

/**
 * Agent party `key`'s row, its session's line `line` (`sessionLine`'s), searched by folded `prefix` (`""`: newest
 * first), or `undefined` for a name searched and the agent unnamed (a name searched matches only the agents the reader
 * may name: an unnamed one's session name is no field they see).
 */
function agentRowOf(
	r: ListReads,
	who: Who,
	key: PartyKey,
	line: WorkspaceLine,
	{ prefix, parent }: AgentFilter,
): AgentPickRow | undefined {
	const party = partyOf(key);
	const label = agentLabel(r.rules, line, who);
	// The hidden-names rule also covers the session's time and location. A search or workspace filter must not reveal either.
	if (label.unnamed && (prefix !== "" || parent !== undefined)) return undefined;
	const place = label.unnamed ? undefined : r.c.workspaces.get({ workspace: line.parent });
	const shown = {
		partyKey: key,
		party,
		name: label.label,
		unnamed: label.unnamed,
		...(label.unnamed ? {} : { madeAt: line.madeAt }),
		...(place === undefined
			? {}
			: { place: { workspace: place.workspace, name: place.parent === NO_PARENT ? "" : place.name } }),
	};
	if (prefix === "") return { ...shown, rank: -line.touchedAt, sort: "" };
	return { ...shown, rank: 0, sort: line.sort };
}
