// The folder and file pickers and Browse (ERNDL-1438; the tokens `FolderPicker`, `FilePicker`, `FolderBrowse` in
// `contract.web.ts`): one machine browsed through Files' server object (`Files { workspace, machine }`: the machine
// rule), at the caller's folder resolved through `info` (a link, a trailing `/`, `..`), else at
// the machine's home, so every folder shown is resolved. A folder's entries come a page at a time (folders first, then
// by name); the folder picker shows only folders and reads no page past them (a link sorts with the files, so a linked
// folder is not offered: a folder reached only through a link is picked by browsing to where the link leads). Moving
// between folders is the picker's own state, never a history step (a navigation from inside a sheet would take its
// entry); its close button and Back close it, Back with the sheets under it (the base's stack). The folder picker picks
// the folder shown, the file picker a file by a tap (a link resolved first: to a folder it opens). Every answer belongs
// to the machine, the place and the open picker it was asked for: one that comes after any of them changed is dropped
// (each place is listed by its own `PlaceView`, so its crumbs never show over the place before's rows), and a link's
// lookup to the person's latest pick.
//
// Its look is the folder picker's of the sessions plugin (`LocationPicker`, whose Browse… embeds it with `frame`
// `"inline"`): the path as crumbs (`~ › code` below the machine's home, else `/ › srv`), each a tap back up; a filter over
// the names loaded; the folder picker's first row "Use ~/code", picking the folder shown; then the entries as choice
// rows (a folder with its ›), More while the listing goes on; loading, an empty folder and a failure (with Retry) as
// notes. Its own sheet (`SheetFrame`: a full-screen sheet on a phone, a modal on a desktop) unless the caller's
// popover or sheet holds it.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, matchesWords, withAbortSignal, withCancel } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	DescriptionIcon,
	FolderIcon,
	LinkIcon,
	SheetFrame,
	useErrorText,
	useMessages,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { memo, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Unavailable } from "./answer.tsx";
import type { FileEntry, FilesCursor } from "./contract.ts";
import type { BrowseProps, PickerProps } from "./contract.web.ts";
import { Crumbs, shortened } from "./crumbs.tsx";
import { type FilesAccess, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import styles from "./picker.module.css";

/** The folder picker: `FolderPicker`'s implementation. */
export function FolderPickerSheet(props: PickerProps) {
	return <PickerSheet {...props} pick="folder" />;
}

/** The file picker: `FilePicker`'s implementation. */
export function FilePickerSheet(props: PickerProps) {
	return <PickerSheet {...props} pick="file" />;
}

/** Browse: `FolderBrowse`'s implementation, a button opening the folder picker over the caller's sheet. */
export function FolderBrowseButton({ workspace, machine, start, onPick }: BrowseProps) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<Button
				{...PANE_OPENS}
				data-files-browse=""
				hierarchy="secondary"
				onClick={() => sheet.open(PICKER)}
				type="button"
			>
				{t("browse")}
			</Button>
			{sheet.isOpen(PICKER) ? (
				<FolderPickerSheet
					machine={machine}
					onClose={sheet.close}
					onPick={(folder) => {
						onPick(folder);
						sheet.close();
					}}
					workspace={workspace}
					{...(start === undefined ? {} : { start })}
				/>
			) : null}
		</>
	);
}

/** Browse's sheet id (ids are each hook's own). */
const PICKER = "folder-picker";

/** What a picker picks. */
type Pick = "folder" | "file";

/** Where the picker is: the caller's start or home (both resolved first), or a resolved folder. */
type Place =
	| { readonly kind: "start"; readonly path: string }
	| { readonly kind: "home" }
	| { readonly kind: "at"; readonly folder: string };

/** What the picker shows of its place: its start not a folder is said in the picker's words when drawn. */
type Shown =
	| { readonly kind: "loading" }
	| {
			readonly kind: "listed";
			readonly folder: string;
			readonly rows: readonly FileEntry[];
			readonly next?: FilesCursor;
	  }
	| { readonly kind: "failed"; readonly error: unknown }
	| { readonly kind: "not_folder" };

