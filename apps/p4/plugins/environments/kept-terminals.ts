// A machine's kept terminals (`KeptTerminals`) and terminal profiles (`MachineHost.profiles`): pi-env's calls bound to
// one pi-env connection.

import {
	attachTerminal,
	type Connection,
	closeTerminal,
	listTerminalProfiles,
	listTerminals,
	openTerminal,
} from "@earendil-works/p4/v1/server";
import type { KeptTerminals, MachineTerminalProfiles } from "./contract.server.ts";

/** The kept terminals of the machine behind `connection`. */
export function keptTerminals(connection: Connection): KeptTerminals {
	return {
		open: (options) => openTerminal(connection, options),
		attach: (options) => attachTerminal(connection, options),
		list: (scope) => listTerminals(connection, scope),
		close: (scope, id) => closeTerminal(connection, scope, id),
	};
}

/** The terminal profiles of the machine behind `connection` (`MachineTerminalProfiles`). */
export function terminalProfiles(connection: Connection): MachineTerminalProfiles {
	return (options) => listTerminalProfiles(connection, options);
}
