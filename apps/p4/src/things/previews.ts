// The confirmations' previews (target §10, §11, §14), lists the World keeps live while a sheet holds them: what a
// newcomer coming in by an invite link would get (`InvitePreview`: each thing the inviter is let in on with the people
// ticks the link's row and its group's rows give, `AccessRules.invitePreview`'s walk and rule (c)), the things a
// place's own agents work on that an invite sheet shows apart (`InviteAgents`, the same whatever the link), and the
// parties Private would stop coming in (`PrivatePreview`: those with a role there whose role were none with rows from
// above stopping there, `whenPrivateRole`); and a value: what a party would have without its row on a Share list's
// target (`PartyInherited`, an editable party sheet's "Use inherited"). Each for a Share holder (Admin) at its
// workspace (the objects' admission; a list of anyone else is empty), computed from the caches like Share's list; the
// World asks each again when what it reads may have changed: anything available at its workspace, presence (a role
// row, a group, a member) or a name anywhere (`world.ts`). Few are held at once: one per open sheet. A move's
// preview reads its report from the store instead (`move-preview.ts`); the World only tells it when to read again
// (its pulse, `MovePulseSource`).

import {
	type GroupId,
	isChordError,
	type KindName,
	type PartyKey,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { allOf, permitted, shareCheck } from "./checks.ts";
import { type Caller, partyOf } from "./contract.ts";
import { inviteRefusal, makeCheck } from "./invites.ts";
import { labelled, labelOf } from "./labels.ts";
import { hereOf, type ListReads, onThing, personOf } from "./list-rows.ts";
import type { AgentsThing, PreviewedThing, PrivateLeaving } from "./lists.ts";
import type { Rung } from "./rungs.ts";
import type { Computed, ComputedValue } from "./world-rows.ts";

/** Which invite preview: the link's workspace, its target (`""`: the workspace), rung and group (`""`: none). */
export type InvitePreviewSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly thing: ThingId | "";
	readonly role: Rung;
	readonly group: GroupId | "";
};

/** Which agents' things: the place and the interface. */
export type InviteAgentsSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly agentsOn: KindName;
};

/** Which Private preview: the place. */
export type PrivatePreviewSource = { readonly workspace: WorkspaceId; readonly asker: Caller };

/** No rows: the caller holds no Share there, or may not make such a link. */
const NOTHING: Computed<never> = { rows: [], rowOf: () => undefined };

/**
 * What a newcomer coming in by `source`'s link would get (see the file's head), for a caller who may make it: the
 * link's own check (Share there, Admin on its thing, the group's manager) and its structure (a thing available there, a
 * group usable there), as `Workspace.invite` checks them; else nothing.
 */
export function invitePreview(r: ListReads, source: InvitePreviewSource): Computed<PreviewedThing> {
	const { workspace, asker, role } = source;
	const target = source.thing === "" ? undefined : source.thing;
	const group = source.group === "" ? undefined : source.group;
	const permission = permitted(asker, (c) => allOf(shareCheck({ workspace, thing: target }, c), makeCheck(group, c)));
	if (permission !== undefined && !permission.allowed(r.rules)) return NOTHING;
	try {
		inviteRefusal(r.c, { workspace, target, group });
	} catch (error) {
		// A link the write would refuse previews nothing: no thing named, no group usable here.
		if (isChordError(error)) return NOTHING;
		throw error;
	}
	const { things } = r.rules.invitePreview(
		workspace,
		{ target, role, group, agentsOn: undefined },
		r.rules.who(asker),
	);
	// Not patched by key: asked again whole (`world.ts`).
	return { rows: things, rowOf: () => undefined };
}

/** The things implementing `source.agentsOn` its place's own agents work on (see the file's head), for a Share holder. */
export function inviteAgents(r: ListReads, { workspace, asker, agentsOn }: InviteAgentsSource): Computed<AgentsThing> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined || !here.own.ticks.includes("share")) return NOTHING;
	const rows = r.rules.agentsHere(workspace, agentsOn, here.who).map((thing) => ({ thing }));
	return { rows, rowOf: () => undefined };
}

/**
 * The parties with a row on the path to `source`'s workspace whose role there were none were it Private (see the
 * file's head), each with its rung now, named under the hidden-names rule; for a Share holder there.
 */
export function privateLeaving(r: ListReads, { workspace, asker }: PrivatePreviewSource): Computed<PrivateLeaving> {
	const here = hereOf(r, workspace, asker);
	if (here === undefined || !here.own.ticks.includes("share")) return NOTHING;
	const keys = new Set<PartyKey>();
	for (const at of here.depths.keys())
		for (const row of r.c.roles.index("here").get(at).values()) keys.add(row.partyKey);
	const rows: PrivateLeaving[] = [];
	for (const key of keys) {
		const parties = r.rules.partiesOfKey(key);
		const role = r.rules.shareRole(parties, workspace, undefined);
		if (role.role === "none") continue;
		if (r.rules.whenPrivateRole(parties, workspace, undefined).role !== "none") continue;
		const party = partyOf(key);
		const label = party.kind === "person" ? labelled(personOf(r.c, party)) : labelOf(r, party, here.who);
		if (label === undefined) continue;
		rows.push({ partyKey: key, party, name: label.label, unnamed: label.unnamed, role: role.role });
	}
	return { rows, rowOf: () => undefined };
}

/** Which party's inherited role: the list's workspace, its thing (`""`: none), the party. */
export type InheritedSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly thing: ThingId | "";
	readonly party: PartyKey;
};

/** What a party would have without its own row on a Share list's target (see `PartyInherited`). */
export type Inherited = { readonly role: Rung; readonly from: WorkspaceId } | null;

/**
 * What `source.party` would have at its workspace, or on its thing there, without its own row on that target: its
 * rung from above and where the row deciding it sits (`null`: nothing from above), as Share's row has it
 * (`inheritedRole`); `null` too for a caller not present there or a thing not shown to them there.
 */
export function partyInherited(r: ListReads, source: InheritedSource): ComputedValue<Inherited> {
	const here = hereOf(r, source.workspace, source.asker);
	const on = here === undefined || source.thing === "" ? undefined : onThing(r, here, source.thing);
	if (here === undefined || (source.thing !== "" && on === undefined)) return { value: null, named: [] };
	const answer = r.rules.inheritedRole(r.rules.partiesOfKey(source.party), source.workspace, on);
	const value =
		answer.role === "none" || answer.decided === null
			? null
			: { role: answer.role, from: answer.decided.at as WorkspaceId };
	return { value, named: [] };
}

/**
 * Which move's pulse (`MovePreview`): the workspace moved (where it is filed), where it would go, for whom. Its value is
 * only a count of the World's asks: each tells its preview to read the whole report again (`world.ts`, `#movePulses`).
 */
export type MovePulseSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly to: WorkspaceId;
};
