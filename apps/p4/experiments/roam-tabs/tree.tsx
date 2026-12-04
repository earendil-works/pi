// The workspaces and sessions below Pi, as the rail, Reopen and `@` need them: one `Workspace` hold per workspace
// (its `children` followed), each walker rendering the walkers of the workspaces below it and publishing its node into
// one map. Every level is walked, inert ones too (the way to where the reader is present); sessions are leaves. Held by
// the app's frame for its whole life (and by a composer's `@` while it is open), so the rail only renders from it.

import { type ChildRow, SessionWorkspace } from "@earendil-works/p4/v1";
import { useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";

/** A workspace in the tree: its name and path (Pi down to it), its workspaces and its sessions below. */
export type TreeNode = {
	readonly id: string;
	readonly name: string;
	/** The workspace above (`undefined`: Pi). */
	readonly parent: string | undefined;
	/** Every workspace id from Pi down to this one. */
	readonly path: readonly string[];
	/** On the reader's way to where they are present, not present itself: its name only, nothing to start there. */
	readonly inert: boolean;
	readonly workspaces: readonly string[];
	readonly sessions: readonly ChildRow[];
};

/** The tree below Pi, by workspace id, and Pi's id (`""` until known); a workspace not walked yet is missing. */
export type Tree = { readonly pi: string; readonly nodes: ReadonlyMap<string, TreeNode> };

/** The tree, live; render `walker` once for it to be filled. */
export function useTree(): { readonly tree: Tree; readonly walker: ReactNode } {
	const [nodes, setNodes] = useState<ReadonlyMap<string, TreeNode>>(new Map());
	const publish = useCallback((id: string, node: TreeNode | undefined) => {
		setNodes((now) => {
			if (node === undefined) {
				if (!now.has(id)) return now;
				const next = new Map(now);
				next.delete(id);
				return next;
			}
			const before = now.get(id);
			return before !== undefined && sameNode(before, node) ? now : new Map(now).set(id, node);
		});
	}, []);
	const root = useWorkspace(undefined, CHILDREN);
	const info = useWatch(root.kind === "ready" ? root.ref.info : undefined);
	const pi = info?.id ?? "";
	const tree = useMemo(() => ({ pi, nodes }), [pi, nodes]);
	const walker = pi === "" ? null : <Walker above={ROOT} id={pi} name={info?.name ?? ""} publish={publish} />;
	return { tree, walker };
}

/** What a walked level's hold follows: its children, whole and live. */
const CHILDREN = { follow: ["children"] } as const;

/** Above Pi: nothing. */
const ROOT: readonly string[] = [];

/** Whether two reports of one workspace say the same: compared field by field, rows by identity (the server keeps them). */
function sameNode(a: TreeNode, b: TreeNode): boolean {
	return (
		a.name === b.name &&
		a.inert === b.inert &&
		a.path.length === b.path.length &&
		a.workspaces.length === b.workspaces.length &&
		a.workspaces.every((id, at) => b.workspaces[at] === id) &&
		a.sessions.length === b.sessions.length &&
		a.sessions.every((row, at) => b.sessions[at] === row)
	);
}

/** Holds workspace `id` (below `above`), publishes its node and walks the workspaces below it. */
const Walker = memo(function Walker(props: {
	readonly id: string;
	readonly name: string;
	readonly above: readonly string[];
	readonly publish: (id: string, node: TreeNode | undefined) => void;
}) {
	const { id, name, above, publish } = props;
	const hold = useWorkspace(id, CHILDREN);
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	const info = useWatch(ref?.info);
	const rows = useWatch(ref?.children)?.rows;
	const path = useMemo(() => [...above, id], [above, id]);
	const workspaces = useMemo(() => rows?.filter((row) => row.kind !== SessionWorkspace.name), [rows]);
	useEffect(() => {
		if (rows === undefined || workspaces === undefined) return;
		publish(id, {
			id,
			name: info?.name ?? name,
			parent: above.at(-1),
			path,
			inert: info?.present === false,
			workspaces: workspaces.map((row) => row.id),
			sessions: rows.filter((row) => row.kind === SessionWorkspace.name),
		});
	}, [id, name, info, above, path, rows, workspaces, publish]);
	useEffect(() => () => publish(id, undefined), [id, publish]);
	return workspaces?.map((row) => <Walker above={path} id={row.id} key={row.id} name={row.name} publish={publish} />);
});

/** The names of the workspaces from Pi down to `id`, joined with ` › `. */
export function placeOf(tree: Tree, id: string): string {
	const node = tree.nodes.get(id);
	if (node === undefined) return "";
	return node.path.map((at) => tree.nodes.get(at)?.name ?? "").join(" › ");
}

/** Every session of the tree with the workspace it is in. */
export function sessionsOf(tree: Tree): readonly { readonly row: ChildRow; readonly node: TreeNode }[] {
	return [...tree.nodes.values()].flatMap((node) => node.sessions.map((row) => ({ row, node })));
}