/** The picker on its machine; another machine or workspace is another picker, starting afresh (see the file's head). */
function PickerSheet(props: PickerProps & { readonly pick: Pick }) {
	return <PickerBody key={`${props.workspace}~${props.machine}`} {...props} />;
}

/** The picker on one machine: its place and the machine's home; each place listed by its own `PlaceView`. */
function PickerBody({
	workspace,
	machine,
	start,
	onPick,
	onClose,
	frame = "sheet",
	pick,
}: PickerProps & { readonly pick: Pick }) {
	const { t } = useMessages(messages);
	const hold = useMachineFiles(workspace, machine);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	// The caller's text: the start when it is a full path (the server checks it again).
	const fromStart = start?.startsWith("/") === true ? start : undefined;
	const [place, setPlace] = useState<Place>(
		fromStart === undefined ? { kind: "home" } : { kind: "start", path: fromStart },
	);
	// A Retry: the place listed again, by a new `PlaceView`.
	const [tries, setTries] = useState(0);
	// The machine's home, for the crumbs and the words (`~`); none until known. Resolving home answers it; a start
	// asks it on its own.
	const [home, setHome] = useState<string>();
	useEffect(() => {
		if (files === undefined || fromStart === undefined) return;
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		// Only for the words: a failure here shows as the listing's own.
		files.home({}, context).then(setHome, () => {});
		return cancel;
	}, [files, fromStart]);
	const go = useCallback((folder: string) => setPlace({ kind: "at", folder }), []);
	const resolved = useCallback((folder: string, isHome: boolean) => {
		if (isHome) setHome(folder);
		setPlace({ kind: "at", folder });
	}, []);
	const retry = useCallback(() => setTries((count) => count + 1), []);
	const body =
		hold.kind === "unavailable" ? (
			// Use withheld or withdrawn while open: the machine rule's words.
			<PickerStack at="" pick={pick}>
				<div data-files-denied="">
					<Unavailable why={hold.why} />
				</div>
			</PickerStack>
		) : hold.kind === "failed" ? (
			<PickerStack at="" pick={pick}>
				<Text className={styles.note} data-files-denied="" role="alert">
					{hold.error}
				</Text>
			</PickerStack>
		) : (
			<PlaceView
				files={files}
				home={home}
				// Each place (and each Retry) its own listing: nothing of the place before shows under its crumbs.
				key={`${placeKey(place)}~${tries}`}
				onGo={go}
				onPick={onPick}
				onResolved={resolved}
				onRetry={retry}
				pick={pick}
				place={place}
			/>
		);
	if (frame === "inline") return body;
	return (
		<SheetFrame onClose={onClose} title={t(pick === "folder" ? "pickFolder" : "pickFile")}>
			<div className={styles.sheet}>{body}</div>
		</SheetFrame>
	);
}

/** A place's key among the picker's listings. */
function placeKey(place: Place): string {
	return place.kind === "home" ? "home" : place.kind === "start" ? `start:${place.path}` : `at:${place.folder}`;
}

/** The picker's frame: what it picks, and the folder whose rows are shown (`""` while none are). */
function PickerStack({
	pick,
	at,
	children,
}: {
	readonly pick: Pick;
	readonly at: string;
	readonly children: ReactNode;
}) {
	return (
		<Stack align="stretch" className={styles.picker} data-files-picker={pick} data-files-picker-at={at} gap="xxSmall">
			{children}
		</Stack>
	);
}

/**
 * One place of the picker, listed (its start and home resolved first: `onResolved`), its crumbs and rows. Everything it
 * asks belongs to it: its end (another place, a Retry, the picker closed) drops every answer still under way, and a
 * link's lookup also each earlier one when the person picks again.
 */
