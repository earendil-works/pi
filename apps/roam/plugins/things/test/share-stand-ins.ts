// Share's page tests' parts on page stand-ins (`things-stand-ins.tsx`: the things probe's `share` and `share-thing`):
// a party's row as Share lists it, seeded as the test's people of a place or a thing (`StandInShareRow`); the invite
// sheet's agents' machines as the case answers them (`InviteAgents`).

import {
	AgentsThing,
	allow,
	constant,
	InviteAgents,
	ordered,
	type Party,
	partyKey,
	type ShareRow,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type StandIn, type StandInShareRow, standInRows } from "@earendil-works/pi-roam/v1/testing/page";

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
		elevation: null,
	};
}

/** The place's own agents working on `agents` (none: no session), the invite sheet's machines (`InviteAgents`). */
export function inviteAgents(agents: readonly ThingId[]): StandIn {
	const working = standInRows(
		"invite-agents",
		ordered(AgentsThing, { key: ["thing"] }),
		agents.map((thing) => ({ thing })),
	);
	return {
		serve: (host) => {
			working.serve(host);
			host.serve(
				InviteAgents,
				(_params, _principal, _admitted, self) => ({ agents: working.list(self, "agents").value }),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}
