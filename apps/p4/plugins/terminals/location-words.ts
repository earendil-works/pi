// Where a terminal runs or opens, in plain words: the machine's name and the folder ("This device · ~/webshop"), the
// folder as `~` or `~/…` below the machine's home once that home is known, and of a deep folder only its last two
// segments ("…/T/p4-terminals-pane-9zZfRB", "~/…/apps/p4"; split by the folder's system's separator, `full-paths.ts`);
// the words come with the whole path for a tooltip. The home
// is asked once per held `Files` (the files plugin's server object reaches the machine: one per grant of its reference,
// shared by every caller on the page), as the folder picker's words do; until it is known, or for a reader the machine rule keeps out, the folder reads from its root.

import {
	BACKGROUND_CONTEXT,
	type FolderPath,
	fromHome,
	pathBelow,
	pathParts,
	type Static,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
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
export function useFolderWords(workspace: WorkspaceId, place: TerminalPlace | undefined): PlaceWords | undefined {
	const home = useHome(workspace, place?.machine);
	if (place === undefined) return undefined;
	if (place.folder === undefined) return { text: HOME, full: HOME };
	const full = (home === undefined ? undefined : fromHome(place.folder, home)) ?? place.folder;
	return { text: lastSegments(place.folder, home), full };
}

/** How a home folder reads. */
const HOME = "~";

/** The segments of a deep folder its words keep: its last ones. */
const KEPT_SEGMENTS = 2;

/**
 * `folder` from `home` (`~…`) or its root, cut to its last segments after `…` when it is deeper (`~/…/apps/p4`,
 * `…/T/x`; `…\T\x` on Windows).
 */
function lastSegments(folder: FolderPath, home: FolderPath | undefined): string {
	const parts = pathParts(folder);
	if (parts === undefined) return folder;
	const said = home === undefined ? undefined : fromHome(folder, home);
	const below = home === undefined || said === undefined ? undefined : pathBelow(home, folder);
	const names = below ?? parts.names;
	if (names.length <= KEPT_SEGMENTS) return said ?? folder;
	const { separator } = parts.rules;
	const kept = names.slice(-KEPT_SEGMENTS).join(separator);
	return below === undefined ? `…${separator}${kept}` : `${HOME}${separator}…${separator}${kept}`;
}

/** Machine `machine`'s home once reached through `Files { workspace, machine }`; none until then or ever. */
function useHome(workspace: WorkspaceId, machine: MachineId | undefined): FolderPath | undefined {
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
