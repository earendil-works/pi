// The files plugin's web contract (`@earendil-works/p4/v1/web/files`, target §18): what it offers other plugins' pages.
// Tokens, their implementations coming with its web facet (`Components`); and `FileLinks`, which places its token and
// keeps what it holds without it, with the links it gives read through a named context.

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
import { namedContext, plugin, useComponent } from "@earendil-works/p4/v1/web";
import {
	type ComponentType,
	createElement,
	type ReactNode,
	useCallback,
	useContext,
	useMemo,
	useSyncExternalStore,
} from "react";
import type { DownloadLasts } from "./contract.ts";
import { filesPlugin } from "./plugin.ts";
import type { FilesSpot } from "./spot.ts";

/** The plugin's names on the page: its side entry's token and its component tokens. */
const filesWeb = plugin("pi.files");

/** The Files pane, a side entry of `SessionParts` at a spot: the address names it (`~side/pi.files.pane/…`). */
export const FilesPane = filesWeb.sidePart<FilesSpot | undefined>("pane");

/**
 * The File pane, a side entry of `SessionParts` showing one file by its viewers
 * (`~side/pi.files.file/<machine>/<path…>`), a tab per file grouped beside the chat: the Files pane and a file's
 * chip open it (as the pending tab, which the next file replaces until the person keeps it), no toggle does.
 */
export const FilePane = filesWeb.sidePart<FilesSpot | undefined>("file");

/**
 * Path `path` of session `session` (full, or relative to the session's location; a relative one in its location's
 * folder), placed on the session's start machine, shown in place (a tool card's file) by the viewers its name has, cut
 * to the card's height with Show more; nothing for a file only the text viewer shows (its text is the card's already),
 * nor for a reader without Use on its machine or a path that can't be placed.
 */
export const FilePreview = filesWeb.component<{ readonly session: SessionId; readonly path: string }>("file-preview");

/** What `FileLinks` is placed with: the session whose files the links it holds name, and what it holds. */
export type FileLinksProps = { readonly session: SessionId; readonly children: ReactNode };

/**
 * Gives what it holds links to session `session`'s files (`useFileLink`): a path as a tool names it (full, or relative
 * to the session's location; a tool's spelling) placed on the session's start machine, as `FilePreview` places it, and
 * asked of the machine once per path while it holds it; a link opens the file in the File pane's pending tab of the
 * session's area, at a line when given (its text shown, the line in sight and marked). Its children as they are, with
 * no links, where the session has no files the reader may use, where it shows without an area, and while no page facet
 * implements `FileLinksProvider` (the files plugin's not loaded): what it holds never goes with the links.
 */
export function FileLinks(props: FileLinksProps): ReactNode {
	const Provider = useComponent(FileLinksProvider);
	return Provider === undefined ? props.children : createElement(Provider, props);
}

/** The token `FileLinks` places, its links' provider (the files plugin's `file-links.tsx`). */
export const FileLinksProvider = filesWeb.component<FileLinksProps>("file-links");

/** The links `FileLinks` gives what it holds: what a path names, followed, and its file's opening. */
export type FileLinking = {
	/** Whether `path` names a file now (`undefined` while it is asked: a follow asks it). */
	readonly named: (path: string) => boolean | undefined;
	/** Calls `changed` when what `path` names changes, until the returned function is called; asks for it if unknown. */
	readonly follow: (path: string, changed: () => void) => () => void;
	/** Opens the file `path` names in the File pane's pending tab at `line` (1-based; none: where it was). */
	readonly open: (path: string, line: number | undefined) => void;
};

/** The links of the `FileLinks` around a component (named: every importer bundles a copy of this contract). */
export const FileLinkingContext = namedContext<FileLinking | undefined>(filesPlugin.id("file-linking"), undefined);

/**
 * The link to the file `path` names (as a tool names it), inside `FileLinks`: its opening, at `line` when given, once
 * the machine said it names a file; `undefined` while it is asked, where it names none, and outside `FileLinks`.
 */
export function useFileLink(path: string): ((line?: number) => void) | undefined {
	const linking = useContext(FileLinkingContext);
	const follow = useCallback(
		(changed: () => void) => (linking === undefined ? NOT_FOLLOWED : linking.follow(path, changed)),
		[linking, path],
	);
	const named = useSyncExternalStore(follow, () => linking?.named(path));
	return useMemo(
		() => (linking === undefined || named !== true ? undefined : (line?: number) => linking.open(path, line)),
		[linking, named, path],
	);
}

/** The end of no following. */
const NOT_FOLLOWED = () => {};

/** Where a file shows: in its own pane (the File pane: the whole file), or `inline` in a card (cut, Show more). */
export type FilePlace = "pane" | "inline";

/**
 * A file as a viewer gets it: its name, full path and size, and how its bytes are read (as the reader, its `Files`).
 *
 */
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

/**
 * What a viewer's component gets: the file, where it shows, where it reports how its showing stands, and the line asked
 * for (a file opened at a line, `FileLinks`: 1-based), which a viewer that shows lines marks (the File pane brings the
 * mark, `[data-files-line-mark]`, into sight).
 */
export type FileViewerProps = {
	readonly file: ViewedFile;
	readonly place: FilePlace;
	readonly onStatus: (status: ViewerStatus) => void;
	readonly line?: number | undefined;
};

/**
 * A way to show files, a tab of the file's card (`title`, "Page", "Picture") for the names whose extension it lists
 * (lower case, no dot): `viewer` names it, `<plugin>.<short>`. `holds` says what such files are: `text` (a page, a
 * drawing in SVG, Markdown: the text viewer is a tab after it) or `bytes` (a picture, a sound: only its own tab).
 * `previews` says whether a tool card's file shows in place by it (`FilePreview`: a picture, a page), or not because
 * the card holds the file's text already (Markdown rendered: its words are the card's).
 * `Viewer` draws the file inside the card's media, mounted while loading and on failure too (it reports both through
 * `onStatus`, the card showing its placeholder and its text).
 */
export type FileViewer = {
	readonly viewer: string;
	readonly title: MessageData;
	readonly extensions: readonly string[];
	readonly holds: "text" | "bytes";
	readonly previews: boolean;
	readonly component: ComponentType<FileViewerProps>;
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

/** The folder picker (`picker.tsx`): a machine's folders, one at a time; "Use ~/code" picks the one shown. */
export const FolderPicker = filesWeb.component<PickerProps>("folder-picker");

/** The file picker (`picker.tsx`): a machine's folders and files; a tap on a file picks it. */
export const FilePicker = filesWeb.component<PickerProps>("file-picker");
