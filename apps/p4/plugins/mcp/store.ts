// The mcp plugin's store (`pi.mcp.store`): each MCP server's own data, one keyed document per server (the key is its
// id): how it is reached, the Secrets token of its sign-in (its OAuth client and tokens, `credential.ts`), and the
// tokens replaced since that still wait to leave Secrets. Read by key, never listed: a document, not a table. It checks
// no caller: the server kind (`mcp-server.ts`) checks who may write, and the connection (`connection.ts`) follows what
// it holds. A new address drops the sign-in (it was the old address's); a replaced token leaves Secrets after the write
// that replaced it, and the list after that (the next write retries one a failure left). Server only; no secret itself
// ever reaches it.

import {
	arr,
	bool,
	type Ctx,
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
import { Secrets } from "@earendil-works/p4/v1/server";
import { McpServerId, McpTransport } from "./contract.ts";
import { mcpPlugin } from "./plugin.ts";

/**
 * An MCP server's stored data: the contract's transport, unbounded (the arguments' schemas bound it), its sign-in's
 * Secrets token (`""`: none) and the tokens replaced since (`retired`), still in Secrets until removed.
 */
const Stored = obj({
	transport: union([
		obj({ kind: lit("http"), url: str() }),
		obj({ kind: lit("stdio"), command: str(), args: arr(str()), folder: opt(FolderPath) }),
		nul(),
	]),
	secret: str(),
	retired: arr(str()),
});

/** An MCP server's stored data (see `Stored`). */
export type StoredServer = Static<typeof Stored>;

/** Every MCP server's data, by its id; absent until made (`at` answers no transport). */
const Servers = mcpPlugin.document("servers", {
	schema: Stored,
	version: 1,
	keyed: true,
	persist: true,
	initial: (): StoredServer => ({ transport: null, secret: "", retired: [] }),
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
		/** Writes MCP server `server`'s transport (a new server's, or a change: another address drops its sign-in). */
		setTransport: method(obj({ server: McpServerId, transport: McpTransport })),
		/**
		 * Selects MCP server `server`'s sign-in, its Secrets token `secret` (put by the caller), replacing the last, while
		 * the server is reached at `url` (the address it signed in at); answers whether it did.
		 */
		setSecret: method(obj({ server: McpServerId, secret: str({ min: 1 }), url: str() }), bool()),
		/** Removes MCP server `server`'s data. Safe to repeat. */
		clear: method(obj({ server: McpServerId })),
	},
});

/** Serves `McpStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(McpStore, (_params, self) => {
		const servers = self.document(Servers);
		const secrets = self.get(Secrets, {});
		/** Changes `server`'s data with `change`, then takes its retired tokens out of Secrets and off the list. */
		const write = async (server: McpServerId, change: (draft: StoredServer) => void, ctx: Ctx<P4Principal>) => {
			await servers.change(server, change, ctx);
			const retired = (await servers.get(server, ctx))?.retired ?? [];
			if (retired.length === 0) return null;
			for (const token of retired) await secrets.remove({ thing: server, token }, ctx);
			await servers.change(
				server,
				(draft) => {
					draft.retired = draft.retired.filter((token) => !retired.includes(token));
				},
				ctx,
			);
			return null;
		};
		return {
			servers,
			setTransport: ({ server, transport }, ctx) =>
				write(
					server,
					(draft) => {
						// A sign-in is its address's: another address, or a program, has none.
						if (draft.secret !== "" && !sameAddress(draft.transport, transport)) {
							draft.retired.push(draft.secret);
							draft.secret = "";
						}
						draft.transport = transport;
					},
					ctx,
				),
			setSecret: async ({ server, secret, url }, ctx) => {
				let selected = false;
				await write(
					server,
					(draft) => {
						// Signed in at another address than the server's now (changed meanwhile): its sign-in stays.
						selected = draft.transport?.kind === "http" && draft.transport.url === url;
						if (!selected) return;
						if (draft.secret !== "") draft.retired.push(draft.secret);
						draft.secret = secret;
					},
					ctx,
				);
				return selected;
			},
			clear: async ({ server }, ctx) => {
				// Its secrets go with the thing (Secrets retires a deleted thing's own).
				await servers.retire(server, ctx);
				return null;
			},
		};
	});
}

/** Whether `next` is an HTTP server at `old`'s address. */
function sameAddress(old: StoredServer["transport"], next: McpTransport): boolean {
	return old?.kind === "http" && next.kind === "http" && old.url === next.url;
}
