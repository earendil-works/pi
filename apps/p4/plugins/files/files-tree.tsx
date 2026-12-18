// The Files pane's tree on a desktop (Elanor's `FileTree`): one folder as its root, each folder shown (the root and
// every expanded folder whose folders above are expanded too) a `FolderListing` of its own (`useListings`: the server
// reads it once while shown and again after an upload landed in it), folders expanding in place (an expand holds that
// folder's listing; a collapse lets go of it and of every folder below it), More a row of its own widening a folder's
// list. The open file is the tree's current row. A double-click on a file or a link opens it kept (`onKeep`). A file
// or a link a tap opens (`onOpen`: the pane opens it where it
// leads); a folder a tap expands. Each entry's row drags as a mention of it (`FileMention`, labelled by its name, a
// folder's ending in a slash; its full path as the drag's text): dropped on a conversation's view it goes into the
// composer as its chip (`AttachDrop`). Each folder row has a menu with "Upload here…", and takes files dropped from the
// device (it highlights while they are over it); files dropped on the tree's free space go to its root. An upload's
// card stands first under its folder (the root's first in the tree) until it landed. The tree's rows are made of the
// listings and the uploads under way (grouped by folder once per change), never of how an upload stands: a byte sent
// renders its card alone (`UploadStates`), not the tree. A failed listing is a row saying why; a tap on it reads the
// folder again (`refresh`). Entries a folder names that the machine can't read are a faded row after its entries.

