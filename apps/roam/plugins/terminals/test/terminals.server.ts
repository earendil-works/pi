// The servers of the terminals' component tests (`// roam-test: server plugins/terminals/test/terminals.server.ts`): their
// terminals are real, on This device's daemon, their shell a plain `sh` without startup files, so nothing is in front of
// it when a case closes one. A terminal outlives its server: those a case leaves are closed once it is done.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Connection } from "@earendil-works/pi-roam/v1/server";
import type { ComponentServer } from "../../../test/component-server.ts";
import { closeTerminalTest } from "./kept-terminals.ts";

/** The Pi whose terminals a case opened; none yet: nothing to close. */
let opener: WorkspaceId | undefined;

/** Says that a case opens terminals in Pi `pi`. */
export function opensIn(pi: WorkspaceId): void {
	opener = pi;
}

/** Closes what the last case left open. */
async function closeLeft(): Promise<void> {
	if (opener !== undefined) await closeTerminalTest(opener);
	opener = undefined;
}

/** The connections to a daemon opened since the last server's end. */
const connections = new Set<Connection>();

/** Whether a case dropped them: a closed connection opens no more, so its server serves no other case. */
let dropped = false;

/** Closes the server's connections to its machines' daemons, as a machine that stops answering does. */
export async function dropConnections(): Promise<void> {
	dropped = true;
	await Promise.all([...connections].map((connection) => connection.close()));
	connections.clear();
}

export function server(): ComponentServer {
	const { info } = Connection.prototype;
	Connection.prototype.info = function (this: Connection, ...args) {
		connections.add(this);
		return info.apply(this, args);
	};
	return {
		env: { SHELL: "/bin/sh", ENV: "" },
		reset: async () => {
			await closeLeft();
			if (dropped) throw new Error("its connection to This device is closed");
		},
		close: async () => {
			Connection.prototype.info = info;
			connections.clear();
			dropped = false;
			await closeLeft();
		},
	};
}
