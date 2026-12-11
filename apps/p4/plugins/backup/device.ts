// This Pi server's device id, as its backup slots name it (`BackupDevice`, once per server; every session's worker
// gets it through `SessionBackup.device`): per installation, in a private file of the data directory and not in the
// server's store, because that store is backed up: a Pi restored onto another server names its new slots with its own
// device, so the history shows which server continued a session, and a server finding another's slot where it expected
// its own knows another continued the session. Two servers on the same account have two ids: the account says whose
// backup it is, the device which server wrote each slot.
//
// Caveat: a copy of the whole data directory made by hand (not a backup and a restore) carries this file along, and the
// two servers then share an id (ERNDL-1094, "a machine's identity is a file that a copy of the data directory
// duplicates"). How devices get their ids (ERNDL-731) decides whether this file stays.

import { randomUUID } from "node:crypto";
import type { Context, FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { type ExecutionEnv, NodeExecutionEnv, ServerRuntime } from "@earendil-works/p4/v1/server";
import { DeviceId } from "./contract.ts";
import { backupPlugin } from "./plugin.ts";

/** This Pi server's device id: read or made when the object starts, before it goes live. */
export const BackupDevice = backupPlugin.local("device", { version: 1, params: {}, members: { device: DeviceId } });

/** Serves `BackupDevice` on `host`: a failure to read the id fails the object, and the next hold tries again. */
export function serveDevice(host: FacetHost<P4Principal>): void {
	host.serve(BackupDevice, (_params, self) => {
		const { dataDir } = self.registry(ServerRuntime).value;
		const device = self.writable(NO_DEVICE);
		self.open(
			async (ctx) => device.set(await deviceId(dataDir, ctx)),
			() => {},
		);
		return { device: self.derive([device], ([value]) => value) };
	});
}

/** The device id before it was read (the object is not live yet): none, made here. */
const NO_DEVICE = "" as DeviceId;

/** The file in the data directory that keeps the id. */
const FILE = "backup-device.json";

/**
 * This Pi's device id: read from the data directory `dataDir`, or made once and written there (flushed, renamed and
 * its directory flushed, so it survives a power loss). A missing file, or one holding no id (edited by hand, torn),
 * gets a new id: the slots made under the old one stay as they are. Any other failure to read it fails: a passing one
 * (out of file handles) must not replace a good id.
 */
export async function deviceId(dataDir: string, context: Context): Promise<DeviceId> {
	const env: ExecutionEnv = new NodeExecutionEnv({ cwd: dataDir });
	const read = await env.readTextFile(FILE, context);
	if (!read.ok && read.error.code !== "not_found") throw read.error;
	const known = read.ok ? deviceOf(read.value) : undefined;
	if (known !== undefined) return known;
	// A device's id is made here.
	const id = randomUUID() as DeviceId;
	const temporary = `${FILE}.tmp`;
	for (const step of [
		() => env.writeFile(temporary, JSON.stringify({ device: id }), context),
		() => env.flushFile(temporary, context),
		() => env.renameFile(temporary, FILE, context),
		() => env.flushDir(".", context),
	]) {
		const done = await step();
		if (!done.ok) throw done.error;
	}
	return id;
}

/** The id a file holds, or `undefined` for one this code did not write (a trust boundary: a file on disk). */
function deviceOf(text: string): DeviceId | undefined {
	try {
		const stored: unknown = JSON.parse(text);
		if (typeof stored !== "object" || stored === null) return undefined;
		const { device } = stored as { readonly device?: unknown };
		// The id this code wrote, read back as one.
		return typeof device === "string" && device.length > 0 ? (device as DeviceId) : undefined;
	} catch {
		return undefined;
	}
}
