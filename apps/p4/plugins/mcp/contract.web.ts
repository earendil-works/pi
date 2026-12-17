// The MCP parts a Settings pane can use to give a server's tools their own screen.

import type { SessionId } from "@earendil-works/p4/v1";
import { namedContext, plugin, useHeld } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import type { McpTool } from "./contract.ts";
import { McpFileStatus } from "./file-status.ts";

const mcpWeb = plugin("pi.mcp");

/** Navigation to a server's Tools screen, when the enclosing Settings host supplies it. */
export const McpToolsNavigation = namedContext<(() => void) | undefined>(mcpWeb.id("tools-navigation"), undefined);

/** The server's existing tools list, placed directly on a Settings screen. */
export const McpToolList = mcpWeb.component<{ readonly tools: readonly McpTool[] }>("tool-list");

/** Names reported for file servers at the session's locations. Reading this never starts its worker. */
export function useSessionFileServerNames(session: SessionId | undefined): readonly string[] {
	const held = useHeld(McpFileStatus, session === undefined ? undefined : { session }, ["status"]);
	const status = held.kind === "ready" ? held.held.data.status : null;
	return useMemo(
		() => (status?.kind === "known" ? status.places.flatMap((place) => place.servers.map(({ name }) => name)) : []),
		[status],
	);
}
