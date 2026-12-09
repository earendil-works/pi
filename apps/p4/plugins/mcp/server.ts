// The mcp plugin on the server: the MCP server kind (`mcp-server.ts`) over its store (`store.ts`) with its one writer
// (`sign-ins.ts`) and each server's connection (`connection.ts`), its sign-in flow (`sign-in-flow.ts`), and the sign-in
// sources other plugins contribute (`McpSignInSources`, by name).

import { type ComposeContext, defineFacet, type RegistryTable, type TableItem } from "@earendil-works/p4/v1";
import { CredentialFlows } from "@earendil-works/p4/v1/server";
import { serveConnection } from "./connection.ts";
import { type McpSignInSource, McpSignInSources } from "./contract.server.ts";
import { serveMcpServer } from "./mcp-server.ts";
import { mcpSignInFlow } from "./sign-in-flow.ts";
import { serveSignIns } from "./sign-ins.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host, self) => {
	host.serve(McpSignInSources, { compose: sourcesByName });
	serveStore(host);
	serveSignIns(host);
	serveConnection(host);
	serveMcpServer(host);
	self.contribute(CredentialFlows, [mcpSignInFlow]);
});

/** `McpSignInSources`' value: every contribution's sources by name, the first by plugin name keeping one. */
function sourcesByName(
	table: RegistryTable<readonly McpSignInSource[]>,
	{ report }: ComposeContext,
): ReadonlyMap<string, TableItem<McpSignInSource>> {
	const byName = new Map<string, TableItem<McpSignInSource>>();
	for (const { value, plugin } of table) {
		for (const source of value) {
			const taken = byName.get(source.source);
			if (taken !== undefined) {
				report({
					message: `the MCP sign-in source "${source.source}" is contributed twice`,
					plugins: [taken.plugin, plugin],
				});
				continue;
			}
			byName.set(source.source, { value: source, plugin });
		}
	}
	return byName;
}
