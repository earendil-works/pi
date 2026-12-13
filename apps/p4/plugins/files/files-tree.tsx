// The Files pane's tree on a desktop (Elanor's `FileTree`): one folder as its root, its entries a page at a time
// (`useFolders`), folders expanding in place (an expand reads that folder's first page), More a row of its own for a
// folder's next page; the open file is the tree's current row. A file or a link a tap opens (`onOpen`: the pane opens
// it where it leads); a folder a tap expands. Each folder row has a menu with "Upload here…", and takes files dropped from the
// device (it highlights while they are over it); files dropped on the tree's free space go to its root. An upload's
// card stands first under its folder (the root's first in the tree) until it landed. The tree's rows are made of the
// listings and the uploads under way, never of how an upload stands: a byte sent renders its card alone
// (`UploadStates`), not the tree.

import { FileTree, IconButton, Menu, Text } from "@earendil-works/elanor-react";
import {
	FolderIcon,
	LinkIcon,
	MoreHorizIcon,
	UploadFileIcon,
	useErrorText,
	useMessages,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { createContext, type DragEvent, use, useCallback, useEffect, useMemo, useState } from "react";
import type { FileEntry } from "./contract.ts";
import styles from "./files.module.css";
import type { Folders, Listing } from "./folders.ts";
import { messages } from "./messages.ts";
import { type UploadActions, UploadCard } from "./upload-card.tsx";
import type { Upload, UploadState, Uploads } from "./uploads.ts";

/** A row of the tree: an entry (a folder with its children), More, a folder still loading or failing, an upload. */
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
			readonly pending: boolean;
	  }
	| { readonly kind: "loading"; readonly id: string; readonly name: string }
	| {
			readonly kind: "failed";
			readonly id: string;
			readonly name: string;
			readonly folder: string;
			readonly error: unknown;
	  }
	| { readonly kind: "upload"; readonly id: string; readonly name: string; readonly upload: Upload };

