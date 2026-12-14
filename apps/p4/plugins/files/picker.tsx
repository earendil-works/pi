// The folder and file pickers and Browse (ERNDL-1438; the tokens `FolderPicker`, `FilePicker`, `FolderBrowse` in
// `contract.web.ts`): one machine browsed through Files' server object (`Files { workspace, machine }`: the machine
// rule), at the caller's folder resolved through `info` (a link, a trailing `/`, `..`), else at
// the machine's home (`Files`' followed `home`), so every folder shown is resolved. A folder's entries are its
// `FolderListing` (`folders.ts`: read once by the server while shown, a page shown at first, More widening it; folders
// first, then by name); the folder picker's lists only its folders (a link sorts with the files, so a linked folder is
// not offered: a folder reached only through a link is picked by browsing to where the link leads). Moving
// between folders is the picker's own state, never a history step (a navigation from inside a sheet would take its
// entry); its close button and Back close it, Back with the sheets under it (the base's stack). The folder picker picks
// the folder shown, the file picker a file by a tap (a link resolved first: to a folder it opens). Every answer belongs
// to the machine, the place and the open picker it was asked for: one that comes after any of them changed is dropped
// (each place is shown by its own part, so its crumbs never show over the place before's rows), and a link's lookup to
// the person's latest pick.
//
// Its look is the folder picker's of the sessions plugin (`LocationPicker`, whose Browse… embeds it with `frame`
// `"inline"`): the path as crumbs (`~ › code` below the machine's home, else `/ › srv`), each a tap back up; a filter over
// the names loaded; the folder picker's first row "Use ~/code", picking the folder shown; then the entries as choice
// rows (a folder with its ›), More while the listing goes on; loading, an empty folder and a failure (with Retry) as
// notes. Its own sheet (`SheetFrame`: a full-screen sheet on a phone, a modal on a desktop) unless the caller's
// popover or sheet holds it.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	fromHome,
	isFullPath,
	matchesWords,
	type WorkspaceId,
	withAbortSignal,
	withCancel,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import {
	CheckIcon,
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	DescriptionIcon,
	FolderIcon,
	LinkIcon,
	SheetFrame,
	useAction,
	useErrorText,
	useMessages,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Unavailable } from "./answer.tsx";
import type { FileEntry, FolderEntry } from "./contract.ts";
import type { BrowseProps, PickerProps } from "./contract.web.ts";
import { Crumbs } from "./crumbs.tsx";
import { useFailureText } from "./failure-text.ts";
import { type Shown, useListings } from "./folders.ts";
import { type FilesAccess, HOME, NO_READ, useMachineFiles } from "./machine-files.ts";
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
			<Button data-files-browse="" hierarchy="secondary" onClick={() => sheet.open(PICKER)} type="button">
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

/** Where the picker is: the caller's start (resolved first), the machine's home, or a resolved folder. */
type Place =
	| { readonly kind: "start"; readonly path: string }
	| { readonly kind: "home" }
	| { readonly kind: "at"; readonly folder: string };

/** The picker on its machine; another machine or workspace is another picker, starting afresh (see the file's head). */
function PickerSheet(props: PickerProps & { readonly pick: Pick }) {
	return <PickerBody key={`${props.workspace}~${props.machine}`} {...props} />;
}

