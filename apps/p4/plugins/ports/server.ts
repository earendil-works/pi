// The ports plugin on the server: the forward carriers registry (`ForwardCarriers`, `contract.server.ts`), keyed by
// machine kind; the port forwards kind (`ports-kind.ts`); and a machine's forwards for its readers (`forwards-on.ts`).

import { defineFacet, keyedEntries } from "@earendil-works/p4/v1";
import { ForwardCarriers } from "./contract.server.ts";
import { serveForwardsOn } from "./forwards-on.ts";
import { servePortsKind } from "./ports-kind.ts";

export default defineFacet((host) => {
	host.serve(ForwardCarriers, {
		compose: (table, { report }) =>
			keyedEntries(
				table,
				(carriers) => Object.fromEntries(carriers.map((carrier) => [carrier.kind, carrier])),
				report,
			),
	});
	servePortsKind(host);
	serveForwardsOn(host);
});
