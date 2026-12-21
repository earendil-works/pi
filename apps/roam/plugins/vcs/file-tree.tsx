// The Changes pane's file list (`FileTree`): the range's changed files as a tree (`tree-model.ts`), a row per folder,
// new folder and file, indented by depth. A folder opens and closes (open at first); a new folder of many files starts
// closed and asks for its contents when it opens (`files` with `folder`), drawn the same way inside it. A file's row
// shows how it changed, its comments and its lines, and picks it: the pane shows its diff (`onPick`).

import { Text, Tooltip } from "@earendil-works/elanor-react";
import { ChevronRightIcon, ErrorLine, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, memo, useMemo, useState } from "react";
import type { Thread } from "./anchors.ts";
import type { Review } from "./comments.tsx";
import type { ChangedFile, ChangedFiles } from "./contract.ts";
import { type SectionPlace, StatusLetter } from "./file-section.tsx";
import { type Loaded, useLoad } from "./load.ts";
import { messages, treeLineCount } from "./messages.ts";
import { type TreeNode, treeOf } from "./tree-model.ts";
import styles from "./vcs.module.css";

/** What every row of a tree shares: where it reads, the reader's choices, and what a pick does. */
export type TreeShared = {
	readonly place: SectionPlace;
	readonly branch: ReadonlyMap<string, Loaded<ChangedFiles>>;
	readonly stale: boolean;
	readonly review: Review;
	readonly byFile: ReadonlyMap<string, readonly Thread[]>;
	readonly viewed: ReadonlySet<string>;
	/** The file whose diff shows alone or was jumped to last. */
	readonly picked: string | undefined;
	/** The folders the reader opened or closed, by path; the rest follow their kind's default. */
	readonly folders: ReadonlyMap<string, boolean>;
	readonly onFolder: (path: string, open: boolean) => void;
	/** Picks `file`; `listed`: its diff is among the pane's (not inside a new folder). */
	readonly onPick: (file: ChangedFile, listed: boolean) => void;
};

/** Nodes `nodes` as rows at `depth`; `listed`: their files' diffs are among the pane's. */
export function FileTree({
	nodes,
	depth,
	listed,
	shared,
}: {
	readonly nodes: readonly TreeNode[];
	readonly depth: number;
	readonly listed: boolean;
	readonly shared: TreeShared;
}) {
	const rows = (
		<ul className={styles.tree}>
			{nodes.map((node) => (
				<li key={node.path}>
					{node.kind === "file" ? (
						<FileRow
							depth={depth}
							listed={listed}
							node={node}
							onPick={shared.stale ? undefined : shared.onPick}
							picked={shared.picked === node.path}
							threads={shared.byFile.get(node.path)}
							viewed={shared.viewed.has(node.path)}
						/>
					) : (
						<FolderRow depth={depth} listed={listed} node={node} shared={shared} />
					)}
				</li>
			))}
		</ul>
	);
	// One popup for the whole tree, including folders opened later.
	if (depth > 0) return rows;
	return (
		<Tooltip.Root<string>>
			{({ payload }) => (
				<>
					{rows}
					{payload === undefined ? null : (
						<Tooltip.Portal>
							<Tooltip.Positioner>
								<Tooltip.Popup>{payload}</Tooltip.Popup>
							</Tooltip.Positioner>
						</Tooltip.Portal>
					)}
				</>
			)}
		</Tooltip.Root>
	);
}

function indentStyle(depth: number): CSSProperties & { readonly "--vcs-depth": number } {
	return { "--vcs-depth": depth };
}

