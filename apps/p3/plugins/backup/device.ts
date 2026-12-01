// This Pi's device id, as its backup slots name it: per installation, in a private file of the data directory and not
// in the server's store, because that store is backed up: a Pi restored onto another server names its new slots with
// its own device, so the history shows which server continued a session.

import { randomUUID } from "node:crypto";
import type { Context } from "@earendil-works/p3/v1";
import { type ExecutionEnv, NodeExecutionEnv } from "@earendil-works/p3/v1/server";

/** The file in the data directory that keeps the id. */
const FILE = "backup-device.json";

/**
 * This Pi's device id: read from the data directory `dataDir`, or made once and written there (flushed, renamed and
 * its directory flushed, so it survives a power loss). A missing file, or one holding no id (edited by hand, torn),
 * gets a new id: the slots made under the old one stay as they are. Any other failure to read it fails: a passing one
 * (out of file handles) must not replace a good id.
 */
export async function deviceId(dataDir: string, context: Context): Promise<string> {
	const env: ExecutionEnv = new NodeExecutionEnv({ cwd: dataDir });
	const read = await env.readTextFile(FILE, context);
	if (!read.ok && read.error.code !== "not_found") throw read.error;
	const known = read.ok ? deviceOf(read.value) : undefined;
	if (known !== undefined) return known;
	const id = randomUUID();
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
function deviceOf(text: string): string | undefined {
	try {
		const stored: unknown = JSON.parse(text);
		if (typeof stored !== "object" || stored === null) return undefined;
		const { device } = stored as { readonly device?: unknown };
		return typeof device === "string" && device.length > 0 ? device : undefined;
	} catch {
		return undefined;
	}
}