/** The picker on one machine: its place and the machine's home; each place shown by a part of its own. */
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
	const hold = useMachineFiles(workspace, machine, NO_READ);
	// The machine's home, for the crumbs and the words (`~`), and the place of a picker with no start: a hold of its
	// own, so a failed home fails only what needs it.
	const homeHold = useMachineFiles(workspace, machine, HOME);
	const homeRead = homeHold.kind === "ready" ? homeHold.held.data.home : undefined;
	const home = homeRead?.kind === "found" ? homeRead.home : undefined;
	const failureText = useFailureText();
	// The caller's text: the start when it is a full path (the server checks it again).
	const fromStart = start !== undefined && isFullPath(start) ? start : undefined;
	const [place, setPlace] = useState<Place>(
		fromStart === undefined ? { kind: "home" } : { kind: "start", path: fromStart },
	);
	// A Retry of the start's resolving: a new `StartView`.
	const [tries, setTries] = useState(0);
	const go = useCallback((folder: string) => setPlace({ kind: "at", folder }), []);
	const retry = useCallback(() => setTries((count) => count + 1), []);
	// The home's Retry, on the machine's `Files` (its object while held).
	const homeAction = useAction(hold.kind === "ready" ? hold.held.plain : undefined);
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
		) : hold.kind === "loading" ? (
			<Loading pick={pick} />
		) : place.kind === "start" ? (
			<StartView files={hold.held.plain} key={tries} onGo={go} onRetry={retry} path={place.path} pick={pick} />
		) : place.kind === "at" || home !== undefined ? (
			<FolderView
				files={hold.held.plain}
				folder={place.kind === "at" ? place.folder : home!}
				home={home}
				// Each folder its own listing: nothing of the folder before shows under its crumbs.
				key={place.kind === "at" ? place.folder : home}
				machine={machine}
				onGo={go}
				onPick={onPick}
				pick={pick}
				workspace={workspace}
			/>
		) : homeRead?.kind === "failed" ? (
			// The home's read failed: why, and its Retry.
			<PickerStack at="" pick={pick}>
				<Failed
					onRetry={() => void homeAction.run((ctx) => hold.held.plain.refresh({}, ctx))}
					text={homeAction.error ?? failureText(homeRead)}
				/>
			</PickerStack>
		) : homeHold.kind === "failed" || homeHold.kind === "unavailable" ? (
			<PickerStack at="" pick={pick}>
				<Failed onRetry={undefined} text={homeHold.kind === "failed" ? homeHold.error : homeHold.why} />
			</PickerStack>
		) : (
			<Loading pick={pick} />
		);
	if (frame === "inline") return body;
	return (
		<SheetFrame onClose={onClose} title={t(pick === "folder" ? "pickFolder" : "pickFile")}>
			<div className={styles.sheet}>{body}</div>
		</SheetFrame>
	);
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

/** The picker while what it shows loads. */
function Loading({ pick }: { readonly pick: Pick }) {
	const { t } = useMessages(messages);
	return (
		<PickerStack at="" pick={pick}>
			<Text className={styles.note} data-files-loading="">
				{t("loading")}
			</Text>
		</PickerStack>
	);
}

/**
 * The caller's start, resolved through `info` (a link, a trailing `/`, `..`): a folder goes there (`onGo`); a file or a
 * failure says so, with Retry. Its end drops its answer.
 */
function StartView({
	files,
	path,
	pick,
	onGo,
	onRetry,
}: {
	readonly files: FilesAccess;
	readonly path: string;
	readonly pick: Pick;
	readonly onGo: (folder: string) => void;
	readonly onRetry: () => void;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const [failed, setFailed] = useState<string>();
	useEffect(() => {
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		files.info({ path }, context).then(
			(resolved) => {
				if (context.abortSignal?.aborted) return;
				if (resolved.kind === "directory") onGo(resolved.path);
				else setFailed(t("notFolder"));
			},
			(error: unknown) => {
				if (!context.abortSignal?.aborted) setFailed(errorText(error));
			},
		);
		return cancel;
	}, [files, path, onGo, t, errorText]);
	if (failed === undefined) return <Loading pick={pick} />;
	return (
		<PickerStack at="" pick={pick}>
			<Crumbs folder={undefined} home={undefined} onGo={onGo} />
			<Failed onRetry={onRetry} text={failed} />
		</PickerStack>
	);
}

/** A failure in the picker's words, with Retry (none: no Retry). */
function Failed({ text, onRetry }: { readonly text: string | undefined; readonly onRetry: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	return (
		<Stack className={styles.note} data-files-failed="" gap="xxSmall">
			<Text role="alert">{text}</Text>
			{onRetry === undefined ? null : (
				<div>
					<Button data-files-retry="" density="compact" hierarchy="secondary" onClick={onRetry}>
						{t("retry")}
					</Button>
				</div>
			)}
		</Stack>
	);
}

/**
 * One resolved folder of the picker: its crumbs and its listing (`FolderListing`, only folders in the folder picker).
 * A link picked is looked up first; its end (another folder, the picker closed) and the person's next pick drop the
 * lookup.
 */
function FolderView({
	workspace,
	machine,
	files,
	folder,
	home,
	pick,
	onGo,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly files: FilesAccess;
	readonly folder: string;
	readonly home: string | undefined;
	readonly pick: Pick;
	readonly onGo: (folder: string) => void;
	readonly onPick: (path: string) => void;
}) {
	const errorText = useErrorText();
	const paths = useMemo(() => [folder], [folder]);
	const [shown] = useListings(workspace, machine, paths, pick === "folder");
	// The latest link's lookup and its failure.
	const latest = useRef<AbortController>(undefined);
	const [lookupFailed, setLookupFailed] = useState<string>();
	useEffect(() => () => latest.current?.abort(), []);
	const open = useCallback(
		(row: FileEntry) => {
			// A pick drops the lookup of a link picked before: only the person's latest pick acts.
			latest.current?.abort();
			setLookupFailed(undefined);
			if (row.kind === "directory") return onGo(row.path);
			if (pick === "file" && row.kind === "file") return onPick(row.path);
			if (row.kind !== "symlink") return;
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
					if (!lookup.signal.aborted) setLookupFailed(errorText(error));
				},
			);
		},
		[files, pick, onPick, onGo, errorText],
	);
	return (
		<PickerStack at={shown?.view.kind === "listed" ? folder : ""} pick={pick}>
			<Crumbs folder={folder} home={home} onGo={onGo} />
			{lookupFailed === undefined ? null : <Failed onRetry={undefined} text={lookupFailed} />}
			{shown === undefined ? null : <Listing home={home} onOpen={open} onUse={onPick} pick={pick} shown={shown} />}
		</PickerStack>
	);
}

