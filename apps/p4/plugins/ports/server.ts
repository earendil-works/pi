// The ports plugin on the server: the forward carriers registry (`ForwardCarriers`, `contract.server.ts`), keyed by
// machine kind.

import { defineFacet, keyedEntries } from "@earendil-works/p4/v1";
import { ForwardCarriers } from "./contract.server.ts";

export default defineFacet((host) => {
	host.serve(ForwardCarriers, {
		compose: (table, { report }) =>
			keyedEntries(
				table,
				(carriers) => Object.fromEntries(carriers.map((carrier) => [carrier.kind, carrier])),
				report,
			),
	});
});
