// Share's page tests' parts on page stand-ins (`things-stand-ins.tsx`: the things probe's `share` and `share-thing`):
// a party's row as Share lists it, seeded as the test's people of a place or a thing (`StandInShareRow`); a link's
// previews and the invite sheet's agents' machines as the case answers them (`InvitePreview`, `InviteAgents`).

import {
	AgentsThing,
	allow,
	constant,
	InviteAgents,
	InvitePreview,
	ordered,
	type Party,
	PreviewedThing,
	partyKey,
	type ShareRow,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type StandIn, type StandInShareRow, standInRows } from "@earendil-works/p4/v1/testing/page";

/**
 * Party `party`'s row named `name`: rung `role`, set at `from` (`null`: here, its own row here), by the place's maker (by
 * the system as an owner's for an `owner`).
 */
export function shareRow(
	party: Party,
	name: string,
	role: ShareRow["role"],
	from: WorkspaceId | null,
	options: { readonly owner?: boolean } = {},
): StandInShareRow {
	const owner = options.owner ?? false;
	return {
		partyKey: partyKey(party),
		party,
		name,
		unnamed: false,
		role,
		extras: [],
		from,
		by: { kind: "system", as: owner ? "owner" : "maker" },
		set: role,
		rowHere: from === null,
		opens: true,
		extrasHere: [],
		owner,
	};
}

/** An invite's preview's things in its order: by thing. */
const PreviewedThingOrder = ordered(PreviewedThing, { key: ["thing"] });

/** A preview's key in `invitePreviews`' table: the link's rung, its thing (`""`: this place) and its group (`""`: none). */
export const previewKey = (role: string, thing = "", group = "") => `${role} ${thing} ${group}`;

/**
 * Each link's preview by `table`, per `previewKey` (a link it doesn't name previews nothing); the place's own agents
 * working on `agents` (none: no session), the same whatever the link.
 */
export function invitePreviews(
	table: Readonly<Record<string, readonly PreviewedThing[]>>,
	agents: readonly ThingId[] = [],
): StandIn {
	const lists = new Map(
		Object.entries(table).map(([name, rows], at) => [name, standInRows(`preview-${at}`, PreviewedThingOrder, rows)]),
	);
	const none = standInRows("preview-none", PreviewedThingOrder, []);
	const working = standInRows(
		"invite-agents",
		ordered(AgentsThing, { key: ["thing"] }),
		agents.map((thing) => ({ thing })),
	);
	return {
		serve: (host) => {
			for (const list of lists.values()) list.serve(host);
			none.serve(host);
			working.serve(host);
			host.serve(
				InviteAgents,
				(_params, _principal, _admitted, self) => ({ agents: working.list(self, "agents").value }),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				InvitePreview,
				({ thing, role, group }, _principal, _admitted, self) => ({
					things: (lists.get(previewKey(role, thing, group)) ?? none).list(self, "things").value,
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}
