// The mcp plugin's store (`pi.mcp.store`): each MCP server's own data, one document per server keyed by its id.
// Read by key, never listed: a document, not a table. It checks no caller and touches no secret: `McpSignIns` is its
// one writer. A new address drops the sign-in (it was the old address's); a selected token whose address changed
// meanwhile is refused. The alias names the server's tools only: a sign-in is the thing's, whatever its alias. Older documents migrate when read.

import {
	arr,
	bool,
	type Ctx,
	type FacetHost,
	FolderColumn,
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

/** A transport as stored: the contract's, unbounded (the arguments' schemas bound it). */
const StoredTransport = union([
	obj({ kind: lit("http"), url: str() }),
	obj({ kind: lit("stdio"), command: str(), args: arr(str()), folder: opt(FolderColumn) }),
	nul(),
]);

/**
 * An MCP server's stored data: its transport, its alias (`""`: its thing's name), the sign-in source it reaches it with
 * (`""`: none), its own sign-in's Secrets token (`""`: none) and the tokens replaced since (`retired`), still in Secrets
 * until removed.
 */
const Stored = obj({ transport: StoredTransport, alias: str(), source: str(), token: str(), retired: arr(str()) });

/** An MCP server's stored data (see `Stored`). */
export type StoredServer = Static<typeof Stored>;

/**
 * Version 1's stored server: its transport and, in some documents, its token as `secret` with the retired ones.
 */
const StoredV1 = obj({ transport: StoredTransport, secret: opt(str()), retired: opt(arr(str())) });

/** Version 2's stored server: no source. */
const StoredV2 = obj({ transport: StoredTransport, token: str(), retired: arr(str()) });

/** Version 4's stored server: no alias. */
const StoredV4 = obj({ transport: StoredTransport, source: str(), token: str(), retired: arr(str()) });

/** A server stored by version `from` (1 to 4) as version 5 stores it: its alias its name's. */
function migrateServer(old: object, from: number): StoredServer {
	// Each older version's documents are that version's (the store checked them when they were written).
	switch (from) {
		case 1: {
			const v1 = old as Static<typeof StoredV1>;
			return { transport: v1.transport, alias: "", source: "", token: v1.secret ?? "", retired: v1.retired ?? [] };
		}
		case 2:
			return { ...(old as Static<typeof StoredV2>), alias: "", source: "" };
		default:
			// Version 3's documents are version 4's shape, their folder checked by a stricter schema when written.
			return { ...(old as Static<typeof StoredV4>), alias: "" };
	}
}

/** Every MCP server's data, by its id; absent until made (`at` answers no transport). */
const Servers = mcpPlugin.document("servers", {
	schema: Stored,
	version: 5,
	keyed: true,
	persist: true,
	initial: (): StoredServer => ({ transport: null, alias: "", source: "", token: "", retired: [] }),
	migrate: migrateServer,
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** The MCP servers' data and its writes. */
export const McpStore = mcpPlugin.local("store", {
	// Tokens and ids; a server's `source`, set by `make`; `setToken` answers whether it selected the token; a folder or
	// path in either system's spelling (`FolderPath`: a Windows one too); `setAlias`.
	version: 6,
	params: {},
	members: {
		/** MCP server `key`'s data: `get` answers `undefined` until it is made, `at` no transport. */
		servers: keyed(Stored),
		/** Writes a new MCP server `server`'s transport and the sign-in source it reaches it with. */
		make: method(obj({ server: McpServerId, transport: McpTransport, source: str() })),
		/** Writes MCP server `server`'s transport (a new server's, or a change: another address drops its sign-in). */
		setTransport: method(obj({ server: McpServerId, transport: McpTransport })),
		/** Writes MCP server `server`'s alias (`""`: its name). */
		setAlias: method(obj({ server: McpServerId, alias: str() })),
		/**
		 * Selects MCP server `server`'s sign-in, its Secrets token `token`, replacing the last. Answers false without
		 * selecting unless the server still has the address it signed in at.
		 */
		setToken: method(obj({ server: McpServerId, token: str({ min: 1 }), url: str() }), bool()),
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
			make: ({ server, transport, source }, ctx) =>
				write(
					server,
					(draft) => {
						draft.transport = transport;
						draft.source = source;
					},
					ctx,
				),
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
			setAlias: ({ server, alias }, ctx) =>
				write(
					server,
					(draft) => {
						draft.alias = alias;
					},
					ctx,
				),
			setToken: ({ server, token, url }, ctx) =>
				servers.change(
					server,
					(draft) => {
						if (draft.transport?.kind !== "http" || draft.transport.url !== url) return false;
						if (draft.token !== "") retire(draft);
						draft.token = token;
						return true;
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