function PlaceView({
	files,
	place,
	home,
	pick,
	onGo,
	onResolved,
	onPick,
	onRetry,
}: {
	readonly files: FilesAccess | undefined;
	readonly place: Place;
	readonly home: string | undefined;
	readonly pick: Pick;
	readonly onGo: (folder: string) => void;
	readonly onResolved: (folder: string, isHome: boolean) => void;
	readonly onPick: (path: string) => void;
	readonly onRetry: () => void;
}) {
	const [shown, setShown] = useState<Shown>(LOADING);
	const [more, setMore] = useState(false);
	// What ends with this place: its More's reads (`alive`) and the latest link's lookup (`latest`).
	const alive = useRef<AbortController>(undefined);
	const latest = useRef<AbortController>(undefined);
	useEffect(() => {
		const ended = new AbortController();
		alive.current = ended;
		return () => {
			ended.abort();
			latest.current?.abort();
		};
	}, []);
	useEffect(() => {
		if (files === undefined) return;
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		// The start and home resolve to a folder to go to; a folder resolved is listed.
		const listed = async (): Promise<Shown | { readonly kind: "resolved"; readonly folder: string }> => {
			switch (place.kind) {
				case "home":
					return { kind: "resolved", folder: await files.home({}, context) };
				case "start": {
					const resolved = await files.info({ path: place.path }, context);
					return resolved.kind === "directory"
						? { kind: "resolved", folder: resolved.path }
						: { kind: "not_folder" };
				}
				case "at": {
					const page = await files.entries({ path: place.folder }, context);
					return { kind: "listed", folder: place.folder, ...pageOf(page, pick) };
				}
			}
		};
		listed().then(
			(next) => {
				if (context.abortSignal?.aborted) return;
				if (next.kind === "resolved") onResolved(next.folder, place.kind === "home");
				else setShown(next);
			},
			(error: unknown) => {
				if (!context.abortSignal?.aborted) setShown({ kind: "failed", error });
			},
		);
		return cancel;
	}, [files, place, pick, onResolved]);
	const open = useCallback(
		(row: FileEntry) => {
			// A pick drops the lookup of a link picked before: only the person's latest pick acts.
			latest.current?.abort();
			if (row.kind === "directory") return onGo(row.path);
			if (pick === "file" && row.kind === "file") return onPick(row.path);
			if (files === undefined || row.kind !== "symlink") return;
			// A link: where it leads decides (a folder opens, a file is picked by the file picker).
			const lookup = new AbortController();
			latest.current = lookup;
			files.info({ path: row.path }, withAbortSignal(lookup.signal, BACKGROUND_CONTEXT)).then(
				(target) => {
					if (lookup.signal.aborted) return;
					if (target.kind === "directory") onGo(target.path);
					else if (pick === "file") onPick(target.path);
				},
				(error: unknown) => {
					if (!lookup.signal.aborted) setShown({ kind: "failed", error });
				},
			);
		},
		[files, pick, onPick, onGo],
	);
	const loadMore = () => {
		const ended = alive.current;
		if (files === undefined || ended === undefined || shown.kind !== "listed" || shown.next === undefined) return;
		const before = shown;
		setMore(true);
		files
			.entries({ path: before.folder, after: before.next }, withAbortSignal(ended.signal, BACKGROUND_CONTEXT))
			.then(
				(page) => {
					if (ended.signal.aborted) return;
					const added = pageOf(page, pick);
					// `next` as the new page says (absent at the end): never the page before's.
					setShown({ kind: "listed", folder: before.folder, ...added, rows: [...before.rows, ...added.rows] });
					setMore(false);
				},
				(error: unknown) => {
					if (ended.signal.aborted) return;
					setShown({ kind: "failed", error });
					setMore(false);
				},
			);
	};
	return (
		<PickerStack at={shown.kind === "listed" ? shown.folder : ""} pick={pick}>
			<Crumbs folder={place.kind === "at" ? place.folder : undefined} home={home} onGo={onGo} />
			<Listing
				home={home}
				more={more}
				onMore={loadMore}
				onOpen={open}
				onRetry={onRetry}
				onUse={onPick}
				pick={pick}
				shown={shown}
			/>
		</PickerStack>
	);
}

