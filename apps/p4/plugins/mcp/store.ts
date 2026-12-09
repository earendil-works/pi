// The mcp plugin's store (`pi.mcp.store`): each MCP server's own data, one keyed document per server (the key is its
// id): how it is reached, the Secrets token of its sign-in (its OAuth client and tokens, `credential.ts`), and the
// tokens replaced since that still wait to leave Secrets. Read by key, never listed: a document, not a table. It checks
// no caller and touches no secret: `McpSignIns` (`sign-ins.ts`) is its one writer, and the connection
// (`connection.ts`) follows what it holds. A new address drops the sign-in (it was the old address's); a selected token
// whose address changed meanwhile is refused. Version 2 renamed the token and listed the retired ones; version 1's
// documents migrate when read.

import {
	arr,
	type Ctx,
	type FacetHost,
	FolderPath,
	invalid,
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
import { messages } from "./messages.ts";
import { mcpPlugin } from "./plugin.ts";

/** A transport as stored: the contract's, unbounded (the arguments' schemas bound it). */
const StoredTransport = union([
	obj({ kind: lit("http"), url: str() }),
	obj({ kind: lit("stdio"), command: str(), args: arr(str()), folder: opt(FolderPath) }),
	nul(),
]);

/**
 * An MCP server's stored data: its transport, its sign-in's Secrets token (`""`: none) and the tokens replaced since
 * (`retired`), still in Secrets until removed.
 */
const Stored = obj({ transport: StoredTransport, token: str(), retired: arr(str()) });

/** An MCP server's stored data (see `Stored`). */
export type StoredServer = Static<typeof Stored>;

/**
 * Version 1's stored server: its transport, and (stored by a build that never shipped, at the same version) its token
 * as `secret` with the retired ones.
 */
export const StoredV1 = obj({ transport: StoredTransport, secret: opt(str()), retired: opt(arr(str())) });

/** Version 1's server as version 2 stores it. */
function migrateServer(old: Static<typeof StoredV1>): StoredServer {
	return { transport: old.transport, token: old.secret ?? "", retired: old.retired ?? [] };
}

/** Every MCP server's data, by its id; absent until made (`at` answers no transport). */
const Servers = mcpPlugin.document("servers", {
	schema: Stored,
	version: 2,
	keyed: true,
	persist: true,
	initial: (): StoredServer => ({ transport: null, token: "", retired: [] }),
	// The only older version is 1.
	migrate: (old) => migrateServer(old as Static<typeof StoredV1>),
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** The MCP servers' data and its writes. */
export const McpStore = mcpPlugin.local("store", {
	// 2: `token`, `retired`, `setToken`, `dropToken`, `forget`, `ids`.
	version: 2,
	params: {},
	members: {
		/** MCP server `key`'s data: `get` answers `undefined` until it is made, `at` no transport. */
		servers: keyed(Stored),
		/** Writes MCP server `server`'s transport (a new server's, or a change: another address drops its sign-in). */
		setTransport: method(obj({ server: McpServerId, transport: McpTransport })),
		/**
		 * Selects MCP server `server`'s sign-in, its Secrets token `token`, replacing the last; refused unless the server
		 * is reached at `url` (the address it signed in at).
		 */
		setToken: method(obj({ server: McpServerId, token: str({ min: 1 }), url: str() })),
		/** Drops MCP server `server`'s sign-in. Safe to repeat. */
		dropToken: method(obj({ server: McpServerId })),
		/** Takes `tokens` (gone from Secrets) off MCP server `server`'s retired ones. */
		forget: method(obj({ server: McpServerId, tokens: arr(str()) })),
		/** Removes MCP server `server`'s data. Safe to repeat. */
		clear: method(obj({ server: McpServerId })),
		/** Every MCP server's id (a Pi's few: its sweep at activation reads them all). */
		ids: method(obj({}), arr(McpServerId)),
	},
});

/** Serves `McpStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(McpStore, (_params, self) => {
		const servers = self.document(Servers);
		const write = async (server: McpServerId, change: (draft: StoredServer) => void, ctx: Ctx<P4Principal>) => {
			await servers.change(server, change, ctx);
			return null;
		};
		return {
			servers,
			setTransport: ({ server, transport }, ctx) =>
				write(
					server,
					(draft) => {
						// A sign-in is its address's: another address, or a program, has none.
						if (draft.token !== "" && !sameAddress(draft.transport, transport)) retire(draft);
						draft.transport = transport;
					},
					ctx,
				),
			setToken: ({ server, token, url }, ctx) =>
				write(
					server,
					(draft) => {
						if (draft.transport?.kind !== "http" || draft.transport.url !== url) {
							throw invalid("args", `mcp: ${server}'s address changed during the sign-in`, {
								message: messages.message("addressChanged"),
							});
						}
						if (draft.token !== "") retire(draft);
						draft.token = token;
					},
					ctx,
				),
			dropToken: ({ server }, ctx) =>
				write(
					server,
					(draft) => {
						if (draft.token !== "") retire(draft);
					},
					ctx,
				),
			forget: ({ server, tokens }, ctx) =>
				write(
					server,
					(draft) => {
						draft.retired = draft.retired.filter((token) => !tokens.includes(token));
					},
					ctx,
				),
			ids: async (_args, ctx) => {
				const ids: McpServerId[] = [];
				// The documents are keyed by their server's id (`server` of every write).
				for await (const key of servers.keys(ctx)) ids.push(key as McpServerId);
				return ids;
			},
			clear: async ({ server }, ctx) => {
				// Its secrets go with the thing (Secrets retires a deleted thing's own).
				await servers.retire(server, ctx);
				return null;
			},
		};
	});
}

/** Moves `draft`'s token to its retired ones: no sign-in any more. */
function retire(draft: StoredServer): void {
	draft.retired.push(draft.token);
	draft.token = "";
}

/** Whether `next` is an HTTP server at `old`'s address. */
function sameAddress(old: StoredServer["transport"], next: McpTransport): boolean {
	return old?.kind === "http" && next.kind === "http" && old.url === next.url;
}