import { FileTree, IconButton, type IconButtonDensity, Text } from "@earendil-works/elanor-react";
import { appendedPath, pathBelow, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { mentionPart } from "@earendil-works/p4/v1/mentions";
import {
	FolderIcon,
	LinkIcon,
	Menu,
	MoreHorizIcon,
	UploadFileIcon,
	useAction,
	useMessages,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { dragMentions } from "@earendil-works/p4/v1/web/mentions";
import { createContext, type DragEvent, type ReactNode, use, useCallback, useMemo, useState } from "react";
import type { FileEntry } from "./contract.ts";
import { FileMention } from "./file-mention.ts";
import styles from "./files.module.css";
import { type ListingCalls, type Shown, useListings } from "./folders.ts";
import { messages } from "./messages.ts";
import { type UploadActions, UploadCard } from "./upload-card.tsx";
import type { Upload, UploadState, Uploads } from "./uploads.ts";

/**
 * A row of the tree: an entry (a folder with its children), More, a folder still loading or failing, how many entries
 * of a folder can't be read (`note`), an upload.
 */
type TreeNode =
	| {
			readonly kind: "entry";
			readonly id: string;
			readonly name: string;
			readonly entry: FileEntry;
			readonly children?: readonly TreeNode[];
	  }
	| {
			readonly kind: "more";
			readonly id: string;
			readonly name: string;
			readonly folder: string;
			readonly calls: ListingCalls;
	  }
	| { readonly kind: "loading"; readonly id: string; readonly name: string }
	| { readonly kind: "note"; readonly id: string; readonly name: string }
	| {
			readonly kind: "failed";
			readonly id: string;
			readonly name: string;
			readonly text: string;
			/** Reads the folder again; none where that can't help (the reader kept out). */
			readonly calls: ListingCalls | undefined;
	  }
	| { readonly kind: "upload"; readonly id: string; readonly name: string; readonly upload: Upload };

/** The tree rooted at folder `root` of machine `machine` from `workspace` (see the file's head). */
export function FilesTree({
	workspace,
	machine,
	root,
	uploads,
	expanded,
	current,
	onExpanded,
	onOpen,
	onKeep,
	onUpload,
	onFiles,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly root: string;
	readonly uploads: Uploads;
	readonly expanded: readonly string[];
	/** The open file's path: the tree's current row. */
	readonly current: string | undefined;
	readonly onExpanded: (expanded: readonly string[]) => void;
	readonly onOpen: (entry: FileEntry) => void;
	readonly onKeep: (entry: FileEntry) => void;
	readonly onUpload: (folder: string) => void;
	/** Uploads files dropped on a folder into it. */
	readonly onFiles: (picked: readonly File[], folder: string) => void;
}) {
	const { t } = useMessages(messages);
	// The folder files are dragged over (`null`: none).
	const [over, setOver] = useState<string | null>(null);
	const paths = useMemo(() => shownFolders(root, expanded), [root, expanded]);
	const shown = useListings(workspace, machine, paths, false);
	const placed = uploads.uploads;
	const sending = useMemo(() => byFolder(placed), [placed]);
	const items = useMemo(() => {
		const listed = new Map(shown.map((each) => [each.path, each]));
		const names = { loading: t("loading"), more: t("more"), unreadable: (count: number) => t("unreadable", count) };
		return childrenOf(root, listed, sending, names);
	}, [root, shown, sending, t]);
	const { cancel, replace, retry: again } = uploads;
	const actions = useMemo(
		(): UploadActions => ({ onCancel: cancel, onReplace: replace, onRetry: again }),
		[cancel, replace, again],
	);
	const expand = useCallback(
		(next: string[]) => onExpanded(next.filter((path) => reached(root, path, next))),
		[root, onExpanded],
	);
	const dropped = useCallback(
		(folder: string) => (event: DragEvent) => {
			if (!hasFiles(event)) return;
			event.preventDefault();
			event.stopPropagation();
			setOver(null);
			onFiles([...event.dataTransfer.files], folder);
		},
		[onFiles],
	);
	const dragging = useCallback(
		(folder: string) => (event: DragEvent) => {
			if (!hasFiles(event)) return;
			event.preventDefault();
			event.stopPropagation();
			event.dataTransfer.dropEffect = "copy";
			setOver(folder);
		},
		[],
	);
	const drag = useCallback(
		(entry: FileEntry) => (event: DragEvent) => {
			const label = entry.kind === "directory" ? `${entry.name}/` : entry.name;
			const mention = mentionPart(FileMention, { machine, path: entry.path }, label);
			dragMentions(event.dataTransfer, { from: workspace, mentions: [mention] }, entry.path);
		},
		[workspace, machine],
	);
	// One function while nothing a row draws with changes: the tree renders only the rows whose node changed.
	const row = useCallback(
		({ node }: { readonly node: TreeNode }) => (
			<Row
				actions={actions}
				node={node}
				onDragOver={dragging}
				onDragStart={drag}
				onDrop={dropped}
				onKeep={onKeep}
				onOpen={onOpen}
				onUpload={onUpload}
				over={over}
			/>
		),
		[actions, dragging, drag, dropped, onOpen, onKeep, onUpload, over],
	);
	const rootView = shown[0]?.view;
	return (
		<section
			aria-label={t("folder")}
			className={styles.tree}
			data-files-drop=""
			data-files-drop-over={over === root ? "" : undefined}
			data-files-rows=""
			onDragLeave={(event) => {
				// Leaving the tree itself, not a row inside it.
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
			}}
			onDragOver={dragging(root)}
			onDrop={dropped(root)}
		>
			{rootView?.kind === "listed" && rootView.rows.length === 0 && rootView.unreadable === 0 ? (
				<Text className={styles.faded}>{t("empty")}</Text>
			) : null}
			<UploadStates value={uploads.states}>
				<FileTree.Root
					aria-label={root}
					currentId={current ?? null}
					expanded={expanded}
					items={items}
					onExpandedChange={expand}
				>
					{row}
				</FileTree.Root>
			</UploadStates>
		</section>
	);
}

/** How the tree's uploads stand, by id: read by each upload's card alone. */
const UploadStates = createContext<ReadonlyMap<number, UploadState>>(new Map());

/** Whether a drag carries files from the device. */
function hasFiles(event: DragEvent): boolean {
	return event.dataTransfer.types.includes("Files");
}

/** The folders the tree shows: its root, then each expanded folder below it whose folders above it are expanded. */
function shownFolders(root: string, expanded: readonly string[]): readonly string[] {
	return [root, ...expanded.filter((path) => reached(root, path, expanded))];
}

/** Whether folder `path` shows in the tree rooted at `root` with `expanded` open: below it, every folder between open. */
function reached(root: string, path: string, expanded: readonly string[]): boolean {
	const below = pathBelow(root, path);
	if (below === undefined || below.length === 0) return false;
	// Each folder between is named as the machine joins it (by the root's rules), as its listed entry is; a full folder
	// and one name always join.
	let folder = root;
	for (const name of below.slice(0, -1)) {
		folder = appendedPath(folder, name)!;
		if (!expanded.includes(folder)) return false;
	}
	return true;
}

/** The uploads under way by folder, each folder's in the order picked. */
function byFolder(uploads: readonly Upload[]): ReadonlyMap<string, readonly TreeNode[]> {
	const sending = new Map<string, TreeNode[]>();
	for (const upload of uploads) {
		const node: TreeNode = { kind: "upload", id: `upload:${upload.id}`, name: upload.name, upload };
		const shown = sending.get(upload.folder);
		if (shown === undefined) sending.set(upload.folder, [node]);
		else shown.push(node);
	}
	return sending;
}

/** The names of a folder's rows that are no entry, in the reader's language. */
type RowNames = {
	readonly loading: string;
	readonly more: string;
	readonly unreadable: (count: number) => string;
};

/** No rows. */
const NONE: readonly TreeNode[] = [];

/**
 * Folder `folder`'s rows: its uploads first, then its entries as listed (a folder with its own rows while shown, else
 * only its uploads), More while the list goes on, then how many entries can't be read; while it loads or after it
 * failed, one row saying so. `names` names the rows that are no entry.
 */
function childrenOf(
	folder: string,
	listed: ReadonlyMap<string, Shown>,
	sending: ReadonlyMap<string, readonly TreeNode[]>,
	names: RowNames,
): readonly TreeNode[] {
	const uploads = sending.get(folder) ?? NONE;
	const view = listed.get(folder)?.view;
	if (view === undefined) return uploads;
	switch (view.kind) {
		case "loading":
			return [...uploads, { kind: "loading", id: `loading:${folder}`, name: names.loading }];
		case "failed":
			return [
				...uploads,
				{ kind: "failed", id: `failed:${folder}`, name: folder, text: view.text, calls: view.calls },
			];
		case "listed": {
			const { rows, more: goesOn, unreadable, calls } = view;
			const entries: TreeNode[] = rows.map((entry) =>
				entry.kind === "directory"
					? {
							kind: "entry",
							id: entry.path,
							name: entry.name,
							entry,
							children: childrenOf(entry.path, listed, sending, names),
						}
					: { kind: "entry", id: entry.path, name: entry.name, entry },
			);
			const more: TreeNode[] = goesOn
				? [{ kind: "more", id: `more:${folder}`, name: names.more, folder, calls }]
				: [];
			const note: TreeNode[] =
				unreadable === 0 ? [] : [{ kind: "note", id: `note:${folder}`, name: names.unreadable(unreadable) }];
			return [...uploads, ...entries, ...more, ...note];
		}
	}
}

/** One row of the tree (see `TreeNode`). */
function Row({
	node,
	over,
	actions,
	onOpen,
	onKeep,
	onUpload,
	onDragStart,
	onDragOver,
	onDrop,
}: {
	readonly node: TreeNode;
	readonly over: string | null;
	readonly actions: UploadActions;
	readonly onOpen: (entry: FileEntry) => void;
	readonly onKeep: (entry: FileEntry) => void;
	readonly onUpload: (folder: string) => void;
	/** Puts the entry's mention on a drag starting from its row. */
	readonly onDragStart: (entry: FileEntry) => (event: DragEvent) => void;
	readonly onDragOver: (folder: string) => (event: DragEvent) => void;
	readonly onDrop: (folder: string) => (event: DragEvent) => void;
}) {
	switch (node.kind) {
		case "entry": {
			const { entry } = node;
			if (entry.kind !== "directory")
				return (
					<FileTree.Item
						data-files-entry={entry.name}
						draggable
						onClick={() => onOpen(entry)}
						onDoubleClick={() => onKeep(entry)}
						onDragStart={onDragStart(entry)}
					>
						<FileTree.ItemIcon>{entry.kind === "symlink" ? <LinkIcon /> : undefined}</FileTree.ItemIcon>
						<FileTree.ItemLabel>{entry.name}</FileTree.ItemLabel>
					</FileTree.Item>
				);
			return (
				<FileTree.Item
					className={styles.folderRow}
					data-files-drop-over={over === entry.path ? "" : undefined}
					data-files-entry={entry.name}
					draggable
					onDragOver={onDragOver(entry.path)}
					onDragStart={onDragStart(entry)}
					onDrop={onDrop(entry.path)}
				>
					<FileTree.ItemIcon />
					<FileTree.ItemLabel className={styles.treeName}>{entry.name}</FileTree.ItemLabel>
					<FolderMenu folder={entry.path} name={entry.name} onUpload={onUpload} />
				</FileTree.Item>
			);
		}
		case "more":
			return <MoreRow calls={node.calls} folder={node.folder} />;
		case "loading":
			return (
				<FileTree.Item aria-busy data-files-loading="">
					<FileTree.ItemIcon>
						<span />
					</FileTree.ItemIcon>
					<FileTree.ItemLabel className={styles.faded}>{node.name}</FileTree.ItemLabel>
				</FileTree.Item>
			);
		case "note":
			return (
				<FileTree.Item data-files-unreadable="">
					<FileTree.ItemIcon>
						<span />
					</FileTree.ItemIcon>
					<FileTree.ItemLabel className={styles.faded}>{node.name}</FileTree.ItemLabel>
				</FileTree.Item>
			);
		case "failed":
			return <FailedRow calls={node.calls} text={node.text} />;
		case "upload":
			return (
				<FileTree.Item className={styles.uploadRow}>
					<FileTree.ItemIcon>
						<span />
					</FileTree.ItemIcon>
					<UploadRow actions={actions} upload={node.upload} />
				</FileTree.Item>
			);
	}
}

/**
 * A folder whose listing failed: its words, and Retry where the listing can be asked again (its own calls: two folders
 * retried one after the other each ask; a Retry's refusal shows in its row).
 */
function FailedRow({ calls, text }: { readonly calls: ListingCalls | undefined; readonly text: string }) {
	const { t } = useMessages(messages);
	const action = useAction(calls);
	return (
		<FileTree.Item
			data-files-failed=""
			onClick={calls === undefined ? undefined : () => void action.run((ctx) => calls.refresh({}, ctx))}
		>
			<FileTree.ItemIcon>
				<FolderIcon />
			</FileTree.ItemIcon>
			<FileTree.ItemLabel className={styles.error} role="alert">
				{action.error ?? (calls === undefined ? text : t("failedRetry", text))}
			</FileTree.ItemLabel>
		</FileTree.Item>
	);
}

/** A folder's More: widens its list by a page (pending while the call is out). */
function MoreRow({ folder, calls }: { readonly folder: string; readonly calls: ListingCalls }) {
	const { t } = useMessages(messages);
	const action = useAction(calls);
	const { pending } = action;
	return (
		<FileTree.Item
			aria-disabled={pending || undefined}
			data-files-more={folder}
			// One page at a time: a press while one is out is busy (it would ask for the page after it too).
			onClick={() => void action.run((ctx) => calls.more({}, ctx))}
		>
			<FileTree.ItemIcon>
				<MoreHorizIcon />
			</FileTree.ItemIcon>
			<FileTree.ItemLabel className={action.error === undefined ? styles.faded : styles.error}>
				{action.error ?? t(pending ? "loading" : "more")}
			</FileTree.ItemLabel>
		</FileTree.Item>
	);
}

/** An upload's card in the tree, as its state stands now (`UploadStates`). */
function UploadRow({ upload, actions }: { readonly upload: Upload; readonly actions: UploadActions }) {
	const state = use(UploadStates).get(upload.id);
	return state === undefined ? null : <UploadCard {...actions} state={state} upload={upload} />;
}

/**
 * A folder's menu: "Upload here…" (the device's file picker, its files going into `folder`), then `children`, the
 * pane's own items (its head's: hidden entries shown or not).
 */
export function FolderMenu({
	density = "compact",
	folder,
	name,
	onUpload,
	children,
}: {
	readonly density?: IconButtonDensity;
	readonly folder: string;
	readonly name: string;
	readonly onUpload: (folder: string) => void;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("folderMenu", name)}
						className={styles.folderMenu}
						data-files-folder-menu={folder}
						density={density}
						hierarchy="tertiary"
						// A press or a key on the menu is not one on its row: the row neither expands nor takes it. The tree
						// takes only plain keys (Enter, Space, the arrows, a letter), so only those stop here: a chord goes on to
						// the page's commands (target §21, "Commands and keys").
						onClick={(event) => event.stopPropagation()}
						onKeyDown={(event) => {
							if (!event.altKey && !event.ctrlKey && !event.metaKey) event.stopPropagation();
						}}
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						<Menu.Item data-files-upload-here={folder} icon={<UploadFileIcon />} onClick={() => onUpload(folder)}>
							{t("uploadHere")}
						</Menu.Item>
						{children}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
