// A workspace's invite links as Share lists them for its Admins (target §10, §18; `InviteLinks`): every link made
// there that is open (neither used up nor expired), or used up or expired with people it brought still here (kept for
// its revoke, which takes back what it gave; a revoked one is gone from the table), and whose thing, for a link to one,
// is available there (one moved away, archived or hidden there is left out, unredeemable, until it comes back), each
// with the rung it gives, its target (the workspace, or one thing there, named), its uses, the group it joins, its
// expiry and who made it. One open link's people are a list of their own (`InviteLink`, held while its sheet shows):
// the persons a revoke with `removePeople` takes something from (whose role rows or group memberships it wrote: the
// roles' and group members' caches' indexes by source) and the persons it made (the persons' cache's index by maker),
// each saying whether such a revoke removes them from the Pi (`goes`: made by the link, and nothing at a live place
// names them: the cleanup's rule, `givenByAnother`, over the World's live rows; a role at an archived place goes with
// them). Whole and live: the World asks them again when a link or one of its rows changes there, when what is
// available there changes (a place reached), when a name they show changes (a membership's change relabels its
// person), when a role row of a person a link's people show changes anywhere (whether they go), and when a link
// expires (`world.ts`). A place's links are few.

import type { PartyKey, PersonId, SourceKey, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { InviteLine, PersonLine } from "./caches.ts";
import { givenByAnother } from "./cleanup.ts";
import { type Caller, partyKey, sourceKey } from "./contract.ts";
import { type Here, hereOf, type ListReads, opensHere, setterOf, shareByOf } from "./list-rows.ts";
import type { LinkPerson, LinkRow, PiLinkRow } from "./lists.ts";
import { type InviteId, linkOpen, NO_TARGET } from "./people.ts";
import type { Computed } from "./world-rows.ts";

/** Which links list: whose workspace, for whom. */
export type InviteLinksSource = { readonly workspace: WorkspaceId; readonly asker: Caller };

/** No rows: the caller holds no Share there. */
const NOTHING: Computed<never> = { rows: [], rowOf: () => undefined };

/** The links of `source`'s workspace (open, or closed with people), for a Share holder (Admin) there; none else. */
export function inviteLinks(r: ListReads, { workspace, asker }: InviteLinksSource): Computed<LinkRow> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined || !here.own.ticks.includes("share")) return NOTHING;
	const now = r.now();
	const rows: LinkRow[] = [];
	// Who made each link shown: their label's change (a rename, the reader coming to see an agent) asks it again.
	const named = new Set<PartyKey>();
	for (const link of r.c.invites.index("here").get(workspace).values()) {
		if (link.target !== NO_TARGET && !here.access.things.has(link.target)) continue;
		if (!linkOpen(link, now) && !broughtAny(r, link)) continue;
		rows.push(linkRow(r, link, here));
		for (const maker of setterOf(link.by)) named.add(maker);
	}
	// Not patched by key: asked again whole (`world.ts`).
	return { rows, rowOf: () => undefined, named };
}

/** `link` as Share's links list shows it to the caller of `here`. */
function linkRow(r: ListReads, link: InviteLine, here: Here): LinkRow {
	const target = link.target === NO_TARGET ? null : thingNamed(r, link.target);
	const group = link.group === "" ? undefined : r.c.groups.get({ group: link.group });
	return {
		invite: link.invite,
		note: link.note,
		role: link.role,
		target,
		uses: link.uses,
		used: link.used,
		group: group === undefined ? null : { group: group.group, name: group.name },
		expiresAt: link.expiresAt,
		by: shareByOf(r, link.by, here.who),
	};
}

/**
 * The people `link` brought, as the caller of `here` sees them: the persons whose role rows or group memberships it
 * wrote and the persons it made (what a revoke with `removePeople` takes, `Invites.revoke`; a person removed since left
 * out), each with whether their page opens here and whether such a revoke removes them from the Pi.
 */
function peopleOf(r: ListReads, link: InviteLine, here: Here): LinkPerson[] {
	const key = sourceKey({ kind: "invite", invite: link.invite });
	const brought = new Set<PersonId>();
	for (const row of r.c.roles.index("bySource").get(key).values())
		if (row.party.kind === "person") brought.add(row.party.person);
	for (const { person } of r.c.groupMembers.index("bySource").get(key).values()) brought.add(person);
	for (const { person } of r.c.persons.index("byMaker").get(key).values()) brought.add(person);
	const people: LinkPerson[] = [];
	for (const person of brought) {
		const line = r.c.persons.get({ person });
		if (line === undefined) continue;
		const opens = opensHere(r, here, { kind: "person", person });
		people.push({ person, name: line.name, opens, goes: goesWith(r, line, key) });
	}
	return people;
}

