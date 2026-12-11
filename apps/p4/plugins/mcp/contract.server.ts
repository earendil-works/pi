// The mcp plugin's contract for server code (`@earendil-works/p4/v1/server/mcp`): the sign-in sources other plugins
// contribute (`McpSignInSources`). A source is a sign-in Pi already has, which an MCP server of its own reaches its
// address with: the Pi's Radius sign-in for Radius's MCP server. It fixes the address (`url`), so the token never goes
// anywhere else; only its plugin's server code makes a server using it, whose address and sign-in nobody changes.
// Server code only.

import type { Context, Ctx, MessageData, NativeWatchable, P4Principal, PluginName } from "@earendil-works/p4/v1";
import type { McpServerId } from "./contract.ts";
import { mcpPlugin } from "./plugin.ts";

/**
 * A sign-in source:
 * - `source`: its name, which a make's input names (as `CredentialFlow`'s `flow` names a flow);
 * - `maker`: the plugin whose server code makes a server using it, its declared name as the make's `by` gives it (a
 *   convention among trusted server code: what keeps the token safe is the address);
 * - `label`: what Settings says the server is signed in through; `signedOut`: what its status says while the source
 *   gives no token;
 * - `url`: the one address it signs in at now (`undefined` while it has none, signed out): a server using it moves to
 *   a new one, and never sends its token to another;
 * - `token`: a request's bearer token (`undefined` while signed out);
 * - `changes`: changes when its sign-in does (out, in, another one): a server using it connects again then;
 * - `gone`: hears of a server using it that was deleted (a failure retries the deletion).
 */
export type McpSignInSource = {
	readonly source: string;
	readonly maker: PluginName;
	readonly label: MessageData;
	readonly signedOut: MessageData;
	url(): string | undefined;
	token(context: Context): Promise<string | undefined>;
	readonly changes: NativeWatchable<unknown>;
	gone(server: McpServerId, ctx: Ctx<P4Principal>): Promise<void>;
};

/** The sign-in sources, by name: the first by plugin name keeps a name, a second is reported. */
export const McpSignInSources = mcpPlugin.registry<readonly McpSignInSource[], ReadonlyMap<string, McpSignInSource>>(
	"sign-in-sources",
	{ version: 1 },
);
