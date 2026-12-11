// The things plugin's server facet: the extension point for additional people and groups in the party picker.

import { defineFacet, orderedEntries } from "@earendil-works/p4/v1";
import { PartyPickerCandidates } from "./contract.server.ts";

export default defineFacet((host) => {
	host.serve(PartyPickerCandidates, {
		compose: (table) => orderedEntries(table, (source) => (source === undefined ? undefined : [source])),
	});
});
