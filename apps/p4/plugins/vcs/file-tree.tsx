// The Changes pane's file list (`FileTree`): the range's changed files as a tree (`tree-model.ts`), a row per folder,
// new folder and file, indented by depth. A folder opens and closes (open at first); a new folder of many files starts
// closed and asks for its contents when it opens (`files` with `folder`), drawn the same way inside it. A file's row
// shows how it changed, its comments and its lines, and picks it: the pane shows its diff (`onPick`).

import { Text } from "@earendil-works/elanor-react";
import { ChevronRightIcon, ErrorLine, ExpandMoreIcon, useMessages } from "@earendil-works/p4/v1/web";
import { type CSSProperties, memo, useMemo } from "react";
import type { Thread } from "./anchors.ts";
import type { Review } from "./comments.tsx";
import type { ChangedFile } from "./contract.ts";
import { type SectionPlace, StatusLetter } from "./file-section.tsx";
import { useLoad } from "./load.ts";
import { messages } from "./messages.ts";
import { type TreeNode, treeOf } from "./tree-model.ts";
import styles from "./vcs.module.css";

/** What every row of a tree shares: where it reads, the reader's choices, and what a pick does. */
export type TreeShared = {
	readonly place: SectionPlace;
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
	return (
		<ul className={styles.tree}>
			{nodes.map((node) => (
				<li key={node.path}>
					<NodeRow depth={depth} listed={listed} node={node} shared={shared} />
				</li>
			))}
		</ul>
	);
}

/** One node's row, and a folder's rows under it while it is open. */
const NodeRow = memo(function NodeRow({
	node,
	depth,
	listed,
	shared,
}: {
	readonly node: TreeNode;
	readonly depth: number;
	readonly listed: boolean;
	readonly shared: TreeShared;
}) {
	const { t } = useMessages(messages);
	const indent = { "--vcs-depth": depth } as CSSProperties;
	if (node.kind === "file") {
		const { file } = node;
		const comments = (shared.byFile.get(file.path) ?? NO_THREADS).reduce(
			(sum, thread) => sum + 1 + thread.replies.length,
			0,
		);
		return (
			<button
				aria-current={shared.picked === file.path || undefined}
				className={styles.treeRow}
				data-vcs-tree-file={file.path}
				data-viewed={shared.viewed.has(file.path) || undefined}
				onClick={() => shared.onPick(file, listed)}
				style={indent}
				type="button"
			>
				{/* As wide as a folder's chevron: a file's status stands under its folder's name. */}
				<span aria-hidden="true" className={styles.treeChevron} />
				<StatusLetter status={file.status} />
				<span className={styles.treeName}>{node.name}</span>
				{comments > 0 ? <span className={styles.commentCount}>{comments}</span> : null}
				<span className={styles.counts}>
					{file.additions > 0 ? <span className={styles.added}>{`+${file.additions}`}</span> : null}
					{file.deletions > 0 ? <span className={styles.removed}>{`−${file.deletions}`}</span> : null}
				</span>
			</button>
		);
	}
	const open = shared.folders.get(node.path) ?? node.kind === "folder";
	return (
		<>
			<button
				aria-expanded={open}
				className={styles.treeRow}
				data-vcs-tree-folder={node.path}
				onClick={() => shared.onFolder(node.path, !open)}
				style={indent}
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

const NO_THREADS: readonly Thread[] = [];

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
	const { at, range, generation } = shared.place;
	const changed = useLoad(`${generation}\n${range.from}\n${range.to}\n${path}`, (ctx) =>
		shared.review.files({ at, range, folder: path }, ctx),
	);
	const value = changed.kind === "ready" ? changed.value : undefined;
	const nodes = useMemo(() => (value === undefined ? [] : treeOf(value, path)), [value, path]);
	const indent = { "--vcs-depth": depth } as CSSProperties;
	switch (changed.kind) {
		case "loading":
			return (
				<Text className={styles.treeNote} style={indent}>
					{t("loading")}
				</Text>
			);
		case "failed":
			return <ErrorLine text={changed.error} />;
		case "ready":
			return (
				<>
					<FileTree depth={depth} listed={false} nodes={nodes} shared={shared} />
					{changed.value.cut ? (
						<Text className={styles.treeNote} style={indent}>
							{t("filesCut")}
						</Text>
					) : null}
				</>
			);
	}
}
