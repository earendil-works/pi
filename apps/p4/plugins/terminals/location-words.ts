// Where a terminal runs or opens, in plain words: the machine's name and the folder ("This device · ~/webshop"), the
// folder as `~` or `~/…` below the machine's home once that home is known, and of a deep folder only its last two
// segments ("…/T/p4-terminals-pane-9zZfRB", "~/…/apps/p4"; split by the folder's system's separator, `full-paths.ts`);
// the words come with the whole path for a tooltip. The home is `Files`' followed `home` (the files plugin's server
// object reaches the machine; one reference per page, shared by every caller), as the folder picker's words read it;
// until it is known, or for a reader the machine rule keeps out, the folder reads from its root.
// A place without a folder (a machine's home) reads `~` and holds nothing; a list of places on one machine holds its
// `Files` once (`useHome`) and words each row with `folderWords`.

import { type FolderPath, fromHome, pathBelow, pathParts, type Static, type WorkspaceId } from "@earendil-works/p4/v1";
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
export function folderWords(folder: string | undefined, home: FolderPath | undefined): PlaceWords {
	if (folder === undefined) return { text: HOME_WORDS, full: HOME_WORDS };
	const full = (home === undefined ? undefined : fromHome(folder, home)) ?? folder;
	return { text: lastSegments(folder, home), full };
}

/** How a home folder reads. */
export const HOME_WORDS = "~";

/** The segments of a deep folder its words keep: its last ones. */
const KEPT_SEGMENTS = 2;

/**
 * `folder` from `home` (`~…`) or its root, cut to its last segments after `…` when it is deeper (`~/…/apps/p4`,
 * `…/T/x`; `…\T\x` on Windows).
 */
function lastSegments(folder: string, home: FolderPath | undefined): string {
	const parts = pathParts(folder);
	if (parts === undefined) return folder;
	const { separator } = parts.rules;
	// Below a home that is no root (one at a root would say every path from it), as `fromHome` says it.
	const inHome = home === undefined ? undefined : pathBelow(home, folder);
	const below = inHome !== undefined && inHome.length < parts.names.length ? inHome : undefined;
	const names = below ?? parts.names;
	if (names.length <= KEPT_SEGMENTS) return below === undefined ? folder : [HOME_WORDS, ...below].join(separator);
	const kept = names.slice(-KEPT_SEGMENTS).join(separator);
	return below === undefined ? `…${separator}${kept}` : `${HOME_WORDS}${separator}…${separator}${kept}`;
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
