// The folder kind of backup target: a folder on one of the Pi's machines (This device, or a hand), written through
// that machine's environment by Chord's `FileSystemSyncRemote`, the same code for both. The main use is a folder on
// another device; one on this device works the same way.

import { posix, win32 } from "node:path";
import { type Context, obj, type Static, str } from "@earendil-works/p3/v1";
import { FileSystemSyncRemote, type MachineHostResolver } from "@earendil-works/p3/v1/server";
import { messages } from "./messages.ts";
import type { BackupTargetType, Opened } from "./targets.ts";

/** A folder's settings: the machine (a machine's thing id) and the folder's full path on it. */
const FolderSettings = obj({ machine: str({ min: 1, max: 200 }), path: str({ min: 1, max: 4096 }) });

/** The folder kind, opening machines through `hosts` and naming slots with this Pi's device (`device`). */
export function folderTarget(hosts: MachineHostResolver, device: () => Promise<string>): BackupTargetType {
	return {
		type: "folder",
		label: messages.message("folder"),
		settings: FolderSettings,
		// Checked against `FolderSettings` when the owner set them: the backup store keeps only checked settings.
		open: (settings, context) => openFolder(settings as Static<typeof FolderSettings>, hosts, device, context),
	};
}

/**
 * Opens the folder `path` on machine `machine`. The folder is never made: missing, it is a drive or share not connected
 * now, and making it would write the backup onto the machine's own disk below where it would be mounted.
 */
async function openFolder(
	{ machine, path }: Static<typeof FolderSettings>,
	hosts: MachineHostResolver,
	device: () => Promise<string>,
	context: Context,
): Promise<Opened> {
	if (!posix.isAbsolute(path) && !win32.isAbsolute(path)) {
		return { kind: "invalid", message: messages.message("notAbsolute", path) };
	}
	const host = await hosts(machine, context).catch(() => undefined);
	if (host === undefined) return { kind: "unreachable", message: messages.message("machineUnavailable") };
	if (host.hidden.some((hidden) => inside(path, hidden))) {
		return { kind: "invalid", message: messages.message("insidePiData") };
	}
	const info = await host.env.fileInfo(path, context);
	if (!info.ok) {
		switch (info.error.code) {
			case "not_found":
			case "not_directory":
				return { kind: "unreachable", message: messages.message("folderMissing", path) };
			case "permission_denied":
			case "invalid":
				return { kind: "invalid", message: messages.message("badTargetSettings", info.error.message) };
			default:
				return { kind: "unreachable", message: messages.message("machineUnavailable") };
		}
	}
	if (info.value.kind !== "directory") return { kind: "invalid", message: messages.message("notAFolder", path) };
	const remote = new FileSystemSyncRemote(host.env, path);
	// The machine's connection is the environments plugin's: it outlives this target.
	return { kind: "open", target: { remote, device: await device(), close: async () => {} } };
}

/** Whether `path` is `root` or below it, in the path style `root` is written in. */
function inside(path: string, root: string): boolean {
	const style = posix.isAbsolute(root) ? posix : win32;
	const relative = style.relative(root, path);
	return relative === "" || (!relative.startsWith("..") && !style.isAbsolute(relative));
}
