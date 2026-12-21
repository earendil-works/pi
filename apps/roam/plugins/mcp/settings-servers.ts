// The MCP server things that replace `mcp.json` entries in a session (`McpSettingsServers { session }`, on the server,
// for the session's own worker only): the keys (`serverKey`) of the MCP server things on the session's path, held by
// its agents or not, but those disabled there. An entry by URL with one of these keys doesn't run: the Settings server
// is used, for the agents it gives its tools to. `null` until the keys are known: the worker starts no server by URL
// before then, so one is never reached, its token never sent, where a Settings server replaces it. Plugin-internal: the
// worker's file servers (`file-servers.ts`) and the server (`settings-keys.ts`) use it.

import { arr, nul, obj, Server, SessionId, union } from "@earendil-works/pi-roam/v1";
import { McpServerKey } from "./contract.ts";
import { mcpPlugin } from "./plugin.ts";

/** The Settings servers' keys on a session's path (see the file's head). */
export const McpSettingsServers = mcpPlugin.remote("settings-servers", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { keys: union([nul(), arr(McpServerKey)]) },
});
