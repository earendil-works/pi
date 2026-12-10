// A machine's kept terminals over its pi-env connection (`MachineHost.terminals`, `KeptTerminals`): pi-env's kept
// terminal calls bound to one connection, for every machine kind whose connector holds one (This device in its daemon
// modes, SSH hosts, Radius machines). Server code reaches them through the keeper as it reaches the machine's files.

import {
	attachTerminal,
	type Connection,
	closeTerminal,
	listTerminals,
	openTerminal,
} from "@earendil-works/p4/v1/server";
import type { KeptTerminals } from "./contract.server.ts";

/** The kept terminals of the machine behind `connection`. */
export function keptTerminals(connection: Connection): KeptTerminals {
	return {
		open: (options) => openTerminal(connection, options),
		attach: (options) => attachTerminal(connection, options),
		list: (scope) => listTerminals(connection, scope),
		close: (scope, id) => closeTerminal(connection, scope, id),
	};
}
