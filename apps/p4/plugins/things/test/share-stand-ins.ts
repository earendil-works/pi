// Share's page tests' rows on page stand-ins (`things-stand-ins.tsx`: the things probe's `share` and `share-thing`):
// a party's row as Share lists it, seeded as the test's people of a place or a thing (`StandInShareRow`).

import { type Party, partyKey, type ShareRow, type WorkspaceId } from "@earendil-works/p4/v1";
import type { StandInShareRow } from "@earendil-works/p4/v1/testing/page";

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
