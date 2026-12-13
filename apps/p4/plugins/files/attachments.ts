// Where a file attached to a message lands (`Files.attach`): the workspace's uploads folder on the machine, outside any
// project, `UPLOADS_FOLDER/<workspace>` in the machine's home, made when missing. Each file gets a name of its own
// there, a random prefix before the person's name (`3fa9c21b-image.png`): two pastes of `image.png` at once never meet,
// with no check that could race (the upload route's rename replaces what is there). The person's name stays readable
// in it; the chip shows the name alone.

import { randomBytes } from "node:crypto";
import type { Context, WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineHost } from "@earendil-works/p4/v1/server/environments";
import { UPLOADS_FOLDER } from "./contract.ts";
import { joined, must, placed, placedIn } from "./places.ts";

/** Where `name`, attached in `workspace`, lands on `at`: the uploads folder made, the file's full path in it. */
export async function attachTarget(
	at: MachineHost,
	workspace: WorkspaceId,
	name: string,
	context: Context,
): Promise<{ readonly folder: string; readonly path: string }> {
	const folder = joined(joined(await placed(at, at.home, context), UPLOADS_FOLDER), workspace);
	must(await at.env.createDir(folder, { recursive: true }, context));
	return placedIn(at, folder, attachedName(name, randomBytes(4).toString("hex")), context);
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
