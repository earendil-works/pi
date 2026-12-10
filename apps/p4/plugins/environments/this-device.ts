// This device's connector on the server (`MachineHosts`, target §7): its host is the server's own file system from `/`,
// Pi's data directory hidden, its home the server option `home` (`ServerRuntime.home`), in the mode the facet's setup
// decided (`local-mode.ts`). On Node it needs no connection; with the daemon's `listFiles` the daemon starts at the
// first listing; wholly through the daemon, a connect starts it and waits for its `hello`, so a daemon that can't start
// makes This device unavailable (`machineStatus`). Its kept terminals go through the daemon's connection in both modes
// that have one (`keptTerminals`); on Node without a daemon it has none. The keeper closes what a connect opened.

import type { Context } from "@earendil-works/p4/v1";
import {
	Connection,
	keptTerminals,
	LocalExecutionEnv,
	type MachineConnection,
	type MachineConnector,
	type MachineHost,
	NodeExecutionEnv,
	openProcess,
	RemoteExecutionEnv,
	type ServerRuntime,
} from "@earendil-works/p4/v1/server";
import { ThisDevice } from "./contract.ts";
import { type LocalMode, thisDeviceEnvs } from "./local-mode.ts";

/** The server's values This device's host takes: Pi's data directory (hidden) and the home folder. */
type DevicePaths = Pick<ServerRuntime, "dataDir" | "home">;

/** This device's connector in `mode`, its data directory hidden and its home given by `paths()`, read at each connect. */
export function thisDeviceConnector(mode: LocalMode, paths: () => DevicePaths): MachineConnector {
	return { kind: ThisDevice.name, connect: (_machine, context) => connectThisDevice(mode, paths(), context) };
}

/** Where This device's host starts: the whole machine (Files places every path itself). */
const ROOT = "/";

/** This device's operating system: the server's own, whether it runs commands itself or through its daemon. */
const PLATFORM = process.platform === "win32" ? "windows" : "posix";

/** This device's connection in `mode`: its host, ready to use, and the end of its daemon if it has one. */
async function connectThisDevice(
	mode: LocalMode,
	{ dataDir, home }: DevicePaths,
	context: Context,
): Promise<MachineConnection> {
	const envs = thisDeviceEnvs(mode, {
		Connection,
		NodeExecutionEnv,
		LocalExecutionEnv,
		RemoteExecutionEnv,
		openProcess,
	});
	try {
		await envs.ready(context.abortSignal);
	} catch (error) {
		envs.close();
		throw error;
	}
	const { connection } = envs;
	const host: MachineHost = {
		env: envs.at(ROOT),
		home,
		hidden: [dataDir],
		platform: PLATFORM,
		...(connection === undefined ? {} : { terminals: keptTerminals(connection) }),
	};
	return { host, close: () => envs.close() };
}
