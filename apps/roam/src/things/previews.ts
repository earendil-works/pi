// The confirmations' previews (target §10, §11, §14), lists the World keeps live while a sheet holds them: the things a
// place's own agents work on that an invite sheet shows apart (`InviteAgents`, the same whatever the link), and the
// parties Private would stop coming in (`PrivatePreview`: those with a role there whose role were none with rows from
// above stopping there, `whenPrivateRole`); and a value: what a party would have without its row on a Share list's
// target (`PartyInherited`, an editable party sheet's "Use inherited"). Each for a Share holder (Admin) at its
// workspace (the objects' admission; a list of anyone else is empty), computed from the caches like Share's list; the
// World asks each again when what it reads may have changed: anything available at its workspace, presence (a role
// row, a group, a member) or a name anywhere (`world.ts`). Few are held at once: one per open sheet. A move's
// preview reads its report from the store instead (`move-preview.ts`); the World only tells it when to read again
// (`pulses.ts`).

import type { KindName, PartyKey, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Caller, partyOf } from "./contract.ts";
import { labelled, labelOf } from "./labels.ts";
import { hereOf, type ListReads, onThing, personOf } from "./list-rows.ts";
import type { AgentsThing, InheritedRole, PrivateLeaving } from "./lists.ts";
import type { Computed, ComputedValue } from "./world-rows.ts";

/** Which agents' things: the place and the interface. */
export type InviteAgentsSource = {
	readonly workspace: WorkspaceId;
	readonly asker: Caller;
	readonly agentsOn: KindName;
};

/** Which Private preview: the place. */
export type PrivatePreviewSource = { readonly workspace: WorkspaceId; readonly asker: Caller };

/** No rows: the caller holds no Share there. */
const NOTHING: Computed<never> = { rows: [], rowOf: () => undefined };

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

/**
 * What `source.party` would have at its workspace, or on its thing there, without its own row on that target: its
 * rung and where the row deciding it sits (`InheritedRole`: a workspace, or `null` for a row on the thing itself, a
 * group's), as Share's row has it (`inheritedRole`); `null` for nothing, and for a caller not present there or a thing
 * not shown to them there.
 */
export function partyInherited(r: ListReads, source: InheritedSource): ComputedValue<InheritedRole> {
	const here = hereOf(r, source.workspace, source.asker);
	const on = here === undefined || source.thing === "" ? undefined : onThing(r, here, source.thing);
	if (here === undefined || (source.thing !== "" && on === undefined)) return NO_INHERITED;
	const answer = r.rules.inheritedRole(r.rules.partiesOfKey(source.party), source.workspace, on);
	if (answer.role === "none" || answer.decided === null) return NO_INHERITED;
	const { at } = answer.decided;
	// The walks keep places as text (`role-at.ts`); a deciding row not on the thing is on a workspace of its path.
	return { value: { role: answer.role, from: at === source.thing ? null : (at as WorkspaceId) }, named: [] };
}

/** Nothing inherited. */
const NO_INHERITED: ComputedValue<InheritedRole> = { value: null, named: [] };