const LOADING = { kind: "loading" } as const;

/**
 * A page's rows and where the listing goes on, as `pick` shows them: the folder picker keeps the folders and goes on
 * only while the page ended inside them (folders come first: past them no page has one).
 */
function pageOf(
	page: { readonly entries: readonly FileEntry[]; readonly next?: FilesCursor },
	pick: Pick,
): { readonly rows: readonly FileEntry[]; readonly next?: FilesCursor } {
	if (pick === "file")
		return page.next === undefined ? { rows: page.entries } : { rows: page.entries, next: page.next };
	const rows = page.entries.filter((row) => row.kind === "directory");
	return page.next === undefined || !page.next.folder ? { rows } : { rows, next: page.next };
}

/** The folder's rows (Use first in the folder picker), filtered by words, More while the listing goes on, or why not. */
function Listing({
	shown,
	home,
	pick,
	more,
	onOpen,
	onUse,
	onMore,
	onRetry,
}: {
	readonly shown: Shown;
	readonly home: string | undefined;
	readonly pick: Pick;
	readonly more: boolean;
	readonly onOpen: (row: FileEntry) => void;
	readonly onUse: (folder: string) => void;
	readonly onMore: () => void;
	readonly onRetry: () => void;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const [filter, setFilter] = useState("");
	const words = filter.trim();
	if (shown.kind === "loading")
		return (
			<Text className={styles.note} data-files-loading="">
				{t("loading")}
			</Text>
		);
	if (shown.kind === "failed" || shown.kind === "not_folder")
		return (
			<Stack className={styles.note} data-files-failed="" gap="xxSmall">
				<Text role="alert">{shown.kind === "failed" ? errorText(shown.error) : t("notFolder")}</Text>
				<div>
					<Button data-files-retry="" density="compact" hierarchy="secondary" onClick={onRetry}>
						{t("retry")}
					</Button>
				</div>
			</Stack>
		);
	const rows = words === "" ? shown.rows : shown.rows.filter((row) => matchesWords(row.name, words));
	return (
		<>
			<Input
				aria-label={t("filter")}
				data-files-filter=""
				onChange={(event) => setFilter(event.currentTarget.value)}
				placeholder={t("filter")}
				value={filter}
			/>
			<div data-files-rows="">
				<ChoiceList>
					{pick === "folder" ? (
						<ChoiceRow
							data={{ "data-files-use": "" }}
							Icon={CheckIcon}
							// The folder listed: resolved (the start and home through `info`, every other a resolved
							// folder's entry or one above it).
							name={t("useFolder", shortened(shown.folder, home))}
							onChoose={() => onUse(shown.folder)}
						/>
					) : null}
					{rows.map((row) => (
						<EntryRow key={row.name} onOpen={onOpen} row={row} />
					))}
					{shown.next === undefined ? null : (
						<ChoiceRow
							data={{ "data-files-more": "" }}
							disabled={more}
							Icon={undefined}
							name={t(more ? "loading" : "more")}
							onChoose={onMore}
						/>
					)}
				</ChoiceList>
				{shown.rows.length === 0 ? (
					<Text className={styles.note}>{t(pick === "folder" ? "noFolders" : "empty")}</Text>
				) : null}
			</div>
		</>
	);
}

/** One entry: a folder opens (its ›), a file is picked (the folder picker lists only folders), a link is followed. */
const EntryRow = memo(function EntryRow({
	row,
	onOpen,
}: {
	readonly row: FileEntry;
	readonly onOpen: (row: FileEntry) => void;
}) {
	const Icon = row.kind === "directory" ? FolderIcon : row.kind === "symlink" ? LinkIcon : DescriptionIcon;
	return (
		<ChoiceRow
			data={{ "data-files-entry": row.name, "data-files-entry-kind": row.kind }}
			end={row.kind === "directory" ? <ChevronRightIcon /> : undefined}
			Icon={Icon}
			name={row.name}
			onChoose={() => onOpen(row)}
		/>
	);
});
