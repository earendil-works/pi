// This device's connector on the server (`MachineHosts`, target §7): the server's own file system from `/`.
// Pi's data and state directories are hidden (the log can carry what failed; the config, the owner's plugins, is not),
// placed at each connect as the paths compared with them are. Where its commands go through the daemon (Windows, wholly
// through it under the flag), a connect waits for its `hello`, so a daemon that can't start makes This device
// unavailable. Its programs start where its mode starts them (`ThisDeviceEnvs.process`: through the daemon where it has
// one). Its HTTP requests are the server's own, the plain fetch, in every mode. The keeper closes what a connect opened.

import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import type { Context } from "@earendil-works/p4/v1";
import {
	Connection,
	DaemonCommandsExecutionEnv,
	type ExecutionEnv,
	envPathsOn,
	LocalExecutionEnv,
	NodeExecutionEnv,
	openProcess,
	placedFolder,
	RemoteExecutionEnv,
	type ServerRuntime,
} from "@earendil-works/p4/v1/server";
import type { MachineConnection, MachineConnector, MachineHost } from "./contract.server.ts";
import { plainFetch, ThisDevice } from "./contract.ts";
import { keptTerminals } from "./kept-terminals.ts";
import { type LocalMode, thisDeviceEnvs } from "./local-mode.ts";

/** The server's values This device's host takes: Pi's data and state directories (hidden) and the home folder. */
type DevicePaths = Pick<ServerRuntime, "dataDir" | "stateDir" | "home">;

/**
 * This device's connector in `mode`, its data and state directories hidden and its home given by `paths()`, read at
 * each connect.
 */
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
	{ dataDir, stateDir, home }: DevicePaths,
	context: Context,
): Promise<MachineConnection> {
	// ServerRuntime gives the resolved home, not whether the server substituted one. Resolve the Windows profile
	// too, so a link to it keeps its LOCALAPPDATA while a different home gets its own uploads and scratch.
	const profile = process.platform === "win32" ? await realpath(homedir()) : home;
	const envs = thisDeviceEnvs(mode, {
		Connection,
		DaemonCommandsExecutionEnv,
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
	const env = envs.at(ROOT);
	let hidden: readonly string[];
	try {
		// Placed, as the folders compared with them are: an 8.3 name or a link of Pi's data folder is no way past it.
		hidden = await Promise.all([dataDir, stateDir].map(async (folder) => placedHidden(env, folder, context)));
	} catch (error) {
		envs.close();
		throw error;
	}
	const host: MachineHost = {
		env,
		home,
		hidden,
		platform: PLATFORM,
		uploads: deviceUploads(process.platform, process.env, home, profile),
		// The server runs on This device: its requests already leave from it.
		fetch: plainFetch,
		process: (folder, options) => envs.process(folder, options),
		...(connection === undefined ? {} : { terminals: keptTerminals(connection) }),
	};
	return { host, close: () => envs.close() };
}

/** This device's uploads folder, with the scratch root beside it. */
export function deviceUploads(
	platform: NodeJS.Platform,
	env: NodeJS.ProcessEnv,
	home: string,
	profile: string,
): string {
	return envPathsOn(platform, home === profile ? env : {}, home).uploads;
}

/**
 * Pi's own folder `folder` as This device spells it (`placedFolder`); as given while it isn't there (nothing is inside
 * it to hide); refused for any other failure.
 */
async function placedHidden(env: ExecutionEnv, folder: string, context: Context): Promise<string> {
	const placed = await placedFolder(env, folder, context);
	if (placed.ok) return placed.value;
	if (placed.error.code === "not_found") return folder;
	throw placed.error;
}
