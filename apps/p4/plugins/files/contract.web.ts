// The files plugin's web contract (`/v1/web`, target §18): what it offers other plugins' pages, as tokens the base
// bundle carries; their implementations come with its web facet (`Components`). `FileLink`: a path a tool card (or any
// part of a session view) names, opening it in the File pane beside the conversation; `FilePreview`: a file shown in
// place by its viewers; `FileViewers`: the ways files show, which any plugin adds to (`fileViewer`).

import {
	type Context,
	collect,
	type FacetSelf,
	type MessageData,
	type SessionId,
	type TableItem,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { plugin } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import type { DownloadLasts } from "./contract.ts";
import { filesPlugin } from "./plugin.ts";
import type { FilesSpot } from "./spot.ts";

/** The plugin's names on the page: its side entry's token and its component tokens. */
const filesWeb = plugin("pi.files");

/** The Files pane, a side entry of `SessionParts` at a spot: the address names it (`~side/pi.files.pane/…`). */
export const FilesPane = filesWeb.sidePart<FilesSpot | undefined>("pane");

/**
 * The File pane, a side entry of `SessionParts` showing one file by its viewers
 * (`~side/pi.files.file/<machine>/<path…>`): the Files pane and `FileLink` open it, no toggle does.
 */
export const FilePane = filesWeb.sidePart<FilesSpot | undefined>("file");

/**
 * Path `path` of session `session` (full, or relative to the session's location), as a link that opens it in the File
 * pane; the path as plain text where there is no pane to open (a session's own view) or it can't be placed.
 */
export const FileLink = filesWeb.component<{ readonly session: SessionId; readonly path: string }>("file-link");

/**
 * Path `path` of session `session`, placed as `FileLink` places it, shown in place (a tool card's file) by the viewers
 * its name has, cut to the card's height with Show more; nothing for a file only the text viewer shows (its text is
 * the card's already), nor for a reader without Use on its machine or a path that can't be placed.
 */
export const FilePreview = filesWeb.component<{ readonly session: SessionId; readonly path: string }>("file-preview");

/** Where a file shows: in its own pane (the File pane: the whole file), or `inline` in a card (cut, Show more). */
export type FilePlace = "pane" | "inline";

/** A file as a viewer gets it: its name, full path and size, and how its bytes are read (as the reader, its `Files`). */
export type ViewedFile = {
	readonly name: string;
	readonly path: string;
	readonly size: number;
	/** Its text, or `undefined` past what `Files.read` answers as text (too large, not UTF-8). */
	text(ctx: Context): Promise<string | undefined>;
	/** An address its bytes download from as `Files.download` gives it (typed by its name), lasting `lasts`. */
	url(lasts: DownloadLasts, ctx: Context): Promise<string>;
	/** An address showing it as a static page, for a frame (`Files.page`: an HTML file, its scripts off). */
	page(ctx: Context): Promise<string>;
};

/** How a viewer's showing stands: under way, shown, or failed, with the text the card says in its place. */
export type ViewerStatus =
	| { readonly kind: "loading" }
	| { readonly kind: "shown" }
	| { readonly kind: "failed"; readonly text: string };

/** What a viewer's component gets: the file, where it shows, and where it reports how its showing stands. */
export type FileViewerProps = {
	readonly file: ViewedFile;
	readonly place: FilePlace;
	readonly onStatus: (status: ViewerStatus) => void;
};

/**
 * A way to show files, a tab of the file's card (`title`, "Page", "Picture") for the names whose extension it lists
 * (lower case, no dot): `viewer` names it, `<plugin>.<short>`. `holds` says what such files are: `text` (a page, a
 * drawing in SVG, Markdown: the text viewer is a tab after it) or `bytes` (a picture, a sound: only its own tab).
 * `Viewer` draws the file inside the card's media, mounted while loading and on failure too (it reports both through
 * `onStatus`, the card showing its placeholder and its text).
 */
export type FileViewer = {
	readonly viewer: string;
	readonly title: MessageData;
	readonly extensions: readonly string[];
	readonly holds: "text" | "bytes";
	readonly Viewer: ComponentType<FileViewerProps>;
};

/**
 * Every viewer, by its `viewer` in plugin order (the first by plugin name wins a name; a second is reported): a file
 * shows by every one listing its extension, in that order, then by the text viewer unless one holds `bytes`; a file
 * none lists, by the text viewer alone.
 */
export const FileViewers = filesPlugin.registry<readonly FileViewer[], ReadonlyMap<string, TableItem<FileViewer>>>(
	"viewers",
	{ version: 1 },
);

/** Adds viewer `viewer` to the files every card and the File pane show. */
export function fileViewer(self: FacetSelf, viewer: FileViewer): void {
	collect(self, FileViewers, [viewer]);
}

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
