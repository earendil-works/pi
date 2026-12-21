// Where the Files pane shows, as its piece of the address (`~side/pi.files.pane/<conversation>/<machine>/<path…>`),
// and where the File pane shows (`~side/pi.files.file/<machine>/<path…>`). No spot is the pane's start (where the
// conversation works, else This device's home), never written into the address; no conversation is the view's own.

import {
	checkValue,
	fileUrlPath,
	isFullPath,
	pathSegments,
	resolvedPath,
	segmentsPath,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** A machine and a full path on it: where the pane shows. */
export type FilesSpot = { readonly machine: MachineId; readonly path: string };

/** A spot's route shape (the File pane's): a spot, or none (the start). */
export const filesRoute: RouteShape<FilesSpot | undefined> = {
	parse: (segments) => {
		const [machine, ...names] = segments;
		if (machine === undefined) return { value: undefined, inner: [] };
		// A segment of the address: checked against the brand's schema before it is taken as one.
		if (checkValue(MachineId, machine) !== undefined) return undefined;
		// One name per segment: a separator inside a name (an encoded `/`, a pasted `tmp%2F.`) would hide a name the
		// formatter refuses; `segmentsPath` refuses it.
		const path = segmentsPath(names);
		return path === undefined ? undefined : { value: { machine: machine as MachineId, path }, inner: [] };
	},
	format: (spot) => (spot === undefined ? [] : [spot.machine, ...pathSegments(spot.path)]),
};

/**
 * Where the Files pane shows: the conversation whose location it starts at (none: the view's own), and a spot (none:
 * that conversation's start).
 */
export type FilesView = { readonly conversation?: ConversationKey; readonly spot?: FilesSpot };

/**
 * The Files pane's route shape: a conversation, then a spot; either may be left out. A machine's id is a thing's
 * (a UUID, never digits alone), so a first segment that is a conversation's key is one, and an address written before
 * the pane named a conversation (`<machine>/<path…>`) still reads as its spot.
 */
export const filesPaneRoute: RouteShape<FilesView | undefined> = {
	parse: (segments) => {
		const [first, ...rest] = segments;
		// A segment of the address: checked against the brand's schema before it is taken as one.
		const named = first !== undefined && checkValue(ConversationKey, first) === undefined;
		const spot = filesRoute.parse(named ? rest : segments);
		if (spot === undefined) return undefined;
		const view: FilesView = {
			...(named ? { conversation: first as ConversationKey } : {}),
			...(spot.value === undefined ? {} : { spot: spot.value }),
		};
		return { value: view.conversation === undefined && view.spot === undefined ? undefined : view, inner: [] };
	},
	format: (view) => [
		...(view?.conversation === undefined ? [] : [view.conversation]),
		...filesRoute.format(view?.spot),
	],
};

/**
 * Path `path` as a tool's call names it, full: as the coding tools place it (as written, a leading `@` and Unicode
 * spaces kept, a `file://` URL as its path), as it is when full, else in `folder` (a session's location), its `.` and
 * `..` resolved by the rules of the system it is spelled for (`full-paths.ts`); none for a relative path without a
 * folder, or one from a home folder (`~`), which only the machine knows.
 */
export function fullPath(path: string, folder: string | undefined): string | undefined {
	const named = urlPath(path);
	if (named.startsWith("~")) return undefined;
	if (isFullPath(named)) return resolvedPath(named, "");
	return folder === undefined ? undefined : resolvedPath(folder, named);
}

/** `path` as the coding tools place it: a `file://` URL's path, anything else as written. */
function urlPath(path: string): string {
	if (!path.startsWith("file://")) return path;
	try {
		return fileUrlPath(new URL(path));
	} catch {
		// A malformed URL stays an ordinary path, as the tools keep it.
		return path;
	}
}
