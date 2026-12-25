// The mcp plugin on the server: the MCP server and MCP files kinds, the sign-in flows and sources, the agents' sign-in
// request, the file servers' status, and the file servers' sign-ins by URL (`file-credentials.ts`). The MCP files kind
// checks no caller: the things layer admits every one. The plugin's one MCP files thing in Pi is fixed; nearer ones
// people make can go.

import { contribute, defineFacet, keyedEntries } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { ConfigFiles, serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { CredentialFlows, OAuthReturnReceiver } from "@earendil-works/pi-roam/v1/server/auth";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveConnection } from "./connection.ts";
import { McpSignInSources } from "./contract.server.ts";
import { MCP_SERVER_SWITCHES, McpServerToolsKind } from "./contract.ts";
import { serveFileBoard } from "./file-board.ts";
import { serveFileCredentials } from "./file-credentials.ts";
import { serveFilesStore } from "./files-store.ts";
import { serveMcpFiles } from "./mcp-files.ts";
import { serveMcpServer } from "./mcp-server.ts";
import { McpFile } from "./own.server.ts";
import { serveMcpPiFile } from "./pi-file.ts";
import { mcpPlugin } from "./plugin.ts";
import { serveSettingsKeys } from "./settings-keys.ts";
import { mcpFilesSignInFlow, mcpSignInFlow } from "./sign-in-flow.ts";
import { McpSignInRequest } from "./sign-in-request.ts";
import { serveSignIns } from "./sign-ins.ts";
import { serveStore } from "./store.ts";

/** The MCP server tools' switches, a value per thing (`switchesValue`). */
const McpServerToolSwitches = mcpPlugin.thingValue(
	McpServerToolsKind,
	"server-tools-switches",
	switchesValue(MCP_SERVER_SWITCHES),
);

export default defineFacet((host, self) => {
	serveToolSwitches(host, McpServerToolsKind, MCP_SERVER_SWITCHES, McpServerToolSwitches);
	// This Pi's and its administrator's mcp.json: declared here, kept as server things (`pi-file.ts`).
	self.contribute(ConfigFiles, [McpFile]);
	// The agents' ask for a person's sign-in at a server (`sign-in-request.ts`).
	serveRequestTypes(self, [McpSignInRequest]);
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
	serveMcpPiFile(host);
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
