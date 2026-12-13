// The folder target type: a folder on one of the Pi's machines (This device, or another machine kind's), written
// through that machine's host by Chord's `FileSystemSyncRemote`, the same code for every machine. The machine is one
// living in Pi (the owner picks it there), reached as the server through the environments plugin's keeper
// (`MachineConnections`, `reachMachine`: by its kind, on the connection it keeps). Its path is full (in its machine's
// spelling, POSIX or Windows: `full-paths.ts`), resolved through symbolic links, never in a folder the machine hides
// (Pi's own data folder), and never made. It is this Pi's
// alone: two Pis never share a backup folder (a folder is on a machine's own disk; a Pi restored on a new machine backs
// up to its own). A session's backup is deleted as its folder, its copies kept.

import {
	type Context,
	contribute,
	type FacetHost,
	isFullPath,
	normalPath,
	obj,
	type P4Principal,
	pathBelow,
	resolvedPath,
	type SessionId,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type FileError, FileSystemSyncRemote, Things } from "@earendil-works/p4/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/p4/v1/server/environments";
import { BackupDevice } from "./device.ts";
import { messages } from "./messages.ts";
import type { DeviceId } from "./own.ts";
import { backupPlugin } from "./plugin.ts";
import { BackupTargets, type BackupTargetType, type Opened } from "./targets.ts";

/** Contributes the folder target type on `host`, its slots named with this Pi server's device. */
export function serveFolderTarget(host: FacetHost<P4Principal>): void {
	contribute(host, backupPlugin.id("folder-target"), (self) => {
		const keep = self.registry(MachineConnections);
		const things = self.get(Things, {});
		const device = self.get(BackupDevice, {});
		self.contribute(
			BackupTargets,
			folderTarget(
				async (machine, ctx) => reachMachine(things, keep.value, await things.pi({}, ctx), machine, ctx),
				async () => device.device.value,
			),
		);
	});
}

/** Why a folder did not open (`Opened` but `open`). */
type NotOpened = Exclude<Opened, { readonly kind: "open" }>;

/** How the folder target reaches a machine's host: none when it is no machine there. */
export type MachineReach = (machine: MachineId, context: Context) => Promise<MachineHost | undefined>;

/** A folder path without its trailing separator (a root itself kept), as its system spells it joined. */
function placeOf(path: string): string {
	return normalPath(path) ?? path;
}

/** A folder's settings: the machine (a machine's thing id, living in Pi) and the folder's full path on it. */
const FolderSettings = obj({ machine: str<MachineId>({ min: 1, max: 200 }), path: str({ min: 1, max: 4096 }) });

/** The folder target type, opening machines through `hosts` and naming slots with this Pi's device (`device`). */
export function folderTarget(hosts: MachineReach, device: () => Promise<DeviceId>): BackupTargetType {
	return {
		type: "folder",
		label: messages.message("folder"),
		settings: FolderSettings,
		// `openChoice` checked them against `FolderSettings` before this open.
		open: (settings, context) => openFolder(settings as Static<typeof FolderSettings>, hosts, device, context),
		complete: async (settings) => settings,
		// A folder's place is its machine and its path, as written but for a trailing separator: another path to the
		// same folder (through a link) is another target.
		samePlace: (a, b) => {
			const [left, right] = [a as Static<typeof FolderSettings>, b as Static<typeof FolderSettings>];
			return left.machine === right.machine && placeOf(left.path) === placeOf(right.path);
		},
	};
}

/** Opens the folder `path` on machine `machine`, at its resolved path (see `foundFolder`). */
async function openFolder(
	settings: Static<typeof FolderSettings>,
	hosts: MachineReach,
	device: () => Promise<DeviceId>,
	context: Context,
): Promise<Opened> {
	const found = await foundFolder(settings, hosts, context);
	return found.kind === "found" ? opened(found.host, found.root, device) : found;
}

/**
 * The folder `path` on machine `machine`: the machine's host and the folder's resolved path, or why not. The folder is
 * never made: missing, it is a drive or share not connected now, and making it would write the backup onto the
 * machine's own disk below where it would be mounted.
 */
async function foundFolder(
	{ machine, path }: Static<typeof FolderSettings>,
	hosts: MachineReach,
	context: Context,
): Promise<{ readonly kind: "found"; readonly host: MachineHost; readonly root: string } | NotOpened> {
	if (!isFullPath(path)) return { kind: "invalid", message: messages.message("notAbsolute", path) };
	const host = await reached(hosts, machine, context);
	if (host === undefined) return { kind: "unreachable", message: messages.message("machineUnavailable") };
	const real = await host.env.canonicalPath(path, context);
	if (!real.ok) return failed(real.error, path);
	if (host.hidden.some((folder) => pathBelow(folder, real.value) !== undefined)) {
		return { kind: "invalid", message: messages.message("insidePiData") };
	}
	const info = await host.env.fileInfo(real.value, context);
	if (!info.ok) return failed(info.error, path);
	if (info.value.kind !== "directory") return { kind: "invalid", message: messages.message("notAFolder", path) };
	return { kind: "found", host, root: real.value };
}

/** The open target of the folder `root` on `host`, its slots named with this Pi's device. */
async function opened(host: MachineHost, root: string, device: () => Promise<DeviceId>): Promise<Opened> {
	const remote = new FileSystemSyncRemote(host.env, root);
	const deleteSession = async (session: SessionId, ctx: Context) => {
		// A session's backup is its folder, as `FileSystemSyncRemote` lays it out; gone already is done.
		// `root` is placed: a full path in its machine's spelling, so it has rules to join by.
		const removed = await host.env.remove(resolvedPath(root, session)!, { recursive: true, force: true }, ctx);
		if (!removed.ok) throw removed.error;
	};
	// The machine's connection is the environments plugin's: it outlives this target.
	return { kind: "open", target: { remote, device: await device(), deleteSession, close: async () => {} } };
}

/** The host of machine `machine`, `undefined` when it is not there or does not connect; a cancel stays a cancel. */
async function reached(hosts: MachineReach, machine: MachineId, context: Context): Promise<MachineHost | undefined> {
	try {
		return await hosts(machine, context);
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw error;
		return undefined;
	}
}

/** What a machine's failure on the folder `path` means for the owner; a cancel stays a cancel. */
function failed(error: FileError, path: string): NotOpened {
	switch (error.code) {
		case "aborted":
			throw error;
		case "not_found":
		case "not_directory":
			return { kind: "unreachable", message: messages.message("folderMissing", path) };
		case "permission_denied":
			return { kind: "invalid", message: messages.message("noAccess", path) };
		default:
			return { kind: "unreachable", message: messages.message("machineUnavailable") };
	}
}
