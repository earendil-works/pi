// Where a terminal runs or opens, in plain words: the machine's name and the folder ("This device · ~/webshop"), the
// folder as `~` or `~/…` below the machine's home once that home is known, and of a deep folder only its last two
// segments ("…/T/p4-terminals-pane-9zZfRB", "~/…/apps/p4"); the words come with the whole path for a tooltip. The home
// is `Files`' followed `home` (the files plugin's server object reaches the machine; one reference per page, shared by
// every caller), as the folder picker's words read it; until it is known, or for a reader the machine rule keeps out,
// the folder reads from its root.
// A place without a folder (a machine's home) reads `~` and holds nothing; a list of places on one machine holds its
// `Files` once (`useHome`) and words each row with `folderWords`.

import type { FolderPath, Static, WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId, MachineRow } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import { useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import type { TerminalPlace } from "./own.ts";

/** The machines the person is let in on in the session, as `useMachines` answers them. */
export type MachineRows = readonly Static<typeof MachineRow>[];

/** Words for a place: `text` to show, `full` with the whole path (a tooltip's). */
export type PlaceWords = { readonly text: string; readonly full: string };

/**
 * `place` in words, seen from `workspace` (see the file's head); `undefined` for none, or while `machines` (naming its
 * machine) load.
 */
export function useLocationWords(
	workspace: WorkspaceId,
	place: TerminalPlace | undefined,
	machines: MachineRows | undefined,
): PlaceWords | undefined {
	const { t } = useMessages(messages);
	const folder = useFolderWords(workspace, place);
	if (place === undefined || folder === undefined || machines === undefined) return undefined;
	const name = machines.find((row) => row.machine === place.machine)?.name ?? t("machineGone");
	return { text: t("machineFolder", name, folder.text), full: t("machineFolder", name, folder.full) };
}

/** `place`'s folder in words, seen from `workspace` (see the file's head): `~` for its machine's home or none. */
function useFolderWords(workspace: WorkspaceId, place: TerminalPlace | undefined): PlaceWords | undefined {
	// No folder: its home, `~`, whatever the home is: nothing to ask.
	const home = useHome(workspace, place?.folder === undefined ? undefined : place.machine);
	return place === undefined ? undefined : folderWords(place.folder, home);
}

/** Folder `folder` in words below `home` (none known: from its root); `undefined` (a machine's home) is `~`. */
export function folderWords(folder: FolderPath | undefined, home: FolderPath | undefined): PlaceWords {
	if (folder === undefined) return { text: HOME_WORDS, full: HOME_WORDS };
	const below = belowHome(folder, home);
	return { text: lastSegments(below), full: below };
}

/** How a home folder reads. */
export const HOME_WORDS = "~";

/** `folder` as `~` or `~/…` when it is `home` or below it, else as it is. */
function belowHome(folder: FolderPath, home: FolderPath | undefined): string {
	if (home === undefined) return folder;
	if (folder === home) return HOME_WORDS;
	return folder.startsWith(`${home}/`) ? `${HOME_WORDS}${folder.slice(home.length)}` : folder;
}

/** The segments of a deep folder its words keep: its last ones. */
const KEPT_SEGMENTS = 2;

/** `folder` (`~/…` or from the root) cut to its last segments after `…/` when it is deeper (`~/…/` below the home). */
function lastSegments(folder: string): string {
	const segments = folder.split("/");
	// One more: the root's empty segment, or `~`.
	if (segments.length <= KEPT_SEGMENTS + 1) return folder;
	const kept = segments.slice(-KEPT_SEGMENTS).join("/");
	return segments[0] === HOME_WORDS ? `${HOME_WORDS}/…/${kept}` : `…/${kept}`;
}

/**
 * Machine `machine`'s home as `Files { workspace, machine }` follows it; none while it loads, for a reader the machine
 * rule keeps out or a failed read (the words then read from the root, nothing else depends on it), and none held for
 * no machine.
 */
export function useHome(workspace: WorkspaceId, machine: MachineId | undefined): FolderPath | undefined {
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, HOME);
	const home = hold.kind === "ready" ? hold.held.data.home : undefined;
	return home?.kind === "found" ? home.home : undefined;
}

/** What the words read of a machine's `Files`: its home. */
const HOME = ["home"] as const;
