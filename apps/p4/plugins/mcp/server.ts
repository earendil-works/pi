// The mcp plugin on the server: the MCP server and MCP files kinds, the sign-in flow and sources, the file servers'
// status. The MCP files kind checks no caller: the things layer admits every one. The plugin's one MCP files thing in
// Pi is fixed; nearer ones people make can go.

import { contribute, defineFacet, keyedEntries } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { CredentialFlows, OAuthReturnReceiver } from "@earendil-works/p4/v1/server/auth";
import { serveConnection } from "./connection.ts";
import { McpSignInSources } from "./contract.server.ts";
import { serveFileBoard } from "./file-board.ts";
import { McpFilesKind } from "./files-kind.ts";
import { McpFilesStore, serveFilesStore } from "./files-store.ts";
import { serveMcpServer } from "./mcp-server.ts";
import { mcpPlugin } from "./plugin.ts";
import { mcpSignInFlow } from "./sign-in-flow.ts";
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
		self.contribute(CredentialFlows, [mcpSignInFlow(() => receiver.value)]);
	});
	serveFilesStore(host);
	serveFileBoard(host);
	thingServer(host, McpFilesKind, {
		implement: ({ thing, self }) => {
			const store = self.get(McpFilesStore, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(thing);
			return {
				machineFile: () => self.derive([value], ([switches]) => switches.machineFile),
				projectFile: () => self.derive([value], ([switches]) => switches.projectFile),
				set: (switches, ctx) => store.set({ thing, switches }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			if (input.machineFile === undefined && input.projectFile === undefined) return;
			await (await ctx.get(McpFilesStore, {})).set({ thing, switches: input }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(McpFilesStore, {})).clear({ thing }, ctx);
		},
	});
});
