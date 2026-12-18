// The Files pane, a side entry of a session view (`SessionParts`): one machine's files as the person reaches them from
// the session (`Files { workspace: session, machine }`), at the spot its piece names, else where the view's
// conversation starts (the session's location, a subagent's own, else This device's home). A refused hold (no Use on
// the machine, or withdrawn) shows the refusal.
// - A folder: its path as crumbs (`~ › code`, `crumbs.tsx`), a step each (a push). On a desktop the folder is the root
//   of a tree (`files-tree.tsx`): folders expand in place; on a phone one folder at a time as rows
//   (`files-rows.tsx`), a folder a step deeper.
// - A file: a tap opens it in the File pane (`file-pane.tsx`, `useSessionSide`) as the area's pending tab (in italics:
//   the next file tapped takes its place), a double-click on a desktop as a tab kept; the pane itself stays where it
//   is, on a desktop the file the tree's current row. A link a tap resolves first: a folder is a step, a file opens; only
//   the latest tap acts (another tap, a move of the pane or its end drops a lookup under way). A spot
//   naming a file (a link into the pane) shows its folder (on a desktop the root kept when the file is in it), the file
//   the tree's current row.
// - Uploads (`useUploads`, their bytes through `send.ts`): on a desktop a drop from the device onto a folder's row (it
//   highlights) or onto the tree's free space (its root), and every folder's menu "Upload here…"; on a phone "Upload
//   here…" first in the folder. Each upload a card under its folder until it landed; the server reads a folder again
//   when an upload landed in it (its `FolderListing`), and the spot shown when it names the file (`FileShown`).
// - Hidden entries (dotfiles but a project's own, `hidden-names.ts`) are left out until the folder menu at the crumbs
//   shows them (`hidden-files.tsx`: one choice for every listing on the page, the pickers' too).
// The tree's open folders, its root and its current row stay while the pane moves between its spots; each folder shown
// is listed by the server while it shows (`folders.ts`), and the machine's home is `Files`' followed `home`.

import { Text } from "@earendil-works/elanor-react";
import { parentPath, pathBelow, type SessionId, type WorkspaceId, withAbortSignal } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { useAction, useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { type SidePartProps, useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Failure, HeldPart, Spot } from "./answer.tsx";
import type { FileEntry, HomeRead } from "./contract.ts";
import { FilePane } from "./contract.web.ts";
import { PaneCrumbs } from "./crumbs.tsx";
import { useFailureText } from "./failure-text.ts";
import styles from "./files.module.css";
import { FilesRows } from "./files-rows.tsx";
import { FilesTree, FolderMenu } from "./files-tree.tsx";
import { HiddenMenu, ShowHiddenItem } from "./hidden-files.tsx";
import { type FilesAccess, HOME, useMachineFiles } from "./machine-files.ts";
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

/** How a file opens in the File pane: as the area's pending tab (a tap), or kept (a double-click). */
type FileTab = "pending" | "kept";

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
	if (machine === undefined && start.kind === "failed") {
		return (
			<Text className={styles.error} data-files-failed="" role="alert">
				{start.error}
			</Text>
		);
	}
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
	const hold = useMachineFiles(session, machine, HOME);
	const side = useSessionSide();
	const toFolder = useCallback((to: string) => go({ machine, path: to }), [go, machine]);
	const toFile = useCallback(
		(to: string, tab: FileTab) => side?.open(FilePane, { machine, path: to }, { pending: tab === "pending" }),
		[side, machine],
	);
	return (
		<HeldPart hold={hold}>
			{(held) => (
				<Homed files={held.plain} home={held.data.home}>
					{(home) => (
						<Browser
							files={held.plain}
							go={toFolder}
							home={home}
							machine={machine}
							onFile={toFile}
							path={path}
							workspace={session}
						/>
					)}
				</Homed>
			)}
		</HeldPart>
	);
}

/** What draws once the machine's home is read: `children` with it, else why not with Retry. */
function Homed({
	files,
	home,
	children,
}: {
	readonly files: FilesAccess;
	readonly home: HomeRead;
	readonly children: (home: string) => ReactNode;
}) {
	const failureText = useFailureText();
	const action = useAction(files);
	if (home.kind === "found") return children(home.home);
	return (
		<Failure
			onRetry={() => void action.run((ctx) => files.refresh({}, ctx))}
			pending={action.pending}
			text={action.error ?? failureText(home)}
		/>
	);
}

/**
 * Machine `machine`'s files from `workspace` at `path` (`undefined`: its home, `home`), with what stays while the pane
 * moves (see the file's head).
 */
