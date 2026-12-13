// The environments plugin's own names for its server facet, which its server code shares: not its public API (its
// contract files), so no other plugin imports them.

import { FolderPath, method, nul, obj, union, WorkspaceId } from "@earendil-works/p4/v1";
import { MachineId } from "./contract.ts";
import { environmentsPlugin } from "./plugin.ts";

/**
 * The keeper, a server-only object of the environments plugin (`keeper.ts`): what `machineGone` and
 * `reconnectMachine` call.
 */
export const MachineKeeper = environmentsPlugin.local("keeper", {
	// 2: `home`. 3: `machine` checked as `MachineId` (1 to 200 characters). 4: `home` in either system's spelling
	// (`FolderPath`: a Windows folder too).
	version: 4,
	params: {},
	members: {
		/**
		 * Machine `machine`'s home folder (`MachineHost.home`) as the server reaches it in `workspace`: `null` when it
		 * isn't there, is no machine, or its kind has no connector; a failed connect rejects.
		 */
		home: method(obj({ workspace: WorkspaceId, machine: MachineId }), union([FolderPath, nul()])),
		/** Closes machine `machine`'s kept connection and forgets its status (the machine was deleted). */
		forget: method(obj({ machine: MachineId })),
		/** Closes machine `machine`'s kept connection: the next reach connects anew. */
		reconnect: method(obj({ machine: MachineId })),
	},
});
