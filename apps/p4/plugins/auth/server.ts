// Auth's server facet: collects sign-in flows, serves people's attempts, and holds pending browser returns.

import { defineFacet, type TableItem } from "@earendil-works/p4/v1";
import { type CredentialFlow, CredentialFlows, OAuthReturnReceiver } from "./contract.server.ts";
import type { FlowName } from "./contract.ts";
import { serveCredentialSignIns } from "./credential-sign-ins.ts";
import { OAuthReturns } from "./oauth-returns.ts";

export default defineFacet((host, self) => {
	host.serve(OAuthReturnReceiver, {
		compose: (table, { report }) => {
			if (table.length > 1)
				report({
					message: "only Auth supplies the OAuth return receiver",
					plugins: table.map(({ plugin }) => plugin),
				});
			return table[0]?.value;
		},
	});
	self.contribute(OAuthReturnReceiver, new OAuthReturns());
	host.serve(CredentialFlows, {
		compose: (table, { report }) => {
			const flows = new Map<FlowName, TableItem<CredentialFlow>>();
			for (const { value, plugin } of table) {
				for (const flow of value) {
					const taken = flows.get(flow.flow);
					if (taken !== undefined) {
						report({ message: `"${flow.flow}" is contributed twice`, plugins: [taken.plugin, plugin] });
						continue;
					}
					flows.set(flow.flow, { value: flow, plugin });
				}
			}
			return flows;
		},
	});
	serveCredentialSignIns(host);
});
