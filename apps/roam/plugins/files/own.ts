// The files plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import { pathSegments, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { filesPlugin } from "./plugin.ts";

/** The download route's path: below it, the file's workspace and machine, then its full path's names. */
export const DOWNLOAD_PATH = filesPlugin.route("download");

/** The page route's path: below it, as below the download's, the page's workspace, machine and path. */
export const PAGE_PATH = filesPlugin.route("page");

/** The query parameter of an attachment's upload address carrying its slot's secret (`AttachSlots`). */
export const SLOT_PARAM = "slot";

/** The upload route's path (`PUT`): below it, as below the download's, the target's workspace, machine and path. */
export const UPLOAD_PATH = filesPlugin.route("upload");

/**
 * The download route's address of file `path` (full) of `machine` from `workspace`: the target is in the path, so a
 * sign-in for the address (`Files.download`'s URL) is one for that file only.
 */
export function downloadPath(workspace: WorkspaceId, machine: MachineId, path: string): string {
	return transferPath(DOWNLOAD_PATH, workspace, machine, path);
}

/** The page route's address of HTML file `path` (full) of `machine` from `workspace`, as `downloadPath`'s. */
export function pagePath(workspace: WorkspaceId, machine: MachineId, path: string): string {
	return transferPath(PAGE_PATH, workspace, machine, path);
}

/** The upload route's address of new file `path` (full) of `machine` from `workspace`, as `downloadPath`'s. */
export function uploadPath(workspace: WorkspaceId, machine: MachineId, path: string): string {
	return transferPath(UPLOAD_PATH, workspace, machine, path);
}

/**
 * Route `route`'s address of file `path` of `machine` from `workspace`: each id, then each of the path's segments
 * (`pathSegments`: its names, a Windows root first).
 */
function transferPath(route: string, workspace: WorkspaceId, machine: MachineId, path: string): string {
	return [route, workspace, machine, ...pathSegments(path)]
		.map((segment, at) => (at === 0 ? segment : encodeURIComponent(segment)))
		.join("/");
}
