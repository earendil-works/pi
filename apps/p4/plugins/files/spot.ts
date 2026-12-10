// Where the Files pane shows, as its piece of the address (`~side/pi.files.pane/<machine>/<path…>`): a machine and a
// full path on it, the path's names one segment each (`[machine]` alone: the machine's root). No piece is the pane's
// start (the session's location, else This device's home), never written into the address.

import { checkValue } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { RouteShape } from "@earendil-works/p4/v1/web";
import { FilesMachine } from "./contract.ts";

/** A machine and a full path on it: where the pane shows. */
export type FilesSpot = { readonly machine: MachineId; readonly path: string };

/** The pane's route shape: a spot, or none (the start). */
export const filesRoute: RouteShape<FilesSpot | undefined> = {
	parse: (segments) => {
		const [machine, ...names] = segments;
		if (machine === undefined) return { value: undefined, inner: [] };
		// A segment of the address: checked against the brand's schema before it is taken as one.
		if (checkValue(FilesMachine, machine) !== undefined) return undefined;
		if (names.some((name) => name === "" || name === "." || name === "..")) return undefined;
		return { value: { machine: machine as MachineId, path: `/${names.join("/")}` }, inner: [] };
	},
	format: (spot) => (spot === undefined ? [] : [spot.machine, ...spot.path.split("/").filter((name) => name !== "")]),
};

/**
 * Path `path` as a tool's call names it, full: spelled as the coding tools read it (Durable's `normalizeToolPath`: a
 * leading `@` dropped, Unicode spaces as plain ones; a `file://` URL as its path), as it is when full, else in `folder`
 * (a session's location), its `.` and `..` resolved; none for a relative path without a folder, or one from a home
 * folder (`~`), which only the machine knows.
 */
export function fullPath(path: string, folder: string | undefined): string | undefined {
	const spelled = toolSpelling(path);
	if (spelled.startsWith("~")) return undefined;
	if (!spelled.startsWith("/") && folder === undefined) return undefined;
	const names: string[] = [];
	const joined = spelled.startsWith("/") ? spelled : [folder, spelled].join("/");
	for (const name of joined.split("/")) {
		if (name === "" || name === ".") continue;
		if (name === "..") names.pop();
		else names.push(name);
	}
	return `/${names.join("/")}`;
}

/** The spaces the coding tools read as plain ones (Durable's `UNICODE_SPACES`). */
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/** `path` as the coding tools read it, before they place it: Durable's `normalizeToolPath`, and a `file://` URL's path. */
function toolSpelling(path: string): string {
	const spaced = path.replace(UNICODE_SPACES, " ");
	const named = spaced.startsWith("@") ? spaced.slice(1) : spaced;
	if (!named.startsWith("file://")) return named;
	try {
		return decodeURIComponent(new URL(named).pathname);
	} catch {
		// A malformed URL stays an ordinary path, as the tools keep it.
		return named;
	}
}
