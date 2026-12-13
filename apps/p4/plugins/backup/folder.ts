// The folder target type: a folder on one of the Pi's machines (This device, or another machine kind's), written
// through that machine's host by Chord's `FileSystemSyncRemote`, the same code for every machine. The machine is one
// living in Pi (the owner picks it there), reached as the server through the environments plugin's keeper
// (`MachineConnections`, `reachMachine`: by its kind, on the connection it keeps). Its path is placed when the choice
// is stored (`complete`: `placedFolder`, the machine's spelling, links resolved), so a link to a folder and the folder
// are one target (`samePlace`: `===`); never in a folder the machine hides (Pi's own data folder), and never made. It
// is this Pi's
// alone: two Pis never share a backup folder (a folder is on a machine's own disk; a Pi restored on a new machine backs
// up to its own). A session's backup is deleted as its folder, its copies kept.

import {
	type Context,
	contribute,
	type FacetHost,
	type FolderPath,
	isFullPath,
	obj,
	type P4Principal,
	pathBelow,
	resolvedPath,
	type SessionId,
	type Static,
	str,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type FileError, FileSystemSyncRemote, placedFolder, Things } from "@earendil-works/p4/v1/server";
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
		// Stored placed: the machine's spelling of the folder; one that doesn't open now keeps its path as asked (opening
		// it says why).
		complete: async (settings, context) => {
			const asked = settings as Static<typeof FolderSettings>;
			const found = await foundFolder(asked, hosts, context);
			return found.kind === "found" ? { machine: asked.machine, path: found.root } : asked;
		},
		// A folder's place is its machine and its placed path: a link to a folder and the folder are one target.
		samePlace: (a, b) => {
			const [left, right] = [a as Static<typeof FolderSettings>, b as Static<typeof FolderSettings>];
			return left.machine === right.machine && left.path === right.path;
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
): Promise<{ readonly kind: "found"; readonly host: MachineHost; readonly root: FolderPath } | NotOpened> {
	if (!isFullPath(path)) return { kind: "invalid", message: messages.message("notAbsolute", path) };
	const host = await reached(hosts, machine, context);
	if (host === undefined) return { kind: "unreachable", message: messages.message("machineUnavailable") };
	const placed = await placedFolder(host.env, path, context);
	if (!placed.ok) {
		if (placed.error.code === "not_directory")
			return { kind: "invalid", message: messages.message("notAFolder", path) };
		return failed(placed.error, path);
	}
	if (host.hidden.some((folder) => pathBelow(folder, placed.value) !== undefined)) {
		return { kind: "invalid", message: messages.message("insidePiData") };
	}
	return { kind: "found", host, root: placed.value };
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
