// The MCP file status available to a session's page.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { McpFileStatus } from "./file-status.ts";

/** Names reported for file servers at the session's locations. Reading this never starts its worker. */
export function useSessionFileServerNames(session: SessionId | undefined): readonly string[] {
	const held = useHeld(McpFileStatus, session === undefined ? undefined : { session }, ["status"]);
	const status = held.kind === "ready" ? held.held.data.status : null;
	return useMemo(
		() => (status?.kind === "known" ? status.places.flatMap((place) => place.servers.map(({ name }) => name)) : []),
		[status],
	);
}
