// The folder and file pickers and Browse (ERNDL-1438; the tokens `FolderPicker`, `FilePicker`, `FolderBrowse` in
// `contract.web.ts`): one machine browsed through Files' server object (`Files { workspace, machine }`: the machine
// rule, hidden folders refused), at the caller's folder resolved through `info` (a link, a trailing `/`, `..`), else at
// the machine's home, so every folder shown is resolved. A folder's entries come a page at a time (folders first, then
// by name); the folder picker shows only folders and reads no page past them (a link sorts with the files, so a linked
// folder is not offered: the caller's field takes its path typed). Moving between folders is the picker's own state,
// never a history step (a navigation from inside a sheet would take its entry); its close button and Back close it,
// Back with the sheets under it (the base's stack). The folder picker picks the folder shown, the file picker a file by
// a tap (a link resolved first: to a folder it opens). Every answer belongs to the machine, the folder and the open
// picker it was asked for: one that comes after any of them changed is dropped.
//
// Its look is the folder picker's of the sessions plugin (`LocationPicker`, whose Browse… embeds it with `frame`
// `"inline"`): the path as crumbs (`~ › code` below the machine's home, else `/ › srv`), each a tap back up; a filter over
// the names loaded; the folder picker's first row "Use ~/code", picking the folder shown; then the entries as choice
// rows (a folder with its ›), More while the listing goes on; loading, an empty folder and a failure (with Retry) as
// notes. Its own sheet (`SheetFrame`: a full-screen sheet on a phone, a modal on a desktop) unless the caller's
// popover or sheet holds it.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, withCancel } from "@earendil-works/p4/v1";
import {
	CheckIcon,
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	DescriptionIcon,
	FolderIcon,
	LinkIcon,
	matchesWords,
	SheetFrame,
	useErrorText,
	useHeldOutcome,
	useLive,
	useMessages,
	useRefState,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { type FileEntry, Files, type FilesCursor } from "./contract.ts";
import type { BrowseProps, PickerProps } from "./contract.web.ts";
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

/** Where the picker is: the caller's start or home (both resolved first), or a resolved folder. */
type Place =
	| { readonly kind: "start"; readonly path: string }
	| { readonly kind: "home" }
	| { readonly kind: "at"; readonly folder: string };

/** What the picker shows of its place. */
type Shown =
	| { readonly kind: "loading" }
	| {
			readonly kind: "listed";
			readonly folder: string;
			readonly rows: readonly FileEntry[];
			readonly next?: FilesCursor;
	  }
	| { readonly kind: "failed"; readonly error: unknown };

/** The picker on its machine; another machine or workspace is another picker, starting afresh (see the file's head). */
function PickerSheet(props: PickerProps & { readonly pick: Pick }) {
	return <PickerBody key={`${props.workspace}~${props.machine}`} {...props} />;
}

/** The picker on one machine (see the file's head). */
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
	const errorText = useErrorText();
	const held = useHeldOutcome(Files, { workspace, machine });
	const ref = held.kind === "held" ? held.ref : undefined;
	const state = useRefState(ref);
	const files = useLive(ref);
	// The caller's text: the start when it is a full path (the server checks it again).
	const [place, setPlace] = useState<Place>(
		start?.startsWith("/") === true ? { kind: "start", path: start } : { kind: "home" },
	);
	const [shown, setShown] = useState<Shown>(LOADING);
	const [more, setMore] = useState(false);
	// A Retry: the place listed again.
	const [tries, setTries] = useState(0);
	// The machine's home, for the crumbs and the words (`~`); none until known.
	const [home, setHome] = useState<string>();
	// The place's number: an answer asked under an earlier one (or after the picker closed) is dropped.
	const asked = useRef(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: counts each place left (and the picker's end), by design.
	useEffect(
		() => () => {
			asked.current++;
		},
		[place],
	);
	useEffect(() => {
		if (files === undefined) return;
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		// Only for the words: a failure here shows as the listing's own.
		files.home({}, context).then(setHome, () => {});
		return cancel;
	}, [files]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `tries` lists the place again (Retry), by design.
	useEffect(() => {
		if (files === undefined) return;
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		setShown(LOADING);
		setMore(false);
		// The start and home resolve to a folder to go to; a folder resolved is listed.
		const listed = async (): Promise<Shown | Extract<Place, { readonly kind: "at" }>> => {
			switch (place.kind) {
				case "home":
					return { kind: "at", folder: await files.home({}, context) };
				case "start": {
					const resolved = await files.info({ path: place.path }, context);
					if (resolved.kind !== "directory") return { kind: "failed", error: new Error(t("notFolder")) };
					return { kind: "at", folder: resolved.path };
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
				if (next.kind === "at") setPlace(next);
				else setShown(next);
			},
			(error: unknown) => {
				if (!context.abortSignal?.aborted) setShown({ kind: "failed", error });
			},
		);
		return cancel;
	}, [files, place, pick, t, tries]);
	const go = useCallback((folder: string) => setPlace({ kind: "at", folder }), []);
	const open = useCallback(
		(row: FileEntry) => {
			if (row.kind === "directory") return go(row.path);
			if (pick === "file" && row.kind === "file") return onPick(row.path);
			if (files === undefined || row.kind !== "symlink") return;
			// A link: where it leads decides (a folder opens, a file is picked by the file picker).
			const at = asked.current;
			files.info({ path: row.path }, BACKGROUND_CONTEXT).then(
				(target) => {
					if (asked.current !== at) return;
					if (target.kind === "directory") go(target.path);
					else if (pick === "file") onPick(target.path);
				},
				(error: unknown) => {
					if (asked.current === at) setShown({ kind: "failed", error });
				},
			);
		},
		[files, pick, onPick, go],
	);
	const loadMore = () => {
		if (files === undefined || shown.kind !== "listed" || shown.next === undefined) return;
		const before = shown;
		const at = asked.current;
		setMore(true);
		files.entries({ path: before.folder, after: before.next }, BACKGROUND_CONTEXT).then(
			(page) => {
				if (asked.current !== at) return;
				const added = pageOf(page, pick);
				// `next` as the new page says (absent at the end): never the page before's.
				setShown({ kind: "listed", folder: before.folder, ...added, rows: [...before.rows, ...added.rows] });
				setMore(false);
			},
			(error: unknown) => {
				if (asked.current !== at) return;
				setShown({ kind: "failed", error });
				setMore(false);
			},
		);
	};
	// The hold's own end: refused, denied (Use withheld: the machine rule's words), or ended (Use withdrawn while open).
	const stopped =
		held.kind === "refused"
			? held.error
			: state?.kind === "ended"
				? state.error
				: state?.kind === "failed" && state.cause.kind !== "transient" && state.cause.kind !== "waiting"
					? state.cause.error
					: undefined;
	const here = place.kind === "at" ? place.folder : undefined;
	const body = (
		<Stack
			align="stretch"
			className={styles.picker}
			data-files-picker={pick}
			// The folder whose rows are shown (none while they load).
			data-files-picker-at={shown.kind === "listed" ? shown.folder : ""}
			gap="xxSmall"
		>
			{stopped === undefined ? (
				<>
					<Crumbs folder={here} home={home} onGo={go} />
					<Listing
						home={home}
						// A filter is the folder's: another folder starts without one.
						key={here ?? ""}
						more={more}
						onMore={loadMore}
						onOpen={open}
						onRetry={() => setTries((count) => count + 1)}
						onUse={onPick}
						pick={pick}
						shown={shown}
					/>
				</>
			) : (
				<Text className={styles.note} data-files-denied="" role="alert">
					{errorText(stopped)}
				</Text>
			)}
		</Stack>
	);
	if (frame === "inline") return body;
	return (
		<SheetFrame onClose={onClose} title={t(pick === "folder" ? "pickFolder" : "pickFile")}>
			<div className={styles.sheet}>{body}</div>
		</SheetFrame>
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

/** How the home reads. */
const HOME = "~";

/** `folder` as `~` or `~/…` when it is `home` or below it, else as it is. */
function shortened(folder: string, home: string | undefined): string {
	if (home === undefined) return folder;
	if (folder === home) return HOME;
	return folder.startsWith(`${home}/`) ? `${HOME}${folder.slice(home.length)}` : folder;
}

/** The path line: `~` and the folders below the home, else `/` and each folder; a tap goes there, the last is here. */
function Crumbs({
	folder,
	home,
	onGo,
}: {
	readonly folder: string | undefined;
	readonly home: string | undefined;
	readonly onGo: (folder: string) => void;
}) {
	if (folder === undefined) return null;
	const steps = stepsOf(folder, home);
	return (
		<nav aria-label={folder} className={styles.crumbs} data-files-crumbs="">
			{steps.map((step, at) =>
				at === steps.length - 1 ? (
					<span aria-current="location" className={styles.crumbHere} key={step.path}>
						{step.name}
					</span>
				) : (
					<span className={styles.crumbStep} key={step.path}>
						<Button
							data-files-crumb={step.path}
							density="compact"
							hierarchy="tertiary"
							onClick={() => onGo(step.path)}
						>
							{step.name}
						</Button>
						<ChevronRightIcon className={styles.crumbGap} />
					</span>
				),
			)}
		</nav>
	);
}

/** Each folder down to resolved folder `folder` with its name: from the home (`~`) below it, else from the root (`/`). */
function stepsOf(
	folder: string,
	home: string | undefined,
): readonly { readonly name: string; readonly path: string }[] {
	const below = home !== undefined && (folder === home || folder.startsWith(`${home}/`));
	const first = below ? { name: HOME, path: home } : { name: "/", path: "/" };
	const names = (below ? folder.slice(home.length) : folder).split("/").filter((name) => name !== "");
	// Each a prefix of a resolved full path: resolved too.
	const steps = [first];
	let at = first.path;
	for (const name of names) {
		at = at === "/" ? `/${name}` : `${at}/${name}`;
		steps.push({ name, path: at });
	}
	return steps;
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
	if (shown.kind === "failed")
		return (
			<Stack className={styles.note} data-files-failed="" gap="xxSmall">
				<Text role="alert">{errorText(shown.error)}</Text>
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
