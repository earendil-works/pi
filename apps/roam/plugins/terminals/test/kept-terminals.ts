// The terminals plugin's test Pi owns its scope across restarts.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { listTerminals } from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { closeTerminalScope, daemonConnection } from "../../../test/kept-terminals.ts";
import { terminalsPlugin } from "../plugin.ts";

/** Final teardown: clients, server, then all kept terminals of this Pi. */
export function closeTerminalTest(pi: WorkspaceId, ...resources: Pick<TestServer, "close">[]): Promise<void> {
	return closeTerminalScope(scopeOf(pi), ...resources);
}

/** The kept terminals of Pi `pi` on this machine, as a daemon of the test's own lists them. */
export function keptOf(pi: WorkspaceId): Promise<Awaited<ReturnType<typeof listTerminals>>> {
	return daemonConnection((connection) => listTerminals(connection, scopeOf(pi)));
}

/** The kept terminals' scope of Pi `pi` (the host's). */
export function scopeOf(pi: WorkspaceId): string {
	return `${terminalsPlugin.id("kept")}:${pi}`;
}
