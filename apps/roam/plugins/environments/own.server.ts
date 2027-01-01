// The environments plugin's own names for its server facet, which its server code shares: not its public API (its
// contract files), so no other plugin imports them. The functions in the contract call `MachineKeeper`, so plugins built
// with them do too: it stays served as it is.

import { FolderPath, method, nul, obj, str, TypedPath, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "./contract.ts";
import { environmentsPlugin } from "./plugin.ts";

/**
 * The keeper, a server-only object of the environments plugin (`keeper.ts`): what `machineGone` and
 * `reconnectMachine` call.
 */
export const MachineKeeper = environmentsPlugin.local("keeper", {
	// `machine` checked as `MachineId` (1 to 200 characters); `home` a placed folder in either system's spelling
	// (`FolderPath`: a Windows folder too).
	version: 1,
	params: {},
	members: {
		/**
		 * Machine `machine`'s home folder (`MachineHost.home`) as the server reaches it in `workspace`: `null` when it
		 * isn't there, is no machine, or its kind has no connector; a failed connect rejects.
		 */
		home: method(obj({ workspace: WorkspaceId, machine: MachineId }), union([FolderPath, nul()])),
		/**
		 * A new scratch folder named `name` on machine `machine` as the server reaches it in `workspace`
		 * (`machineScratch`): made in the machine's scratch root, answered placed; `null` as for `home`.
		 */
		scratch: method(
			obj({ workspace: WorkspaceId, machine: MachineId, name: str({ min: 1, max: 200 }) }),
			union([FolderPath, nul()]),
		),
		/**
		 * Typed path `path` placed on machine `machine` as the server reaches it in `workspace` (`placedFolder`: the
		 * machine's spelling of the folder); refused when the machine isn't there or can't be reached, when the folder is
		 * missing, or when it is no folder.
		 */
		place: method(obj({ workspace: WorkspaceId, machine: MachineId, path: TypedPath }), FolderPath),
		/** Closes machine `machine`'s kept connection and forgets its status (the machine was deleted). */
		forget: method(obj({ machine: MachineId })),
		/** Closes machine `machine`'s kept connection: the next reach connects anew. */
		reconnect: method(obj({ machine: MachineId })),
	},
});