/** Which link's people: its workspace, its id, for whom. */
export type LinkPeopleSource = { readonly workspace: WorkspaceId; readonly asker: Caller; readonly invite: InviteId };

/**
 * The people link `invite` of `source`'s workspace brought (`InviteLink`, `peopleOf`), for a Share holder (Admin)
 * there while its thing, for a link to one, is available there, open or not (a used-up link's people are what its revoke
 * takes back); none for anyone else, and none for a link revoked or made elsewhere. The World asks it again
 * as it asks the links lists (`world.ts`).
 */
export function linkPeople(r: ListReads, { workspace, asker, invite }: LinkPeopleSource): Computed<LinkPerson> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined || !here.own.ticks.includes("share")) return NOTHING;
	const link = r.c.invites.get({ invite });
	if (link === undefined || link.workspace !== workspace) return NOTHING;
	if (link.target !== NO_TARGET && !here.access.things.has(link.target)) return NOTHING;
	const rows = peopleOf(r, link, here);
	// Whose role rows decide `goes`, and whose names it shows: their changes ask it again.
	const named = new Set<PartyKey>(rows.map(({ person }) => partyKey({ kind: "person", person })));
	return { rows, rowOf: () => undefined, named };
}

/** Whether `link` brought anyone still here: a role row, a group membership or a person it wrote (indexes by source). */
function broughtAny(r: ListReads, link: InviteLine): boolean {
	const key = sourceKey({ kind: "invite", invite: link.invite });
	return (
		r.c.roles.index("bySource").get(key).size > 0 ||
		r.c.groupMembers.index("bySource").get(key).size > 0 ||
		r.c.persons.index("byMaker").get(key).size > 0
	);
}

/**
 * Whether a revoke of the link with key `link` taking its people out removes `person` from the Pi: the link made them,
 * they are no owner, and no row naming them that someone else gave them is left at a live place once the link's own
 * rows go (the cleanup's rule, `Cleanup.settle`; the World's roles are the live ones).
 */
function goesWith(r: ListReads, person: PersonLine, link: SourceKey): boolean {
	if (person.madeByKey !== link || person.owner === 1) return false;
	const keeps = (row: { readonly sourceKey: SourceKey }) =>
		row.sourceKey !== link && givenByAnother(person.person, row.sourceKey);
	for (const row of r.c.groupMembers.index("byPerson").get(person.person).values()) if (keeps(row)) return false;
	const party = partyKey({ kind: "person", person: person.person });
	for (const row of r.c.roles.index("byParty").get(party).values()) if (keeps(row)) return false;
	return true;
}

/** Thing `thing`, available here, named (an invite to one thing: its name now). */
function thingNamed(r: ListReads, thing: ThingId): { readonly thing: ThingId; readonly name: string } {
	return { thing, name: r.c.things.get({ thing })!.name };
}

/** Which All invite links list: for whom (an owner; the object admits no one else). */
export type AllLinksSource = { readonly asker: Caller };

/**
 * Every open link in the Pi, for an owner (`AllInviteLinks`): each as its workspace's Share lists it to them (a Share
 * holder everywhere), with where it was made, by workspace; the World asks it again whole when any link, a row a link
 * wrote, a name or a workspace changes, and when its earliest link expires (`world.ts`). A Pi's links are few.
 */
export function allInviteLinks(r: ListReads, { asker }: AllLinksSource): Computed<PiLinkRow> {
	const now = r.now();
	const rows: PiLinkRow[] = [];
	const named = new Set<PartyKey>();
	// One `here` per workspace with links, its links in the order the table keeps them.
	const heres = new Map<WorkspaceId, Here | undefined>();
	for (const link of r.c.invites.rows()) {
		if (!linkOpen(link, now)) continue;
		if (!heres.has(link.workspace)) heres.set(link.workspace, hereOf(r, link.workspace, asker));
		const here = heres.get(link.workspace);
		if (here === undefined || !here.own.ticks.includes("share")) continue;
		if (link.target !== NO_TARGET && !here.access.things.has(link.target)) continue;
		const place = r.c.workspaces.get({ workspace: link.workspace })?.name ?? "";
		rows.push({ invite: link.invite, link: linkRow(r, link, here), workspace: link.workspace, place });
		for (const maker of setterOf(link.by)) named.add(maker);
	}
	// Not patched by key: asked again whole (`world.ts`).
	return { rows, rowOf: () => undefined, named };
}
