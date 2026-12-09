// The mcp plugin's server-side contract (`/v1/server` re-exports it): the sign-in sources other plugins contribute
// (`McpSignInSources`). A source is a sign-in Pi already has, which an MCP server of its own reaches its address with:
// the Pi's Radius sign-in for Radius's MCP server. It fixes the address (`url`), so the token never goes anywhere
// else; only its plugin's server code makes a server using it, whose address and sign-in nobody changes. Server code
// only.

import type {
	Context,
	Ctx,
	MessageData,
	NativeWatchable,
	P4Principal,
	PluginName,
	TableItem,
} from "@earendil-works/p4/v1";
import type { McpServerId } from "./contract.ts";
import { mcpPlugin } from "./plugin.ts";

/**
 * A sign-in source: its name (`source`, a make's input names it), the plugin whose server code alone makes a server
 * using it (`maker`, its declared name: a make's `by`), what Settings says it is signed in through (`label`)
 * and what the server's status says while it gives no token (`signedOut`), the one address it signs in at (`url`;
 * `undefined` while it has none, signed out), a request's bearer token (`token`; `undefined` while signed out), a
 * watchable that changes when its sign-in does (`changes`: a server using it starts over), and what it hears of a
 * server using it that was deleted (`gone`).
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
export const McpSignInSources = mcpPlugin.registry<
	readonly McpSignInSource[],
	ReadonlyMap<string, TableItem<McpSignInSource>>
>("sign-in-sources", { version: 1 });
