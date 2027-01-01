// Where a file attached to a message lands (`Files.attach`): the workspace's folder in the machine's uploads folder
// (`MachineHost.uploads`, Pi's uploads folder where the machine's system puts it), outside any project. A person with
// Read alone on the machine reaches that folder too (`uploadsFolderOn`, read at each check: `PlaceRules.realPath`).
// Each file gets a random prefix before the person's name (`3fa9c21b-image.png`), one no file there has: two pastes of
// `image.png` at once never meet, and an attachment never names a file already there (a person with Read lands only at
// such an address: `AttachSlots`).

import { randomBytes } from "node:crypto";
import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { joined, must, placedIn } from "./places.ts";

/** Where `name`, attached in `workspace`, lands on `at`: the uploads folder made, the file's full path in it. */
export async function attachTarget(
	at: MachineHost,
	workspace: WorkspaceId,
	name: string,
	context: Context,
): Promise<{ readonly folder: string; readonly path: string }> {
	const folder = joined(at.uploads, workspace);
	must(await at.env.createDir(folder, { recursive: true }, context));
	for (;;) {
		const target = await placedIn(at, folder, attachedName(name, randomBytes(4).toString("hex")), context);
		const there = await at.env.fileInfo(target.path, context);
		if (!there.ok && there.error.code === "not_found") return target;
		// Only the machine's not-found is an absence: another failure is the caller's to see; a name taken, another one.
		if (!there.ok) must(there);
	}
}

/** The longest name a machine takes, in UTF-8 bytes (POSIX file systems: 255). */
const NAME_BYTES = 255;

const UTF8 = new TextEncoder();

/**
 * `name` with `prefix` before it, cut to `NAME_BYTES`: its stem shortened by whole code points, its extension kept (a
 * name of only an extension, or one whose extension alone is too long, cut from its end).
 */
export function attachedName(name: string, prefix: string): string {
	const whole = `${prefix}-${name}`;
	if (UTF8.encode(whole).length <= NAME_BYTES) return whole;
	const dot = name.lastIndexOf(".");
	const extension = dot > 0 && UTF8.encode(name.slice(dot)).length < NAME_BYTES / 2 ? name.slice(dot) : "";
	const room = NAME_BYTES - UTF8.encode(`${prefix}-${extension}`).length;
	let stem = "";
	let used = 0;
	for (const point of extension === "" ? name : name.slice(0, dot)) {
		const size = UTF8.encode(point).length;
		if (used + size > room) break;
		stem += point;
		used += size;
	}
	return `${prefix}-${stem}${extension}`;
}

/**
 * Place `workspace`'s uploads folder on `at`: links resolved where it exists, else as the machine joins it (no file is
 * there yet; the first attachment makes it there).
 */
export async function uploadsFolderOn(at: MachineHost, workspace: WorkspaceId, context: Context): Promise<string> {
	const folder = joined(at.uploads, workspace);
	const real = await at.env.canonicalPath(folder, context);
	return real.ok ? real.value : folder;
}
