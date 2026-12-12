// The mcp plugin on the server: the MCP server kind (`mcp-server.ts`) over its store (`store.ts`) with its one writer
// (`sign-ins.ts`) and each server's connection (`connection.ts`), its sign-in flow (`sign-in-flow.ts`), and the sign-in
// sources other plugins contribute (`McpSignInSources`, by name); and the MCP files kind (`thingServer`: the things
// layer admits every caller) over its store's documents: a caller's object pins its thing's switches and reads them
// live, `set` writes those given, a make's input the first ones, gone with the thing (the plugin's one thing in Pi is
// fixed; nearer ones people make can go); and the status of each session's file servers its worker reports
// (`file-board.ts`).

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
import { serveMcpOAuth } from "./sign-in-http.ts";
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
		const returns = () => receiver.value;
		serveMcpOAuth(self, returns);
		self.contribute(CredentialFlows, [mcpSignInFlow(returns)]);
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
