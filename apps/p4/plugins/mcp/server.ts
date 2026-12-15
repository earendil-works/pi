// The mcp plugin on the server: the MCP server and MCP files kinds, the sign-in flows and sources, the file servers'
// status, and the file servers' sign-ins by URL (`file-credentials.ts`). The MCP files kind checks no caller: the
// things layer admits every one. The plugin's one MCP files thing in Pi is fixed; nearer ones people make can go.

import { contribute, defineFacet, keyedEntries } from "@earendil-works/p4/v1";
import { CredentialFlows, OAuthReturnReceiver } from "@earendil-works/p4/v1/server/auth";
import { MachineConnections } from "@earendil-works/p4/v1/server/environments";
import { serveConnection } from "./connection.ts";
import { McpSignInSources } from "./contract.server.ts";
import { serveFileBoard } from "./file-board.ts";
import { serveFileCredentials } from "./file-credentials.ts";
import { serveFilesStore } from "./files-store.ts";
import { serveMcpFiles } from "./mcp-files.ts";
import { serveMcpServer } from "./mcp-server.ts";
import { mcpPlugin } from "./plugin.ts";
import { serveSettingsKeys } from "./settings-keys.ts";
import { mcpFilesSignInFlow, mcpSignInFlow } from "./sign-in-flow.ts";
import { serveSignIns } from "./sign-ins.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host) => {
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
	contribute(host, mcpPlugin.id("oauth-sign-in"), (self) => {
		const receiver = self.registry(OAuthReturnReceiver);
		const keep = self.registry(MachineConnections);
		self.contribute(CredentialFlows, [
			mcpSignInFlow(() => receiver.value),
			mcpFilesSignInFlow(
				() => receiver.value,
				() => keep.value,
			),
		]);
	});
	serveFilesStore(host);
	serveFileCredentials(host);
	serveSettingsKeys(host);
	serveMcpFiles(host);
	serveFileBoard(host);
});