/** The tree rooted at folder `root` (see the file's head). */
export function FilesTree({
	root,
	folders,
	uploads,
	expanded,
	current,
	onExpanded,
	onOpen,
	onUpload,
	onFiles,
}: {
	readonly root: string;
	readonly folders: Folders;
	readonly uploads: Uploads;
	readonly expanded: readonly string[];
	/** The open file's path: the tree's current row. */
	readonly current: string | undefined;
	readonly onExpanded: (expanded: readonly string[]) => void;
	readonly onOpen: (entry: FileEntry) => void;
	readonly onUpload: (folder: string) => void;
	/** Uploads files dropped on a folder into it. */
	readonly onFiles: (picked: readonly File[], folder: string) => void;
}) {
	const { t } = useMessages(messages);
	const { listings, open, more, reload } = folders;
	// The folder files are dragged over (`null`: none).
	const [over, setOver] = useState<string | null>(null);
	useEffect(() => open(root), [open, root]);
	const placed = uploads.uploads;
	const items = useMemo(
		() => childrenOf(root, listings, placed, t("loading"), t("more")),
		[root, listings, placed, t],
	);
	const { cancel, replace, retry } = uploads;
	const actions = useMemo(
		(): UploadActions => ({ onCancel: cancel, onReplace: replace, onRetry: retry }),
		[cancel, replace, retry],
	);
	const expand = useCallback(
		(next: string[]) => {
			// Each folder opened now reads its first page (one listed before keeps its listing).
			for (const id of next) if (!expanded.includes(id)) open(id);
			onExpanded(next);
		},
		[expanded, open, onExpanded],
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
	// One function while nothing a row draws with changes: the tree renders only the rows whose node changed.
	const row = useCallback(
		({ node }: { readonly node: TreeNode }) => (
			<Row
				actions={actions}
				node={node}
				onDragOver={dragging}
				onDrop={dropped}
				onMore={more}
				onOpen={onOpen}
				onRetry={reload}
				onUpload={onUpload}
				over={over}
			/>
		),
		[actions, dragging, dropped, more, onOpen, reload, onUpload, over],
	);
	const rootListing = listings.get(root);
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
			{rootListing?.kind === "listed" && rootListing.entries.length === 0 ? (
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

/**
 * Folder `folder`'s rows: its uploads first, then its entries as listed (a folder with its own rows, none until it is
 * listed), More while a page follows; while it loads or after it failed, one row saying so.
 */
function childrenOf(
	folder: string,
	listings: ReadonlyMap<string, Listing>,
	uploads: readonly Upload[],
	loading: string,
	moreName: string,
): readonly TreeNode[] {
	const sending: TreeNode[] = uploads
		.filter((upload) => upload.folder === folder)
		.map((upload) => ({ kind: "upload", id: `upload:${upload.id}`, name: upload.name, upload }));
	const listing = listings.get(folder);
	if (listing === undefined) return sending;
	if (listing.kind === "loading") return [...sending, { kind: "loading", id: `loading:${folder}`, name: loading }];
	if (listing.kind === "failed")
		return [...sending, { kind: "failed", id: `failed:${folder}`, name: folder, folder, error: listing.error }];
	const entries: TreeNode[] = listing.entries.map((entry) =>
		entry.kind === "directory"
			? {
					kind: "entry",
					id: entry.path,
					name: entry.name,
					entry,
					children: childrenOf(entry.path, listings, uploads, loading, moreName),
				}
			: { kind: "entry", id: entry.path, name: entry.name, entry },
	);
	const more: TreeNode[] =
		listing.next === undefined
			? []
			: [{ kind: "more", id: `more:${folder}`, name: moreName, folder, pending: listing.more }];
	return [...sending, ...entries, ...more];
}

/** One row of the tree (see `TreeNode`). */
function Row({
	node,
	over,
	actions,
	onOpen,
	onMore,
	onRetry,
	onUpload,
	onDragOver,
	onDrop,
}: {
	readonly node: TreeNode;
	readonly over: string | null;
	readonly actions: UploadActions;
	readonly onOpen: (entry: FileEntry) => void;
	readonly onMore: (folder: string) => void;
	readonly onRetry: (folder: string) => void;
	readonly onUpload: (folder: string) => void;
	readonly onDragOver: (folder: string) => (event: DragEvent) => void;
	readonly onDrop: (folder: string) => (event: DragEvent) => void;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	switch (node.kind) {
		case "entry": {
			const { entry } = node;
			if (entry.kind !== "directory")
				return (
					<FileTree.Item {...PANE_OPENS} data-files-entry={entry.name} onClick={() => onOpen(entry)}>
						<FileTree.ItemIcon>{entry.kind === "symlink" ? <LinkIcon /> : undefined}</FileTree.ItemIcon>
						<FileTree.ItemLabel>{entry.name}</FileTree.ItemLabel>
					</FileTree.Item>
				);
			return (
				<FileTree.Item
					className={styles.folderRow}
					data-files-drop-over={over === entry.path ? "" : undefined}
					data-files-entry={entry.name}
					onDragOver={onDragOver(entry.path)}
					onDrop={onDrop(entry.path)}
				>
					<FileTree.ItemIcon />
					<FileTree.ItemLabel className={styles.treeName}>{entry.name}</FileTree.ItemLabel>
					<FolderMenu folder={entry.path} name={entry.name} onUpload={onUpload} />
				</FileTree.Item>
			);
		}
		case "more":
			return (
				<FileTree.Item
					aria-disabled={node.pending || undefined}
					data-files-more={node.folder}
					onClick={() => onMore(node.folder)}
				>
					<FileTree.ItemIcon>
						<MoreHorizIcon />
					</FileTree.ItemIcon>
					<FileTree.ItemLabel className={styles.faded}>{t(node.pending ? "loading" : "more")}</FileTree.ItemLabel>
				</FileTree.Item>
			);
		case "loading":
			return (
				<FileTree.Item aria-busy data-files-loading="">
					<FileTree.ItemIcon>
						<span />
					</FileTree.ItemIcon>
					<FileTree.ItemLabel className={styles.faded}>{node.name}</FileTree.ItemLabel>
				</FileTree.Item>
			);
		case "failed":
			return (
				<FileTree.Item data-files-failed="" onClick={() => onRetry(node.folder)}>
					<FileTree.ItemIcon>
						<FolderIcon />
					</FileTree.ItemIcon>
					<FileTree.ItemLabel className={styles.error} role="alert">
						{t("failedRetry", errorText(node.error))}
					</FileTree.ItemLabel>
				</FileTree.Item>
			);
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

/** An upload's card in the tree, as its state stands now (`UploadStates`). */
function UploadRow({ upload, actions }: { readonly upload: Upload; readonly actions: UploadActions }) {
	const state = use(UploadStates).get(upload.id);
	return state === undefined ? null : <UploadCard {...actions} state={state} upload={upload} />;
}

/** A folder's menu: "Upload here…" (the device's file picker, its files going into `folder`). */
export function FolderMenu({
	folder,
	name,
	onUpload,
}: {
	readonly folder: string;
	readonly name: string;
	readonly onUpload: (folder: string) => void;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("folderMenu", name)}
						className={styles.folderMenu}
						data-files-folder-menu={folder}
						density="compact"
						hierarchy="tertiary"
						// A press or a key on the menu is not one on its row: the row neither expands nor takes it.
						onClick={(event) => event.stopPropagation()}
						onKeyDown={(event) => event.stopPropagation()}
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup>
						<Menu.Item data-files-upload-here={folder} onClick={() => onUpload(folder)}>
							<UploadFileIcon />
							{t("uploadHere")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