/** A file takes just its own state: picking a file shouldn't rerender thousands of other triggers. */
const FileRow = memo(function FileRow({
	node,
	depth,
	listed,
	onPick,
	picked,
	threads,
	viewed,
}: {
	readonly node: Extract<TreeNode, { kind: "file" }>;
	readonly depth: number;
	readonly listed: boolean;
	readonly onPick: TreeShared["onPick"] | undefined;
	readonly picked: boolean;
	readonly threads: readonly Thread[] | undefined;
	readonly viewed: boolean;
}) {
	const { t } = useMessages(messages);
	const { file } = node;
	const comments = threads?.reduce((sum, thread) => sum + 1 + thread.replies.length, 0) ?? 0;
	const { additions, deletions } = file;
	const detail =
		additions >= 1_000 || deletions >= 1_000
			? [additions > 0 && t("addedLines", additions), deletions > 0 && t("removedLines", deletions)]
					.filter(Boolean)
					.join(" · ")
			: undefined;
	// Keep the same button through refreshes. Only the hint is disabled for exact counts.
	return (
		<Tooltip.Trigger
			aria-current={picked || undefined}
			aria-description={detail}
			className={styles.treeRow}
			data-vcs-tree-file={file.path}
			data-viewed={viewed || undefined}
			disabled={detail === undefined}
			onClick={() => onPick?.(file, listed)}
			payload={detail}
			style={indentStyle(depth)}
			type="button"
		>
			{/* As wide as a folder's chevron: a file's status stands under its folder's name. */}
			<span aria-hidden="true" className={styles.treeChevron} />
			<StatusLetter status={file.status} />
			<span className={styles.treeName}>{node.name}</span>
			{comments > 0 ? <span className={styles.commentCount}>{comments}</span> : null}
			<span aria-hidden={detail !== undefined} className={styles.counts}>
				{additions > 0 ? <span className={styles.added}>{`+${treeLineCount(t, additions)}`}</span> : null}
				{deletions > 0 ? <span className={styles.removed}>{`−${treeLineCount(t, deletions)}`}</span> : null}
			</span>
		</Tooltip.Trigger>
	);
});

/** A folder's row and its contents while open. */
const FolderRow = memo(function FolderRow({
	node,
	depth,
	listed,
	shared,
}: {
	readonly node: Exclude<TreeNode, { kind: "file" }>;
	readonly depth: number;
	readonly listed: boolean;
	readonly shared: TreeShared;
}) {
	const { t } = useMessages(messages);
	const open = shared.folders.get(node.path) ?? node.kind === "folder";
	return (
		<>
			<button
				aria-expanded={open}
				className={styles.treeRow}
				data-vcs-tree-folder={node.path}
				onClick={() => !shared.stale && shared.onFolder(node.path, !open)}
				style={indentStyle(depth)}
				type="button"
			>
				<span aria-hidden="true" className={styles.treeChevron}>
					{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				</span>
				{node.kind === "new" ? <StatusLetter status="added" /> : null}
				<span className={styles.treeName}>{`${node.name}/`}</span>
				<span className={styles.treeCount}>{t("fileCount", node.files)}</span>
			</button>
			{open && node.kind === "folder" ? (
				<FileTree depth={depth + 1} listed={listed} nodes={node.children} shared={shared} />
			) : null}
			{open && node.kind === "new" ? <NewFolderRows depth={depth + 1} path={node.path} shared={shared} /> : null}
		</>
	);
});

/** An opened new folder's rows, once its contents came: its files' diffs are not among the pane's. */
function NewFolderRows({
	path,
	depth,
	shared,
}: {
	readonly path: string;
	readonly depth: number;
	readonly shared: TreeShared;
}) {
	const { t } = useMessages(messages);
	const { place, branch, review, stale } = shared;
	// Reuse a refresh's failure only in a folder that was already open. Reopening retries.
	const [openedAt] = useState(place);
	const known = branch.get(path);
	const failed = known?.kind === "failed" && place !== openedAt;
	// Feed even a preloaded answer through useLoad, so it remains visible while the next
	// refresh loads this folder independently (the reader may have picked a different file).
	const changed = useLoad(
		place,
		({ at, range }, ctx) =>
			known?.kind === "ready" ? Promise.resolve(known.value) : review.files({ at, range, folder: path }, ctx),
		!stale && !failed,
	);
	const value = changed.kind === "ready" ? changed.value : undefined;
	const nodes = useMemo(() => (value === undefined ? [] : treeOf(value, path)), [value, path]);
	const waiting = !stale && changed.kind === "ready" && changed.stale;
	const children = useMemo(() => (waiting ? { ...shared, stale: true } : shared), [shared, waiting]);
	if (failed) return <ErrorLine text={known.error} />;
	if (changed.kind === "failed") return <ErrorLine text={changed.error} />;
	if (value === undefined)
		return (
			<Text className={styles.treeNote} style={indentStyle(depth)}>
				{t("loading")}
			</Text>
		);
	return (
		<div aria-disabled={waiting || undefined} data-stale={waiting || undefined}>
			<FileTree depth={depth} listed={false} nodes={nodes} shared={children} />
			{value.cut ? (
				<Text className={styles.treeNote} style={indentStyle(depth)}>
					{t("filesCut")}
				</Text>
			) : null}
		</div>
	);
}
