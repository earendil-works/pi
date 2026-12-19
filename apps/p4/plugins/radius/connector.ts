// The Radius machine's connector on the server (`MachineHosts`, target §7), for a machine's first reach and each drop.
// Its byte stream goes through the server's relay, so every channel opens in one place, where its outcome becomes the
// machine's last problem and a disconnect closes it. The relay's ticket is asked anew at each start: a relay that
// restarted gives another. The connect waits for the agent's `hello`, so a machine that can't be reached now makes it
// unavailable. Its HTTP requests go through `pi-env http` on the same connection (`connectionFetch`). `connections`
// keeps each connection by host for the machine's forward carrier. The keeper closes what a connect opened.

import { BACKGROUND_CONTEXT, type Context, type FolderPath, type Reference } from "@earendil-works/p4/v1";
import {
	Connection,
	connectionFetch,
	placedFolder,
	RemoteExecutionEnv,
	remoteUploadsDir,
} from "@earendil-works/p4/v1/server";
import {
	keptTerminals,
	type MachineConnection,
	type MachineConnector,
	type MachineHost,
	type MachinePlatform,
} from "@earendil-works/p4/v1/server/environments";
import { RadiusMachine, type RadiusMachineId } from "./contract.ts";
import type { RadiusChannels } from "./machine-channels.ts";
import { filesOf } from "./own.ts";
import { relayed } from "./relayed.ts";

/** The Radius machine kind's connector, its channels opened through `channels`, each host's connection in `connections`. */
export function radiusConnector(
	channels: Reference<typeof RadiusChannels>,
	connections: WeakMap<MachineHost, Connection>,
): MachineConnector {
	return {
		kind: RadiusMachine.name,
		// The keeper calls a kind's connector only for things of its kind.
		connect: (machine, context) => connectMachine(channels, connections, machine as RadiusMachineId, context),
	};
}

/** Where a Radius machine's host starts: the whole machine (Files places every path itself). */
const ROOT = "/";

/** Machine `machine`'s connection: its host, ready to use, and its end. */
async function connectMachine(
	channels: Reference<typeof RadiusChannels>,
	connections: WeakMap<MachineHost, Connection>,
	machine: RadiusMachineId,
	context: Context,
): Promise<MachineConnection> {
	const holder = { kind: "server" } as const;
	const connection = new Connection({
		// A later start (after a drop) opens its channel long after this call: under no caller's context.
		transport: async (token, events) =>
			relayed(await channels.target({ machine, holder }, BACKGROUND_CONTEXT), token, events),
	});
	const env = new RemoteExecutionEnv({ connection, id: filesOf(machine), cwd: ROOT });
	let platform: MachinePlatform;
	let home: FolderPath;
	let uploads: string;
	try {
		const info = await connection.info(context.abortSignal);
		platform = info.os === "windows" ? "windows" : "posix";
		uploads = remoteUploadsDir(info);
		// The account's home as the machine spells it (`$HOME` can name it through a link), once per connect.
		const placed = await placedFolder(env, info.home, context);
		if (!placed.ok) throw placed.error;
		home = placed.value;
	} catch (error) {
		connection.close();
		throw error;
	}
	const http = connectionFetch(connection);
	const host: MachineHost = {
		env,
		hidden: [],
		platform,
		home,
		uploads,
		terminals: keptTerminals(connection),
		fetch: http.fetch,
		// No `process` yet: no server code starts a program on a Radius machine (`MachineHost.process` says how to add it).
	};
	connections.set(host, connection);
	return {
		host,
		close: () => {
			http.close();
			connection.close();
		},
	};
}
