// The files plugin's web contract (`/v1/web`, target §18): what it offers other plugins' pages, as tokens the base
// bundle carries; their implementations come with its web facet (`Components`). `FileLink`: a path a tool card (or any
// part of a session view) names, opening it in the Files pane beside the conversation.

import type { MachineId, SessionId, WorkspaceId } from "@earendil-works/p4/v1";
import { plugin } from "@earendil-works/p4/v1/web";
import type { FilesSpot } from "./spot.ts";

/** The plugin's names on the page: its side entry's token and its component tokens. */
const filesWeb = plugin("pi.files");

/** The Files pane, a side entry of `SessionParts` at a spot: the address names it (`~side/pi.files.pane/…`). */
export const FilesPane = filesWeb.sidePart<FilesSpot | undefined>("pane");

/**
 * Path `path` of session `session` (full, or relative to the session's location), as a link that opens it in the Files
 * pane; the path as plain text where there is no pane to open (a session's own view) or it can't be placed.
 */
export const FileLink = filesWeb.component<{ readonly session: SessionId; readonly path: string }>("file-link");

/**
 * What a picker takes: the machine browsed and the workspace its machine rule is judged in, the folder it opens at
 * (resolved first; else the machine's home), what a pick hands back (a full path, resolved) and how it closes. It
 * draws its own sheet (`frame` `"sheet"`, the default): the caller renders it while its `useSheet` has the picker
 * open, and closes that sheet in `onClose` and after `onPick`. With `frame` `"inline"` it draws only its body, inside
 * the caller's own popover or sheet (the sessions plugin's `LocationPicker`: its Browse…), and `onClose` is never
 * called.
 */
export type PickerProps = {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly start?: string;
	readonly onPick: (path: string) => void;
	readonly onClose: () => void;
	readonly frame?: "sheet" | "inline";
};

/** The folder picker (`picker.tsx`, ERNDL-1438): a machine's folders, one at a time; "Use ~/code" picks the one shown. */
export const FolderPicker = filesWeb.component<PickerProps>("folder-picker");

/** The file picker (`picker.tsx`, ERNDL-1438): a machine's folders and files; a tap on a file picks it. */
export const FilePicker = filesWeb.component<PickerProps>("file-picker");

/** What Browse takes: as the folder picker, less its close and frame (Browse owns its sheet). */
export type BrowseProps = Omit<PickerProps, "onClose" | "frame">;

/**
 * Browse (`picker.tsx`, ERNDL-1438): a button beside a form's folder field that opens the folder picker over the form's
 * sheet, the pick handed to `onPick`; nothing while the files plugin isn't installed (the token has no implementation).
 */
export const FolderBrowse = filesWeb.component<BrowseProps>("folder-browse");
