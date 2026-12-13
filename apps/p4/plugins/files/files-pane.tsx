// The Files pane, a side entry of a session view (`SessionParts`): one machine's files as the person reaches them from
// the session (`Files { workspace: session, machine }`), at the spot its piece names, else where the view's
// conversation starts (the session's location, a subagent's own, else This device's home). A refused hold (no Use on
// the machine, or withdrawn) shows the refusal.
// - A folder: its path as crumbs (`~ › code`, `crumbs.tsx`), a step each (a push). On a desktop the folder is the root
//   of a tree (`files-tree.tsx`): folders expand in place; on a phone one folder at a time as rows
//   (`files-rows.tsx`), a folder a step deeper.
// - A file: a tap opens it in the File pane (`file-pane.tsx`, `useSessionSide`), the pane itself staying where it is;
//   on a desktop the file the tree's current row. A link a tap resolves first: a folder is a step, a file opens; only
//   the latest tap acts (another tap, a move of the pane or its end drops a lookup under way). A spot
//   naming a file (a link into the pane) shows its folder (on a desktop the root kept when the file is in it), the file
//   the tree's current row.
// - Uploads (`useUploads`, their bytes through `send.ts`): on a desktop a drop from the device onto a folder's row (it
//   highlights) or onto the tree's free space (its root), and every folder's menu "Upload here…"; on a phone "Upload
//   here…" first in the folder. Each upload a card under its folder until it landed; a landing reads its folder again.
// The tree's open folders, their listings, its root and its current row stay while the pane moves between its spots.

import { Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context, type SessionId, withAbortSignal } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { type SidePartProps, useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { useCallback, useEffect, useRef, useState } from "react";
import { Answered, HeldPart, Spot, useAnswer } from "./answer.tsx";
import type { FileEntry } from "./contract.ts";
import { FilePane } from "./contract.web.ts";
import { Crumbs } from "./crumbs.tsx";
import styles from "./files.module.css";
import { FilesRows } from "./files-rows.tsx";
import { FilesTree, FolderMenu } from "./files-tree.tsx";
import { type Folders, useFolders } from "./folders.ts";
import { type FilesAccess, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import type { FilesSpot } from "./spot.ts";
import { ConversationStart, type FilesStart } from "./start.tsx";
import { type Uploads, useUploads } from "./uploads.ts";

/** The pane for session `session`'s view of `conversation` at its route's spot (none: the conversation's start). */
export function FilesPane({ session, conversation, route }: SidePartProps<FilesSpot | undefined>) {
	// Keyed by the session: nothing it shows leaks into another session's pane.
	return <SessionFiles conversation={conversation} go={route.go} key={session} session={session} spot={route.value} />;
}

/** Where the pane goes: a step in the history. */
type Go = (spot: FilesSpot) => void;

/** The pane of one session's view of `conversation`: at `spot`, else at the conversation's start. */
function SessionFiles({
	session,
	conversation,
	spot,
	go,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly spot: FilesSpot | undefined;
	readonly go: Go;
}) {
	return (
		<ConversationStart conversation={conversation} session={session}>
			{(start) => <StartedFiles go={go} session={session} spot={spot} start={start} />}
		</ConversationStart>
	);
}

/** The pane once where the conversation starts is known (or not yet): at `spot`, else at `start`. */
function StartedFiles({
	session,
	start,
	spot,
	go,
}: {
	readonly session: SessionId;
	readonly start: FilesStart;
	readonly spot: FilesSpot | undefined;
	readonly go: Go;
}) {
	const { t } = useMessages(messages);
	const machine = spot?.machine ?? (start.kind === "at" ? start.machine : undefined);
	if (machine === undefined && start.kind === "none") {
		return (
			<Text className={styles.error} data-files-refused="" role="alert">
				{t("noMachine")}
			</Text>
		);
	}
	if (machine === undefined) return <Text className={styles.faded}>{t("loading")}</Text>;
	const path = spot === undefined ? (start.kind === "at" ? start.folder : undefined) : spot.path;
	return <MachineFiles go={go} key={machine} machine={machine} path={path} session={session} />;
}

/** Machine `machine`'s files from session `session`, at `path` (`undefined`: its home folder). */
function MachineFiles({
	session,
	machine,
	path,
	go,
}: {
	readonly session: SessionId;
	readonly machine: MachineId;
	readonly path: string | undefined;
	readonly go: Go;
}) {
	const hold = useMachineFiles(session, machine);
	const side = useSessionSide();
	const toFolder = useCallback((to: string) => go({ machine, path: to }), [go, machine]);
	const toFile = useCallback((to: string) => side?.open(FilePane, { machine, path: to }), [side, machine]);
	return (
		<HeldPart hold={hold}>{(files) => <Browser files={files} go={toFolder} onFile={toFile} path={path} />}</HeldPart>
	);
}

/** The machine's files at `path` (`undefined`: its home), with what stays while the pane moves (see the file's head). */
function Browser({
	files,
	path,
	go,
	onFile,
}: {
	readonly files: FilesAccess;
	readonly path: string | undefined;
	readonly go: (path: string) => void;
	readonly onFile: (path: string) => void;
}) {
	const narrow = useNarrowViewport();
	const home = useAnswer(useCallback((ctx: Context) => files.home({}, ctx), [files]));
	const folders = useFolders(files);
	const { reload } = folders;
	const uploads = useUploads(files, reload);
	const [expanded, setExpanded] = useState<readonly string[]>([]);
	// The folder shown (on a desktop the tree's root, kept while a file in it is shown): where a pick without a folder
	// named goes.
	const [kept, setKept] = useState<string>();
	// The device's file picker, one for the pane: "Upload here…" names the folder it fills.
	const input = useRef<HTMLInputElement>(null);
	const target = useRef<string | undefined>(undefined);
	const known = home.kind === "done" ? home.value : undefined;
	const at = path ?? known;
	// An upload's folder opens in the tree (its card shows under it) and is listed.
	const list = folders.open;
	const upload = useCallback(
		(picked: readonly File[], folder: string) => {
			uploads.start(picked, folder);
			list(folder);
			setExpanded((shown) => (shown.includes(folder) ? shown : [...shown, folder]));
		},
		[uploads.start, list],
	);
	const pickInto = useCallback((folder: string) => {
		target.current = folder;
		input.current?.click();
	}, []);
	// The file opened from the pane last: the tree's current row while no spot names a file.
	const [opened, setOpened] = useState<string>();
	const openFile = useCallback(
		(file: string) => {
			setOpened(file);
			onFile(file);
		},
		[onFile],
	);
	// The lookup of the link tapped last: a later tap, a move of the pane and its end drop it, so only the person's
	// latest tap acts.
	const latest = useRef<AbortController>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: drops the lookup at each move (`path`) and the end, by design.
	useEffect(
		() => () => {
			latest.current?.abort();
		},
		[path],
	);
	const open = useCallback(
		(entry: FileEntry) => {
			latest.current?.abort();
			if (entry.kind === "directory") return go(entry.path);
			if (entry.kind === "file") return openFile(entry.path);
			// A link leads where it resolves; one that doesn't (dangling, refused) opens, and the File pane says why.
			const lookup = new AbortController();
			latest.current = lookup;
			files.info({ path: entry.path }, withAbortSignal(lookup.signal, BACKGROUND_CONTEXT)).then(
				(resolved) => {
					if (lookup.signal.aborted) return;
					if (resolved.kind === "directory") go(resolved.path);
					else openFile(resolved.path);
				},
				() => {
					if (!lookup.signal.aborted) openFile(entry.path);
				},
			);
		},
		[files, go, openFile],
	);
	return (
		<>
			<input
				className={styles.picker}
				data-files-upload-input=""
				multiple
				onChange={(event) => {
					const folder = target.current ?? kept;
					target.current = undefined;
					if (folder !== undefined) upload([...(event.target.files ?? [])], folder);
					event.target.value = "";
				}}
				ref={input}
				type="file"
			/>
			{at === undefined ? (
				<Answered answer={home}>{() => null}</Answered>
			) : (
				<Spot files={files} path={at}>
					{(entry) =>
						narrow ? (
							<PhoneSpot
								entry={entry}
								folders={folders}
								go={go}
								home={known}
								onOpen={open}
								onRoot={setKept}
								onUpload={pickInto}
								uploads={uploads}
							/>
						) : (
							<DesktopSpot
								entry={entry}
								expanded={expanded}
								folders={folders}
								go={go}
								home={known}
								kept={kept}
								onExpanded={setExpanded}
								onFiles={upload}
								onOpen={open}
								onRoot={setKept}
								onUpload={pickInto}
								opened={opened}
								uploads={uploads}
							/>
						)
					}
				</Spot>
			)}
		</>
	);
}

/** What a spot draws with. */
type SpotProps = {
	readonly entry: FileEntry;
	readonly home: string | undefined;
	readonly folders: Folders;
	readonly uploads: Uploads;
	readonly go: (path: string) => void;
	/** Opens an entry a tap names (see the file's head). */
	readonly onOpen: (entry: FileEntry) => void;
	readonly onUpload: (folder: string) => void;
	/** Tells the pane the folder shown. */
	readonly onRoot: (folder: string) => void;
};

/** A spot on a phone: its folder's crumbs and rows (a file's: its folder's). */
function PhoneSpot({ entry, home, folders, uploads, go, onOpen, onUpload, onRoot }: SpotProps) {
	const folder = entry.kind === "directory" ? entry.path : folderOf(entry.path);
	useEffect(() => onRoot(folder), [folder, onRoot]);
	return (
		<section className={styles.pane} data-files-path={entry.path}>
			<Crumbs folder={folder} home={home} onGo={go} />
			<FilesRows folder={folder} folders={folders} onOpen={onOpen} onUpload={onUpload} uploads={uploads} />
		</section>
	);
}

/** A spot on a desktop: the tree's root as crumbs with its menu, and the tree. */
function DesktopSpot({
	entry,
	home,
	folders,
	uploads,
	go,
	onOpen,
	onUpload,
	onRoot,
	kept,
	opened,
	expanded,
	onExpanded,
	onFiles,
}: SpotProps & {
	readonly kept: string | undefined;
	readonly opened: string | undefined;
	readonly expanded: readonly string[];
	readonly onExpanded: (expanded: readonly string[]) => void;
	readonly onFiles: (picked: readonly File[], folder: string) => void;
}) {
	const root = rootOf(entry, kept);
	useEffect(() => onRoot(root), [root, onRoot]);
	return (
		<section className={styles.pane} data-files-path={entry.path}>
			<div className={styles.head}>
				<Crumbs folder={root} home={home} onGo={go} />
				<FolderMenu folder={root} name={root} onUpload={onUpload} />
			</div>
			<FilesTree
				current={entry.kind === "directory" ? opened : entry.path}
				expanded={expanded}
				folders={folders}
				key={root}
				onExpanded={onExpanded}
				onFiles={onFiles}
				onOpen={onOpen}
				onUpload={onUpload}
				root={root}
				uploads={uploads}
			/>
		</section>
	);
}

/** The tree's root for `entry`: a folder itself; a file's the root kept when the file is below it, else its folder. */
function rootOf(entry: FileEntry, kept: string | undefined): string {
	if (entry.kind === "directory") return entry.path;
	if (kept !== undefined && entry.path.startsWith(kept === "/" ? "/" : `${kept}/`)) return kept;
	return folderOf(entry.path);
}

/** The folder holding full path `path`. */
function folderOf(path: string): string {
	const slash = path.lastIndexOf("/");
	return slash <= 0 ? "/" : path.slice(0, slash);
}
