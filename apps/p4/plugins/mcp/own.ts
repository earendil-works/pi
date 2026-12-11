// The mcp plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import type { Problem } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { McpServerKind, type McpStatus, type McpTransport } from "./contract.ts";
import { mcpPlugin } from "./plugin.ts";

/** The problem `status` holds: none while connected, or while connecting the first time. */
export function statusProblem(status: McpStatus): Problem | null {
	return status.kind === "connected" ? null : status.problem;
}

/**
 * Whether `status` is a first connect's: connecting with no problem yet (a failed attempt leaves its problem in the
 * next connecting status). A server on its first connect with no tools yet is one whose tools are still coming.
 */
export function firstConnect(status: McpStatus): boolean {
	return status.kind === "connecting" && status.problem === null;
}

/** Whether `a` and `b` reach a server the same way, field by field. */
export function sameTransport(a: McpTransport, b: McpTransport): boolean {
	switch (a.kind) {
		case "http":
			return b.kind === "http" && a.url === b.url;
		case "stdio":
			return (
				b.kind === "stdio" &&
				a.command === b.command &&
				a.folder === b.folder &&
				a.args.length === b.args.length &&
				a.args.every((arg, at) => arg === b.args[at])
			);
	}
}

/** The MCP server's sign-in flow's name (`CredentialFlows`, `sign-in-flow.ts`): the kind's. */
export const MCP_FLOW = flowOf(McpServerKind);

/** Sign-in routes on Pi's own HTTPS origin. */
export const OAUTH_START_PATH = mcpPlugin.route("oauth/start");
export const OAUTH_CALLBACK_PATH = mcpPlugin.route("oauth/callback");

/** Sign-in methods for an HTTP MCP server. */
export const OAUTH = "oauth";
export const OAUTH_LOOPBACK = "oauth-loopback";
