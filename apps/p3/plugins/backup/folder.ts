// The folder target type: a folder on one of the Pi's machines (this device, or another machine), written through that
// machine's environment by Chord's `FileSystemSyncRemote`, the same code for both. The main use is a folder on another
// device; one on this device works the same way. Its path is placed as Files places one (`files/places.ts`): absolute,
// resolved through symbolic links, never in a folder the machine hides (Pi's own data folder).

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	type FacetHost,
	obj,
	type P3Principal,
	type Static,
	str,
} from "@earendil-works/p3/v1";
import {
	type FileError,
	FileSystemSyncRemote,
	type MachineHost,
	type MachineHostResolver,
	MachineHosts,
	ServerRuntime,
} from "@earendil-works/p3/v1/server";
import { deviceId } from "./device.ts";
import { messages } from "./messages.ts";
import { BackupTargets, type BackupTargetType, type Opened } from "./targets.ts";

/** Contributes the folder target type on `host`, its slots named with this Pi's device. */
export function serveFolderTarget(host: FacetHost<P3Principal>): void {
	contribute(host, "backup.folder-target", (self) => {
		const hosts = self.registry(MachineHosts);
		const { dataDir } = self.registry(ServerRuntime).value;
		let device: Promise<string> | undefined;
		// Shared by every open after the first: no caller's cancel ends it; a failure is tried again by the next.
		const ownDevice = () => {
			if (device !== undefined) return device;
			const made = deviceId(dataDir, BACKGROUND_CONTEXT);
			device = made;
			made.catch(() => {
				if (device === made) device = undefined;
			});
			return made;
		};
		self.contribute(
			BackupTargets,
			folderTarget((machine, ctx) => hosts.value(machine, ctx), ownDevice),
		);
	});
}

/** A folder's settings: the machine (a machine's thing id) and the folder's full path on it. */
const FolderSettings = obj({ machine: str({ min: 1, max: 200 }), path: str({ min: 1, max: 4096 }) });

/** The folder target type, opening machines through `hosts` and naming slots with this Pi's device (`device`). */
export function folderTarget(hosts: MachineHostResolver, device: () => Promise<string>): BackupTargetType {
	return {
		type: "folder",
		label: messages.message("folder"),
		settings: FolderSettings,
		// `openChoice` checked them against `FolderSettings` before this open.
		open: (settings, context) => openFolder(settings as Static<typeof FolderSettings>, hosts, device, context),
	};
}

/**
 * Opens the folder `path` on machine `machine`, at its resolved path. The folder is never made: missing, it is a drive
 * or share not connected now, and making it would write the backup onto the machine's own disk below where it would
 * be mounted.
 */
async function openFolder(
	{ machine, path }: Static<typeof FolderSettings>,
	hosts: MachineHostResolver,
	device: () => Promise<string>,
	context: Context,
): Promise<Opened> {
	// The machines are POSIX (Windows: ERNDL-1059), as Files has them.
	if (!path.startsWith("/")) return { kind: "invalid", message: messages.message("notAbsolute", path) };
	const host = await reached(hosts, machine, context);
	if (host === undefined) return { kind: "unreachable", message: messages.message("machineUnavailable") };
	const real = await host.env.canonicalPath(path, context);
	if (!real.ok) return failed(real.error, path);
	if (host.hidden.some((folder) => real.value === folder || real.value.startsWith(`${folder}/`))) {
		return { kind: "invalid", message: messages.message("insidePiData") };
	}
	const info = await host.env.fileInfo(real.value, context);
	if (!info.ok) return failed(info.error, path);
	if (info.value.kind !== "directory") return { kind: "invalid", message: messages.message("notAFolder", path) };
	const remote = new FileSystemSyncRemote(host.env, real.value);
	// The machine's connection is the environments plugin's: it outlives this target.
	return { kind: "open", target: { remote, device: await device(), close: async () => {} } };
}

/** The host of machine `machine`, `undefined` when it is not there or does not connect; a cancel stays a cancel. */
async function reached(
	hosts: MachineHostResolver,
	machine: string,
	context: Context,
): Promise<MachineHost | undefined> {
	try {
		return await hosts(machine, context);
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw error;
		return undefined;
	}
}

/** What a machine's failure on the folder `path` means for the owner; a cancel stays a cancel. */
function failed(error: FileError, path: string): Opened {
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
