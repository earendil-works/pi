// Where a terminal runs or opens, in plain words: the machine's name and the folder ("This device · ~/webshop"), the
// folder as `~` or `~/…` below the machine's home once that home is known, and of a deep folder only its last two
// segments ("…/T/p4-terminals-pane-9zZfRB", "~/…/apps/p4"); the words come with the whole path for a tooltip. The home
// is asked once per held `Files` (the files plugin's server object reaches the machine: one per grant of its reference,
// shared by every caller on the page), as the folder picker's words do; until it is known, or for a reader the machine rule keeps out, the folder reads from its root.
// A place without a folder (a machine's home) reads `~` and holds nothing; a list of places on one machine holds its
// `Files` once (`useHome`) and words each row with `folderWords`.

import { BACKGROUND_CONTEXT, type FolderPath, type Static, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId, MachineRow } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import { type PlainAccess, useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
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
 * Machine `machine`'s home once reached through `Files { workspace, machine }`; none until then or ever, and none held
 * for no machine.
 */
export function useHome(workspace: WorkspaceId, machine: MachineId | undefined): FolderPath | undefined {
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, NO_READ);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const [known, setKnown] = useState<{ readonly of: FilesAccess; readonly home: FolderPath }>();
	useEffect(() => {
		if (files === undefined) return;
		let shown = true;
		homeOf(files).then(
			(home) => {
				if (shown) setKnown({ of: files, home });
			},
			// Unknown stays unknown: the words show the full path.
			() => {},
		);
		return () => {
			shown = false;
		};
	}, [files]);
	return known !== undefined && known.of === files ? known.home : undefined;
}

/** A hold reading no state member: `Files` has none. */
const NO_READ = [] as const;

/** What the words call of a machine's `Files`: its methods, every one plain. */
type FilesAccess = PlainAccess<typeof Files>;

/**
 * Each held `Files`' `home` answer, shared by every caller on the page (a reference is one per page, `useHeld`, and its
 * `plain` one object per grant).
 */
const homes = new WeakMap<FilesAccess, Promise<FolderPath>>();

/** `files`' home, asked at its first caller; one that failed is asked again by the next. */
function homeOf(files: FilesAccess): Promise<FolderPath> {
	const asked = homes.get(files);
	if (asked !== undefined) return asked;
	const answer = files.home({}, BACKGROUND_CONTEXT);
	homes.set(files, answer);
	answer.catch(() => homes.delete(files));
	return answer;
}
