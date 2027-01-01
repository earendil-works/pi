// What the ports plugin's own files share: not its public API (its contract files).

import { KindName, listOf, obj, Server, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Forward, ForwardStatus, PortsId } from "./contract.ts";
import { portsPlugin } from "./plugin.ts";

/**
 * A machine's forwards as 1.12.0's contract file had them (its `ForwardsOn`), served for the plugins built on it. Never
 * edited: its params are part of its identity, so the newer `ForwardsOn` has a wire name of its own.
 */
export const ForwardsOnV1 = portsPlugin.remote("forwards-on", {
	version: 1,
	params: { workspace: WorkspaceId, forwards: PortsId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({ kind: KindName }),
	state: { status: ForwardStatus, forwards: listOf(Forward) },
});
