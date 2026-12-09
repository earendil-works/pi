// External sign-in flows and per-person attempts, shared by consumers.

import { defineFacet, type TableItem } from "@earendil-works/p4/v1";
import { type CredentialFlow, CredentialFlows } from "./contract.server.ts";
import type { FlowName } from "./contract.ts";
import { serveCredentialSignIns } from "./credential-sign-ins.ts";

export default defineFacet((host) => {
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
