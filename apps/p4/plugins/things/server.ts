// The things plugin's server facet: the party picker's contributed sources and the owners' on-demand discovery.

import { type Context, defineFacet, orderedEntries, type TableItem } from "@earendil-works/p4/v1";
import { admitOwner } from "@earendil-works/p4/v1/server";
import { type PartyPickerSource, PartyPickerSources } from "./contract.server.ts";
import { PartyPickerDiscovery, type PickerPeopleListing } from "./party-picker-discovery-contract.ts";

export default defineFacet((host) => {
	host.serve(PartyPickerSources, {
		compose: (table) => orderedEntries(table, (source) => (source === undefined ? undefined : [source])),
	});
	host.serve(
		PartyPickerDiscovery,
		(_params, _principal, _admitted, self) => {
			const sources = self.registry(PartyPickerSources);
			return { people: (ctx) => Promise.all(sources.value.map((entry) => listPeople(entry, ctx))) };
		},
		{ admit: admitOwner },
	);
});

/** Reads one source without sending its errors or extra fields to the picker. */
async function listPeople(
	{ plugin, type, value }: TableItem<PartyPickerSource>,
	context: Context,
): Promise<PickerPeopleListing> {
	const source = type === undefined ? { plugin } : { plugin, type };
	try {
		const people = await value.people(context);
		const rows = people.map(({ key, label, detail }) =>
			detail === undefined ? { key, label } : { key, label, detail },
		);
		return { source, rows };
	} catch {
		return { source, rows: null };
	}
}
