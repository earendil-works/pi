// The Radius machine's connector on the server (`MachineHosts`, target §7): the keeper calls it for a machine's first
// reach and after each drop. A pi-env connection whose byte stream goes through the server's relay
// (`machine-channels.ts`, the server's own ticket, asked anew at each start: a relay that restarted gives another), so
// every channel opens in one place, where its outcome becomes the machine's last problem and a disconnect closes it.
// The connect waits for the agent's `hello`, so a machine that can't be reached now (not connected, offline, removed at
// Radius) makes it unavailable (`machineStatus`). The host is the whole machine from `/`, its platform the system
// pi-env reports, its kept terminals through the same connection, which `connections` keeps by host for the machine's
// forward carrier (`machine-forwards.ts`). The keeper closes what a connect opened.

import { BACKGROUND_CONTEXT, type Context, type FolderPath, type Reference } from "@earendil-works/p4/v1";
import { Connection, placedFolder, RemoteExecutionEnv } from "@earendil-works/p4/v1/server";
import {
	keptTerminals,
	type MachineConnection,
	type MachineConnector,
	type MachineHost,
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
	let os: string;
	let home: FolderPath;
	try {
		const info = await connection.info(context.abortSignal);
		os = info.os;
		// The account's home as the machine spells it (`$HOME` can name it through a link), once per connect.
		const placed = await placedFolder(env, info.home, context);
		if (!placed.ok) throw placed.error;
		home = placed.value;
	} catch (error) {
		connection.close();
		throw error;
	}
	const host: MachineHost = {
		env,
		hidden: [],
		platform: os === "windows" ? "windows" : "posix",
		home,
		terminals: keptTerminals(connection),
	};
	connections.set(host, connection);
	return { host, close: () => connection.close() };
}
