// This device's connector on the server (`MachineHosts`, target §7): its host is the server's own file system from `/`,
// Pi's data directory hidden, in the mode the facet's setup decided (`local-mode.ts`). On Node it needs no connection;
// with the daemon's `listFiles` the daemon starts at the first listing; wholly through the daemon, a connect starts it
// and waits for its `hello`, so a daemon that can't start makes This device unavailable (`machineStatus`). The keeper
// closes what a connect opened.

import type { Context } from "@earendil-works/p4/v1";
import {
	Connection,
	LocalExecutionEnv,
	type MachineConnection,
	type MachineConnector,
	NodeExecutionEnv,
	RemoteExecutionEnv,
} from "@earendil-works/p4/v1/server";
import { ThisDevice } from "./contract.ts";
import { type LocalMode, thisDeviceEnvs } from "./local-mode.ts";

/** This device's connector in `mode`, its data directory (`dataDir()`, read at each connect) hidden. */
export function thisDeviceConnector(mode: LocalMode, dataDir: () => string): MachineConnector {
	return { kind: ThisDevice.name, connect: (_machine, context) => connectThisDevice(mode, [dataDir()], context) };
}

/** Where This device's host starts: the whole machine (Files places every path itself). */
const ROOT = "/";

/** This device's operating system: the server's own, whether it runs commands itself or through its daemon. */
const PLATFORM = process.platform === "win32" ? "windows" : "posix";

/** This device's connection in `mode`: its host, ready to use, and the end of its daemon if it has one. */
async function connectThisDevice(
	mode: LocalMode,
	hidden: readonly string[],
	context: Context,
): Promise<MachineConnection> {
	const envs = thisDeviceEnvs(mode, { Connection, NodeExecutionEnv, LocalExecutionEnv, RemoteExecutionEnv });
	try {
		await envs.ready(context.abortSignal);
	} catch (error) {
		envs.close();
		throw error;
	}
	return { host: { env: envs.at(ROOT), hidden, platform: PLATFORM }, close: () => envs.close() };
}
