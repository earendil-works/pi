// The mcp plugin's store (`pi.mcp.store`): each MCP server's own data, one keyed document per server (the key is its
// id): how it is reached. Read by key, never listed: a document, not a table. It checks no caller: the server kind
// (`mcp-server.ts`) checks who may write, and the connection (`connection.ts`) follows what it holds. Server only; no
// secret ever reaches it.

import {
	arr,
	type FacetHost,
	FolderPath,
	keyed,
	lit,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { McpServerId, McpTransport } from "./contract.ts";
import { mcpPlugin } from "./plugin.ts";

/** An MCP server's stored data: the contract's transport, unbounded (the arguments' schemas bound it). */
const Stored = obj({
	transport: union([
		obj({ kind: lit("http"), url: str() }),
		obj({ kind: lit("stdio"), command: str(), args: arr(str()), folder: opt(FolderPath) }),
		nul(),
	]),
});

/** An MCP server's stored data (see `Stored`). */
export type StoredServer = Static<typeof Stored>;

/** Every MCP server's data, by its id; absent until made (`at` answers no transport). */
const Servers = mcpPlugin.document("servers", {
	schema: Stored,
	version: 1,
	keyed: true,
	persist: true,
	initial: (): StoredServer => ({ transport: null }),
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** The MCP servers' data and its writes. */
export const McpStore = mcpPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** MCP server `key`'s data: `get` answers `undefined` until it is made, `at` no transport. */
		servers: keyed(Stored),
		/** Writes MCP server `server`'s transport (a new server's, or a change). */
		setTransport: method(obj({ server: McpServerId, transport: McpTransport })),
		/** Removes MCP server `server`'s data. Safe to repeat. */
		clear: method(obj({ server: McpServerId })),
	},
});

/** Serves `McpStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(McpStore, (_params, self) => {
		const servers = self.document(Servers);
		return {
			servers,
			setTransport: async ({ server, transport }, ctx) => {
				await servers.change(
					server,
					(draft) => {
						draft.transport = transport;
					},
					ctx,
				);
				return null;
			},
			clear: async ({ server }, ctx) => {
				await servers.retire(server, ctx);
				return null;
			},
		};
	});
}
