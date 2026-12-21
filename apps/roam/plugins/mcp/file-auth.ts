// The sign-ins of the `mcp.json` files' servers by URL, as a session's worker reaches them on the server: `McpFileAuth
// { session }`, for the session's own worker only. `token`: the access token of a file server's sign-in, asked before
// each request, as the nearest MCP files thing the agents hold keeps it (refreshed first when it runs out, through the
// machine's fetch); `unauthorized`: after a 401 with that token, the server refreshes and answers a new one, or that a
// person must sign in. Both only while the agents read that MCP files thing and work on that machine there, and never
// the refresh token, which stays on the server. Plugin-internal: the worker's file servers (`file-server.ts`) and the
// server (`file-credentials.ts`) use it.

import { lit, method, obj, Server, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { McpAlias, McpUrl } from "./contract.ts";
import { McpFilesId } from "./files-kind.ts";
import { mcpPlugin } from "./plugin.ts";

/** A file server by URL, as the worker names it: its MCP files thing, its alias (its name), address and machine. */
const FileServerRef = {
	files: McpFilesId,
	alias: McpAlias,
	url: McpUrl,
	machine: MachineId,
};

/** A request's token, or that a person must sign in first (none kept, or none renews). */
export const FileToken = union([obj({ kind: lit("token"), token: str() }), obj({ kind: lit("signIn") })]);

/** A request's token, or that a person must sign in first (see `FileToken`). */
export type FileToken = Static<typeof FileToken>;

/** That a person must sign in first. */
export const SIGN_IN: FileToken = { kind: "signIn" };

/** The file servers' sign-ins, for a session's worker (see the file's head). */
export const McpFileAuth = mcpPlugin.remote("file-auth", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		token: method(obj(FileServerRef), FileToken),
		/** `token`: the token the refused request carried (`""`: none); `challenge`: its `WWW-Authenticate` (`""`: none). */
		unauthorized: method(obj({ ...FileServerRef, token: str(), challenge: str({ max: 8192 }) }), FileToken),
	},
});
