// The folder and file pickers and Browse (ERNDL-1438; the tokens `FolderPicker`, `FilePicker`, `FolderBrowse` in
// `contract.web.ts`): a sheet browsing one machine through Files' server object (`Files { workspace, machine }`: the
// machine rule, hidden folders refused), at the caller's folder resolved through `info` (a link, a trailing `/`, `..`),
// else at the machine's home, so every folder shown is resolved. A folder's entries come a page at a time (folders
// first, then by name); the folder picker shows only folders and reads no page past them (a link sorts with the files,
// so a linked folder is not offered: the caller's field takes its path typed). Moving between folders is the sheet's
// own state, never a history step (a navigation from inside a sheet would take its entry); its close button and Back
// close it, Back with the sheets under it (the base's stack). The folder picker picks the folder shown, the file picker
// a file by a tap (a link resolved first: to a folder it opens). Every answer belongs to the machine, the folder and
// the open sheet it was asked for: one that comes after any of them changed is dropped.

import { Button, IconButton, Stack, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, withCancel } from "@earendil-works/p4/v1";
import {
	ArrowUpwardIcon,
	DescriptionIcon,
	FolderIcon,
	LinkIcon,
	SheetFrame,
	useErrorText,
	useHeldOutcome,
	useLive,
	useMessages,
	useRefState,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { Fragment, memo, useCallback, useEffect, useRef, useState } from "react";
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

/** Where the sheet is: the caller's start or home (both resolved first), or a resolved folder. */
type Place =
	| { readonly kind: "start"; readonly path: string }
	| { readonly kind: "home" }
	| { readonly kind: "at"; readonly folder: string };

/** What the sheet shows of its place. */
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

/** The picker's sheet on one machine (see the file's head). */
function PickerBody({ workspace, machine, start, onPick, onClose, pick }: PickerProps & { readonly pick: Pick }) {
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
	// The place's number: an answer asked under an earlier one (or after the sheet closed) is dropped.
	const asked = useRef(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: counts each place left (and the sheet's end), by design.
	useEffect(
		() => () => {
			asked.current++;
		},
		[place],
	);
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
	}, [files, place, pick, t]);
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
	return (
		<SheetFrame onClose={onClose} title={t(pick === "folder" ? "pickFolder" : "pickFile")}>
			<Stack
				data-files-picker={pick}
				// The folder whose rows are shown (none while they load).
				data-files-picker-at={shown.kind === "listed" ? shown.folder : ""}
				gap="small"
			>
				{stopped === undefined ? (
					<>
						<Crumbs folder={here} onGo={go} onHome={() => setPlace({ kind: "home" })} />
						<Listing more={more} onMore={loadMore} onOpen={open} pick={pick} shown={shown} />
						{pick === "folder" ? (
							<Button
								data-files-use=""
								disabled={shown.kind !== "listed"}
								hierarchy="primary"
								// The folder listed: resolved (the start and home through `info`, every other a resolved
								// folder's entry or one above it).
								onClick={() => (shown.kind === "listed" ? onPick(shown.folder) : undefined)}
							>
								{t("useFolder")}
							</Button>
						) : null}
					</>
				) : (
					<Text data-files-denied="" role="alert">
						{errorText(stopped)}
					</Text>
				)}
			</Stack>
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

/** The path line: Up, Home, and each folder from the root to `folder`, a tap going there. */
function Crumbs({
	folder,
	onGo,
	onHome,
}: {
	readonly folder: string | undefined;
	readonly onGo: (folder: string) => void;
	readonly onHome: () => void;
}) {
	const { t } = useMessages(messages);
	const steps = folder === undefined ? [] : stepsOf(folder);
	const up = steps.at(-2);
	return (
		<Stack align="center" className={styles.crumbs} direction="row" gap="xxSmall" wrap="wrap">
			<IconButton
				aria-label={t("up")}
				data-files-up=""
				disabled={up === undefined}
				onClick={() => (up === undefined ? undefined : onGo(up.path))}
			>
				<ArrowUpwardIcon />
			</IconButton>
			<Button data-files-home="" density="compact" hierarchy="tertiary" onClick={onHome}>
				{t("home")}
			</Button>
			{steps.map((step, at) => (
				<Fragment key={step.path}>
					{at > 1 ? (
						<span aria-hidden="true" className={styles.separator}>
							/
						</span>
					) : null}
					<Button
						data-files-crumb={step.path}
						density="compact"
						hierarchy="tertiary"
						onClick={() => onGo(step.path)}
					>
						{step.name}
					</Button>
				</Fragment>
			))}
		</Stack>
	);
}

/** Each folder from the root down to resolved folder `folder`, with its name (the root's `/`). */
function stepsOf(folder: string): readonly { readonly name: string; readonly path: string }[] {
	const names = folder.split("/").filter((name) => name !== "");
	// Each a prefix of a resolved full path: resolved too.
	return [
		{ name: "/", path: "/" },
		...names.map((name, at) => ({ name, path: `/${names.slice(0, at + 1).join("/")}` })),
	];
}

/** The folder's rows, More while the listing goes on, or why it can't show. */
function Listing({
	shown,
	pick,
	more,
	onOpen,
	onMore,
}: {
	readonly shown: Shown;
	readonly pick: Pick;
	readonly more: boolean;
	readonly onOpen: (row: FileEntry) => void;
	readonly onMore: () => void;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	if (shown.kind === "loading") return <Text data-files-loading="">{t("loading")}</Text>;
	if (shown.kind === "failed")
		return (
			<Text data-files-failed="" role="alert">
				{errorText(shown.error)}
			</Text>
		);
	return (
		<div className={styles.rows} data-files-rows="">
			{shown.rows.length === 0 ? <Text>{t(pick === "folder" ? "noFolders" : "empty")}</Text> : null}
			{shown.rows.map((row) => (
				<EntryRow key={row.name} onOpen={onOpen} row={row} />
			))}
			{shown.next === undefined ? null : (
				<Button data-files-more="" hierarchy="tertiary" onClick={onMore} pending={more}>
					{t("more")}
				</Button>
			)}
		</div>
	);
}

/** One entry: a folder opens, a file is picked (the folder picker lists only folders), a link is followed. */
const EntryRow = memo(function EntryRow({
	row,
	onOpen,
}: {
	readonly row: FileEntry;
	readonly onOpen: (row: FileEntry) => void;
}) {
	const Icon = row.kind === "directory" ? FolderIcon : row.kind === "symlink" ? LinkIcon : DescriptionIcon;
	return (
		<Button
			className={styles.row}
			data-files-entry={row.name}
			data-files-entry-kind={row.kind}
			hierarchy="tertiary"
			iconStart={<Icon />}
			onClick={() => onOpen(row)}
		>
			<span className={styles.name}>{row.name}</span>
		</Button>
	);
});