function Browser({
	workspace,
	machine,
	files,
	home,
	path,
	go,
	onFile,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly files: FilesAccess;
	readonly home: string;
	readonly path: string | undefined;
	readonly go: (path: string) => void;
	readonly onFile: (path: string, tab: FileTab) => void;
}) {
	const narrow = useNarrowViewport();
	const uploads = useUploads(files);
	// A link's lookup, the latest press winning: a press while one is out goes at once (`overlap`).
	const { overlap } = useAction(files);
	const [expanded, setExpanded] = useState<readonly string[]>([]);
	// The folder shown (on a desktop the tree's root, kept while a file in it is shown): where a pick without a folder
	// named goes.
	const [kept, setKept] = useState<string>();
	// The device's file picker, one for the pane: "Upload here…" names the folder it fills.
	const input = useRef<HTMLInputElement>(null);
	const target = useRef<string | undefined>(undefined);
	const at = path ?? home;
	// An upload's folder opens in the tree: its card shows under it.
	const upload = useCallback(
		(picked: readonly File[], folder: string) => {
			uploads.start(picked, folder);
			setExpanded((shown) => (shown.includes(folder) ? shown : [...shown, folder]));
		},
		[uploads.start],
	);
	const pickInto = useCallback((folder: string) => {
		target.current = folder;
		input.current?.click();
	}, []);
	// The file opened from the pane last: the tree's current row while no spot names a file.
	const [opened, setOpened] = useState<string>();
	const openFile = useCallback(
		(file: string, tab: FileTab) => {
			setOpened(file);
			onFile(file, tab);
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
	const opening = useCallback(
		(entry: FileEntry, tab: FileTab) => {
			latest.current?.abort();
			if (entry.kind === "directory") return go(entry.path);
			if (entry.kind === "file") return openFile(entry.path, tab);
			// A link leads where it resolves; one that doesn't (dangling, refused) opens, and the File pane says why.
			const lookup = new AbortController();
			latest.current = lookup;
			void overlap((ctx) => files.info({ path: entry.path }, withAbortSignal(lookup.signal, ctx))).then(
				(resolved) => {
					if (lookup.signal.aborted) return;
					if (resolved.kind === "done" && resolved.value.kind === "directory") go(resolved.value.path);
					else openFile(resolved.kind === "done" ? resolved.value.path : entry.path, tab);
				},
			);
		},
		[files, go, openFile, overlap],
	);
	const open = useCallback((entry: FileEntry) => opening(entry, "pending"), [opening]);
	const keep = useCallback((entry: FileEntry) => opening(entry, "kept"), [opening]);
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
			<Spot machine={machine} path={at} workspace={workspace}>
				{(entry) =>
					narrow ? (
						<PhoneSpot
							entry={entry}
							go={go}
							home={home}
							machine={machine}
							onOpen={open}
							onRoot={setKept}
							onUpload={pickInto}
							uploads={uploads}
							workspace={workspace}
						/>
					) : (
						<DesktopSpot
							entry={entry}
							expanded={expanded}
							go={go}
							home={home}
							kept={kept}
							machine={machine}
							onExpanded={setExpanded}
							onFiles={upload}
							onKeep={keep}
							onOpen={open}
							onRoot={setKept}
							onUpload={pickInto}
							opened={opened}
							uploads={uploads}
							workspace={workspace}
						/>
					)
				}
			</Spot>
		</>
	);
}

/** What a spot draws with. */
type SpotProps = {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly entry: FileEntry;
	readonly home: string;
	readonly uploads: Uploads;
	readonly go: (path: string) => void;
	/** Opens an entry a tap names (see the file's head). */
	readonly onOpen: (entry: FileEntry) => void;
	readonly onUpload: (folder: string) => void;
	/** Tells the pane the folder shown. */
	readonly onRoot: (folder: string) => void;
};

/** A spot on a phone: its folder's crumbs with the hidden entries' menu, and its rows (a file's: its folder's). */
function PhoneSpot({ workspace, machine, entry, home, uploads, go, onOpen, onUpload, onRoot }: SpotProps) {
	// A listed entry's path is full, as its machine spells it.
	const folder = entry.kind === "directory" ? entry.path : parentPath(entry.path)!;
	useEffect(() => onRoot(folder), [folder, onRoot]);
	return (
		<section className={styles.pane} data-files-path={entry.path}>
			<div className={styles.head}>
				<PaneCrumbs folder={folder} home={home} onGo={go} />
				<HiddenMenu density="default" name={folder} />
			</div>
			<FilesRows
				folder={folder}
				machine={machine}
				onOpen={onOpen}
				onUpload={onUpload}
				uploads={uploads}
				workspace={workspace}
			/>
		</section>
	);
}

/** A spot on a desktop: the tree's root as crumbs with its menu, and the tree. */
function DesktopSpot({
	workspace,
	machine,
	entry,
	home,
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
	onKeep,
}: SpotProps & {
	/** Opens a file a double-click names as a tab kept. */
	readonly onKeep: (entry: FileEntry) => void;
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
				<PaneCrumbs folder={root} home={home} onGo={go} />
				<FolderMenu density="default" folder={root} name={root} onUpload={onUpload}>
					<ShowHiddenItem />
				</FolderMenu>
			</div>
			<FilesTree
				current={entry.kind === "directory" ? opened : entry.path}
				expanded={expanded}
				key={root}
				machine={machine}
				onExpanded={onExpanded}
				onFiles={onFiles}
				onKeep={onKeep}
				onOpen={onOpen}
				onUpload={onUpload}
				root={root}
				uploads={uploads}
				workspace={workspace}
			/>
		</section>
	);
}

/** The tree's root for `entry`: a folder itself; a file's the root kept when the file is below it, else its folder. */
function rootOf(entry: FileEntry, kept: string | undefined): string {
	if (entry.kind === "directory") return entry.path;
	if (kept !== undefined && (pathBelow(kept, entry.path)?.length ?? 0) > 0) return kept;
	// A listed entry's path is full, as its machine spells it.
	return parentPath(entry.path)!;
}
