// The Files pane, a side entry of a session view (`SessionParts`): one machine's files as the person reaches them from
// the session (`Files { workspace: session, machine }`), at the spot its piece names, else where its conversation starts
// (the session's location, a subagent's own, else This device's home). Its conversation is the one its piece names,
// else the view's; the picker above it (`ConversationPicker`) chooses another, going to that one's last spot on this
// device (`spot-memory.ts`), and the folder menu's "Working folder" goes back to the start. A refused hold (no Read on
// the machine, or withdrawn) shows the refusal.
// - Without Use on the machine (`Files.access`: Read of the place's folders), the crumbs stop at the place's folder
//   holding the one shown, nothing uploads, and a spot the server refuses as outside those folders (a link, an old
//   address, a conversation's last spot) is left for the start in place, a line above it saying why. Both are judged
//   by where the server placed the spot (its links followed), never by the address's spelling: a link into the
//   folders shows its target.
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
import { parentPath, pathBelow, type SessionId, type WorkspaceId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	FolderIcon,
	Menu,
	useAction,
	useMessages,
	useNarrowViewport,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { usePaneShown } from "@earendil-works/pi-roam/v1/web/layout";
import { ConversationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { type SidePartProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Failure, HeldPart, Spot } from "./answer.tsx";
import type { FileEntry, FilesReach, HomeRead } from "./contract.ts";
import { FilePane } from "./contract.web.ts";
import { PaneCrumbs } from "./crumbs.tsx";
import { useFailureText } from "./failure-text.ts";
import styles from "./files.module.css";
import { FilesRows } from "./files-rows.tsx";
import { FilesTree, FolderMenu } from "./files-tree.tsx";
import { PaneScreen, usePaneScreen } from "./folders.ts";
import { HiddenMenu, ShowHiddenItem } from "./hidden-files.tsx";
import { type FilesAccess, HOME_ACCESS, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import type { FilesSpot, FilesView } from "./spot.ts";
import { useSpotMemory } from "./spot-memory.ts";
import { ConversationStart, type FilesStart } from "./start.tsx";
import { type Sending, useUploads } from "./uploads.ts";

/** The pane for session `session`'s view of `conversation` at its route's view (none: the conversation's start). */
export function FilesPane({ session, conversation, route }: SidePartProps<FilesView | undefined>) {
	const screen = usePaneScreen();
	// Keyed by the session: nothing it shows leaks into another session's pane.
	return (
		<PaneScreen value={screen}>
			<SessionFiles key={session} own={conversation} route={route} session={session} />
		</PaneScreen>
	);
}

/** How a file opens in the File pane: as the area's pending tab (a tap), or kept (a double-click). */
type FileTab = "pending" | "kept";

/** Where the pane goes: to a spot (a step), or back to its conversation's start (a step; `"refused"`: in place). */
type Moves = {
	readonly go: (spot: FilesSpot) => void;
	readonly start: (how: "step" | "refused") => void;
};

/**
 * The pane of one session's view, bound to conversation `own`: the conversation its route names (else `own`) at the
 * spot the route names, else at that conversation's start; the conversation picker above it. Each spot shown is kept as
 * that conversation's last (`useSpotMemory`), where picking it again goes.
 */
function SessionFiles({
	session,
	own,
	route,
}: {
	readonly session: SessionId;
	readonly own: ConversationKey;
	readonly route: ViewRoute<FilesView | undefined>;
}) {
	const conversation = route.value?.conversation ?? own;
	const spot = route.value?.spot;
	const { keep, spotOf } = useSpotMemory(session);
	useEffect(() => keep(conversation, spot), [keep, conversation, spot]);
	// A spot refused for the reader (outside the folders they may see), which the pane left for its start: said once
	// above the start, until the pane moves again.
	const [refused, setRefused] = useState(false);
	const { go, replace } = route;
	const moves = useMemo(
		(): Moves => ({
			go: (to) => {
				setRefused(false);
				go({ conversation, spot: to });
			},
			start: (how) => {
				setRefused(how === "refused");
				(how === "refused" ? replace : go)({ conversation });
			},
		}),
		[go, replace, conversation],
	);
	const pick = useCallback(
		(next: ConversationKey) => {
			setRefused(false);
			const last = spotOf(next);
			go(last === undefined ? { conversation: next } : { conversation: next, spot: last });
		},
		[go, spotOf],
	);
	const { t } = useMessages(messages);
	return (
		<div className={styles.files}>
			<ConversationPicker onPick={pick} session={session} value={conversation} />
			{refused && spot === undefined ? (
				<Text className={styles.note} data-files-outside="" role="status">
					{t("outsideFolders")}
				</Text>
			) : null}
			<ConversationStart conversation={conversation} session={session}>
				{(start) => <StartedFiles moves={moves} session={session} spot={spot} start={start} />}
			</ConversationStart>
		</div>
	);
}

/** The pane once where the conversation starts is known (or not yet): at `spot`, else at `start`. */
function StartedFiles({
	session,
	start,
	spot,
	moves,
}: {
	readonly session: SessionId;
	readonly start: FilesStart;
	readonly spot: FilesSpot | undefined;
	readonly moves: Moves;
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
	return (
		<MachineFiles
			key={machine}
			machine={machine}
			moves={moves}
			path={path}
			session={session}
			spotted={spot !== undefined}
		/>
	);
}

/**
 * Machine `machine`'s files from session `session`, at `path` (`undefined`: its home folder); `spotted` when a spot
 * names it, not the conversation's start.
 */
function MachineFiles({
	session,
	machine,
	path,
	spotted,
	moves,
}: {
	readonly session: SessionId;
	readonly machine: MachineId;
	readonly path: string | undefined;
	readonly spotted: boolean;
	readonly moves: Moves;
}) {
	const hold = useMachineFiles(session, machine, HOME_ACCESS);
	const side = useSessionSide();
	const toFolder = useCallback((to: string) => moves.go({ machine, path: to }), [moves, machine]);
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
							home={home}
							machine={machine}
							moves={moves}
							onFile={toFile}
							onFolder={toFolder}
							path={path ?? home}
							reach={held.data.access}
							spotted={spotted}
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

/** The outermost of `folders` holding `path` (itself or above it); none outside them all. */
function outermost(folders: readonly string[], path: string): string | undefined {
	let found: { readonly folder: string; readonly depth: number } | undefined;
	for (const folder of folders) {
		const depth = pathBelow(folder, path)?.length;
		if (depth !== undefined && (found === undefined || depth > found.depth)) found = { folder, depth };
	}
	return found?.folder;
}

/**
 * Machine `machine`'s files from `workspace` at `path` as `reach` lets the reader, with what stays while the pane moves
 * (see the file's head); `spotted` when a spot names `path`, not the conversation's start. A spot the server refuses
 * as outside the place's folders is left for the start in place, which says why; a start outside them (a conversation
 * working nowhere: the machine's home) shows the refusal.
 */
function Browser({
	workspace,
	machine,
	files,
	home,
	path,
	reach,
	spotted,
	moves,
	onFolder,
	onFile,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly files: FilesAccess;
	readonly home: string;
	readonly path: string;
	readonly reach: FilesReach;
	readonly spotted: boolean;
	readonly moves: Moves;
	readonly onFolder: (path: string) => void;
	readonly onFile: (path: string, tab: FileTab) => void;
}) {
	const { start } = moves;
	const onStart = useCallback(() => start("step"), [start]);
	const leave = useCallback(() => start("refused"), [start]);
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
	// The lookup of the link tapped last: a later tap, a move of the pane, its pane hidden (kept mounted while another view
	// shows: an answer then would pull the person back to a file) and its end drop it, so only the person's latest tap
	// acts, while they look.
	const latest = useRef<AbortController>(undefined);
	const shown = usePaneShown();
	// biome-ignore lint/correctness/useExhaustiveDependencies: drops the lookup at each move (`path`), at a hide and at the end, by design.
	useEffect(
		() => () => {
			latest.current?.abort();
		},
		[path, shown],
	);
	const opening = useCallback(
		(entry: FileEntry, tab: FileTab) => {
			latest.current?.abort();
			if (entry.kind === "directory") return onFolder(entry.path);
			if (entry.kind === "file") return openFile(entry.path, tab);
			// A link leads where it resolves; one that doesn't (dangling, refused) opens, and the File pane says why.
			// Back to Chat can leave the tree visible, at the same path.
			const from = window.navigation.currentEntry?.key;
			const lookup = new AbortController();
			latest.current = lookup;
			void overlap((ctx) => files.info({ path: entry.path }, withAbortSignal(lookup.signal, ctx))).then(
				(resolved) => {
					if (lookup.signal.aborted || window.navigation.currentEntry?.key !== from) return;
					if (resolved.kind === "done" && resolved.value.kind === "directory") onFolder(resolved.value.path);
					else openFile(resolved.kind === "done" ? resolved.value.path : entry.path, tab);
				},
			);
		},
		[files, onFolder, openFile, overlap],
	);
	const open = useCallback((entry: FileEntry) => opening(entry, "pending"), [opening]);
	const keep = useCallback((entry: FileEntry) => opening(entry, "kept"), [opening]);
	// Uploads only for a reader with Use on the machine: without, no picker, no drop and no "Upload here…".
	const anywhere = reach.kind === "use";
	const sending = useMemo(
		(): Sending | undefined => (anywhere ? { uploads, onUpload: pickInto, onFiles: upload } : undefined),
		[anywhere, uploads, pickInto, upload],
	);
	const folders = reach.kind === "read" ? reach.folders : undefined;
	return (
		<>
			{sending === undefined ? null : (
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
			)}
			<Spot
				machine={machine}
				outside={spotted ? <Leave onLeave={leave} /> : undefined}
				path={path}
				workspace={workspace}
			>
				{(entry) =>
					narrow ? (
						<PhoneSpot
							entry={entry}
							go={onFolder}
							home={home}
							machine={machine}
							onOpen={open}
							onRoot={setKept}
							onStart={onStart}
							folders={folders}
							sending={sending}
							workspace={workspace}
						/>
					) : (
						<DesktopSpot
							entry={entry}
							expanded={expanded}
							go={onFolder}
							home={home}
							kept={kept}
							machine={machine}
							onExpanded={setExpanded}
							onKeep={keep}
							onOpen={open}
							onRoot={setKept}
							onStart={onStart}
							opened={opened}
							folders={folders}
							sending={sending}
							workspace={workspace}
						/>
					)
				}
			</Spot>
		</>
	);
}

/** Leaves a spot the server refused as outside the place's folders for the start, drawing nothing meanwhile. */
function Leave({ onLeave }: { readonly onLeave: () => void }) {
	useEffect(() => onLeave(), [onLeave]);
	return null;
}

/** What a spot draws with. */
type SpotProps = {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	/** What the spot names, as the server placed it (its links followed). */
	readonly entry: FileEntry;
	readonly home: string;
	/** The folders a reader with Read may see (none: Use, anywhere): the crumbs stop at the one holding the folder. */
	readonly folders: readonly string[] | undefined;
	/** None: nothing uploads here. */
	readonly sending: Sending | undefined;
	readonly go: (path: string) => void;
	/** Opens an entry a tap names (see the file's head). */
	readonly onOpen: (entry: FileEntry) => void;
	/** Tells the pane the folder shown. */
	readonly onRoot: (folder: string) => void;
	/** Goes back to where the conversation works. */
	readonly onStart: () => void;
};

/** A spot on a phone: its folder's crumbs with the listing's menu, and its rows (a file's: its folder's). */
function PhoneSpot({ workspace, machine, entry, home, folders, sending, go, onOpen, onRoot, onStart }: SpotProps) {
	// A listed entry's path is full, as its machine spells it.
	const folder = entry.kind === "directory" ? entry.path : parentPath(entry.path)!;
	const top = topOf(folders, folder);
	useEffect(() => onRoot(folder), [folder, onRoot]);
	return (
		<section className={styles.pane} data-files-path={entry.path}>
			<div className={styles.head}>
				<PaneCrumbs folder={folder} home={home} onGo={go} top={top} />
				<HiddenMenu density="default" name={folder}>
					<StartItem onStart={onStart} />
				</HiddenMenu>
			</div>
			<FilesRows folder={folder} machine={machine} onOpen={onOpen} sending={sending} workspace={workspace} />
		</section>
	);
}

/** A spot on a desktop: the tree's root as crumbs with its menu, and the tree. */
function DesktopSpot({
	workspace,
	machine,
	entry,
	home,
	folders,
	sending,
	go,
	onOpen,
	onRoot,
	onStart,
	kept,
	opened,
	expanded,
	onExpanded,
	onKeep,
}: SpotProps & {
	/** Opens a file a double-click names as a tab kept. */
	readonly onKeep: (entry: FileEntry) => void;
	readonly kept: string | undefined;
	readonly opened: string | undefined;
	readonly expanded: readonly string[];
	readonly onExpanded: (expanded: readonly string[]) => void;
}) {
	const root = rootOf(entry, kept);
	const top = topOf(folders, root);
	useEffect(() => onRoot(root), [root, onRoot]);
	return (
		<section className={styles.pane} data-files-path={entry.path}>
			<div className={styles.head}>
				<PaneCrumbs folder={root} home={home} onGo={go} top={top} />
				<FolderMenu density="default" folder={root} name={root} onUpload={sending?.onUpload}>
					<StartItem onStart={onStart} />
					<ShowHiddenItem />
				</FolderMenu>
			</div>
			<FilesTree
				current={entry.kind === "directory" ? opened : entry.path}
				expanded={expanded}
				key={root}
				machine={machine}
				onExpanded={onExpanded}
				onKeep={onKeep}
				onOpen={onOpen}
				root={root}
				sending={sending}
				workspace={workspace}
			/>
		</section>
	);
}

/**
 * The folder the crumbs stop at for `folder`, placed by the server: the outermost of `folders` holding it (none: Use,
 * the root). The server shows a Read reader only what is inside them, so one is always found; `folder` itself would be
 * the floor otherwise.
 */
function topOf(folders: readonly string[] | undefined, folder: string): string | undefined {
	return folders === undefined ? undefined : (outermost(folders, folder) ?? folder);
}

/** The menus' item going back to where the conversation works. */
function StartItem({ onStart }: { readonly onStart: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Menu.Item data-files-working-folder="" icon={<FolderIcon />} onClick={onStart}>
			{t("workingFolder")}
		</Menu.Item>
	);
}

/** The tree's root for `entry`: a folder itself; a file's the root kept when the file is below it, else its folder. */
function rootOf(entry: FileEntry, kept: string | undefined): string {
	if (entry.kind === "directory") return entry.path;
	if (kept !== undefined && (pathBelow(kept, entry.path)?.length ?? 0) > 0) return kept;
	// A listed entry's path is full, as its machine spells it.
	return parentPath(entry.path)!;
}
