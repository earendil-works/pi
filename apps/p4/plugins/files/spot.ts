// Where the Files pane shows, as its piece of the address (`~side/pi.files.pane/<machine>/<path…>`): a machine and a
// full path on it, the path's names one segment each (`[machine]` alone: the machine's root). No piece is the pane's
// start (the session's location, else This device's home), never written into the address.

import { checkValue } from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import type { RouteShape } from "@earendil-works/p4/v1/web";

/** A machine and a full path on it: where the pane shows. */
export type FilesSpot = { readonly machine: MachineId; readonly path: string };

/** The pane's route shape: a spot, or none (the start). */
export const filesRoute: RouteShape<FilesSpot | undefined> = {
	parse: (segments) => {
		const [machine, ...names] = segments;
		if (machine === undefined) return { value: undefined, inner: [] };
		// A segment of the address: checked against the brand's schema before it is taken as one.
		if (checkValue(MachineId, machine) !== undefined) return undefined;
		// One name per segment: an encoded `/` (a pasted `tmp%2F.`) would hide a name the formatter refuses.
		if (names.some((name) => name === "" || name === "." || name === ".." || name.includes("/"))) return undefined;
		return { value: { machine: machine as MachineId, path: `/${names.join("/")}` }, inner: [] };
	},
	format: (spot) => (spot === undefined ? [] : [spot.machine, ...spot.path.split("/").filter((name) => name !== "")]),
};

/**
 * Path `path` as a tool's call names it, full: as the coding tools place it (as written, a leading `@` and Unicode
 * spaces kept, a `file://` URL as its path), as it is when full, else in `folder` (a session's location), its `.` and
 * `..` resolved; none for a relative path without a folder, or one from a home folder (`~`), which only the machine
 * knows.
 */
export function fullPath(path: string, folder: string | undefined): string | undefined {
	const named = urlPath(path);
	if (named.startsWith("~")) return undefined;
	if (!named.startsWith("/") && folder === undefined) return undefined;
	const names: string[] = [];
	const joined = named.startsWith("/") ? named : [folder, named].join("/");
	for (const name of joined.split("/")) {
		if (name === "" || name === ".") continue;
		if (name === "..") names.pop();
		else names.push(name);
	}
	return `/${names.join("/")}`;
}

/** `path` as the coding tools place it: a `file://` URL's path, anything else as written. */
function urlPath(path: string): string {
	if (!path.startsWith("file://")) return path;
	try {
		return decodeURIComponent(new URL(path).pathname);
	} catch {
		// A malformed URL stays an ordinary path, as the tools keep it.
		return path;
	}
}
