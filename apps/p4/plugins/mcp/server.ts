// The mcp plugin on the server: the MCP server kind (`mcp-server.ts`) over its store (`store.ts`) with its one writer
// (`sign-ins.ts`) and each server's connection (`connection.ts`), its sign-in flow (`sign-in-flow.ts`), and the sign-in
// sources other plugins contribute (`McpSignInSources`, by name).

import { defineFacet, keyedEntries } from "@earendil-works/p4/v1";
import { CredentialFlows } from "@earendil-works/p4/v1/server/providers";
import { serveConnection } from "./connection.ts";
import { McpSignInSources } from "./contract.server.ts";
import { serveMcpServer } from "./mcp-server.ts";
import { mcpSignInFlow } from "./sign-in-flow.ts";
import { serveSignIns } from "./sign-ins.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host, self) => {
	host.serve(McpSignInSources, {
		// Every contribution's sources by name, the first by plugin name keeping one, a second reported.
		compose: (table, { report }) => {
			const byName = keyedEntries(
				table,
				(sources) => Object.fromEntries(sources.map((one) => [one.source, one])),
				report,
			);
			return new Map([...byName].map(([name, { value }]) => [name, value] as const));
		},
	});
	serveStore(host);
	serveSignIns(host);
	serveConnection(host);
	serveMcpServer(host);
	self.contribute(CredentialFlows, [mcpSignInFlow]);
});