/** The folder's rows (Use first in the folder picker), filtered by words, More while the list goes on, or why not. */
function Listing({
	shown,
	home,
	pick,
	onOpen,
	onUse,
}: {
	readonly shown: Shown;
	readonly home: string | undefined;
	readonly pick: Pick;
	readonly onOpen: (row: FileEntry) => void;
	readonly onUse: (folder: string) => void;
}) {
	const { t } = useMessages(messages);
	const [filter, setFilter] = useState("");
	const { path, view } = shown;
	// The listing's calls (More, Retry), on its object: pending while out, a refusal shown.
	const action = useAction(view.kind === "loading" ? undefined : view.calls);
	const words = filter.trim();
	switch (view.kind) {
		case "loading":
			return (
				<Text className={styles.note} data-files-loading="">
					{t("loading")}
				</Text>
			);
		case "failed": {
			const { calls } = view;
			return (
				<Failed
					onRetry={calls === undefined ? undefined : () => void action.run((ctx) => calls.refresh({}, ctx))}
					text={action.error ?? view.text}
				/>
			);
		}
		case "listed":
			break;
	}
	const { rows: all, more, calls } = view;
	const rows = words === "" ? all : all.filter((row) => matchesWords(row.name, words));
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
							// The folder listed: resolved (the start and home through `info` and `home`, every other a
							// resolved folder's entry or one above it).
							name={t("useFolder", (home === undefined ? undefined : fromHome(path, home)) ?? path)}
							onChoose={() => onUse(path)}
						/>
					) : null}
					{rows.map((row) => (
						<EntryRow key={row.path} onOpen={onOpen} row={row} />
					))}
					{more ? (
						<ChoiceRow
							data={{ "data-files-more": "" }}
							disabled={action.pending}
							Icon={undefined}
							name={t(action.pending ? "loading" : "more")}
							onChoose={() => action.run((ctx) => calls.more({}, ctx))}
						/>
					) : null}
				</ChoiceList>
				{all.length === 0 ? (
					<Text className={styles.note}>{t(pick === "folder" ? "noFolders" : "empty")}</Text>
				) : null}
				{action.error === undefined ? null : (
					<Text className={styles.note} role="alert">
						{action.error}
					</Text>
				)}
			</div>
		</>
	);
}

/** One entry: a folder opens (its ›), a file is picked (the folder picker lists only folders), a link is followed. */
const EntryRow = memo(function EntryRow({
	row,
	onOpen,
}: {
	readonly row: FolderEntry;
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
