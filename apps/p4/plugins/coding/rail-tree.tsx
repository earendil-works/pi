// The rail's data, held by the app's frame for the app's whole life: the active sessions, Coding's `children` and,
// below it, every level row's workspace (its `makes`, for "+"), with that level's `children` followed while it is
// expanded; and which levels are expanded (page state: a level on the address's path opens when the path first reaches
// it, then only the person's folds and expansions decide). The rail, on the desktop's sidebar or in the phone's
// drawer, only renders from it (`useRailTree`), so closing and reopening the drawer sends nothing. Holders are
// components that render nothing but nested holders, one per level row, each publishing what it holds into the
// frame's map.

import type { ChildRow, Makes, PathRow, SelectionRow } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1";
import { type PagedHold, type Target, useSelection, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { createContext, memo, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ActiveSessions } from "./views.ts";

/** One held level: its `makes`, and its `children` while expanded. */
export type Level = {
	readonly makes: Makes | undefined;
	readonly children: readonly ChildRow[] | undefined;
};

/**
 * What the rail renders from: the active sessions (the app's Selection), the levels held, by id; the root's path ids;
 * expansion; the selected row.
 */
export type RailTree = {
	readonly active: PagedHold<SelectionRow>;
	readonly levels: ReadonlyMap<string, Level>;
	readonly root: string;
	readonly rootIds: readonly string[];
	readonly expanded: (id: string) => boolean;
	readonly toggle: (id: string, open: boolean) => void;
	readonly selected: string | undefined;
};

/** The frame's rail data (see the file's head). */
const RailTreeContext = createContext<RailTree | undefined>(undefined);

/** The rail data of the app's frame around the caller. */
export function useRailTree(): RailTree {
	// The rail renders only inside the app's frame, which provides it.
	return useContext(RailTreeContext)!;
}

/** The screen the app's frame keeps its paged lists under. */
const APP_SCREEN = "coding.app";

/** Holds the rail's data for the app rooted at `rootPath`'s last row, and provides it to `children`. */
export function RailTreeProvider({
	rootPath,
	path,
	focus,
	children,
}: {
	readonly rootPath: readonly PathRow[];
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly children: ReactNode;
}) {
	const [levels, setLevels] = useState<ReadonlyMap<string, Level>>(new Map());
	const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(
		() => new Map(path.map((row) => [row.workspace, true])),
	);
	const root = rootPath.at(-1)!.workspace;
	const rootIds = useMemo(() => rootPath.map((row) => row.workspace), [rootPath]);
	// A level on the address's path opens the first time the path reaches it; from then on only the person's folds and
	// expansions decide (leaving the path folds nothing). Set while rendering, so the first frame already shows it.
	const unseen = path.filter((row) => !opened.has(row.workspace));
	if (unseen.length > 0) setOpened(new Map([...opened, ...unseen.map((row) => [row.workspace, true] as const)]));
	const expanded = useCallback((id: string) => opened.get(id) === true, [opened]);
	const toggle = useCallback((id: string, open: boolean) => setOpened((before) => new Map(before).set(id, open)), []);
	const publish = useCallback(
		(id: string, level: Level | undefined) =>
			setLevels((before) => {
				const next = new Map(before);
				if (level === undefined) next.delete(id);
				else next.set(id, level);
				return next;
			}),
		[],
	);
	// The app's own screen, not the history entry's: one list for the app's whole life, across its navigations.
	const active = useSelection(ActiveSessions, { under: root, screen: APP_SCREEN });
	const selected = focus?.kind === "workspace" ? focus.workspace : undefined;
	const tree = useMemo<RailTree>(
		() => ({ active, levels, root, rootIds, expanded, toggle, selected }),
		[active, levels, root, rootIds, expanded, toggle, selected],
	);
	return (
		<RailTreeContext.Provider value={tree}>
			<LevelHolder expanded={expanded} id={root} open publish={publish} />
			{children}
		</RailTreeContext.Provider>
	);
}

/** What an open level's hold follows: its children, whole and live. */
const CHILDREN = { follow: ["children"] } as const;

/** What a folded level's hold follows: nothing (its `info` and `makes` always come). */
const NO_FOLLOW = {} as const;

/**
 * Holds level `id` (its `children` followed while `open`), publishes it, and holds each of its level rows below: an
 * inert one always open (its children are the way to the reader's presence), a present one while expanded.
 */
const LevelHolder = memo(function LevelHolder({
	id,
	open,
	expanded,
	publish,
}: {
	readonly id: string;
	readonly open: boolean;
	readonly expanded: (id: string) => boolean;
	readonly publish: (id: string, level: Level | undefined) => void;
}) {
	// An open level's hold names `children` (its first answer carries them); a folded one follows none until opened. A
	// level once opened keeps following them while the frame holds it, so it reopens at once.
	const hold = useWorkspace(id, open ? CHILDREN : NO_FOLLOW);
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	const makes = useWatch(ref?.makes);
	const listed = useWatch(open ? ref?.children : undefined);
	const children = listed?.rows;
	useEffect(() => publish(id, { makes, children }), [id, makes, children, publish]);
	useEffect(() => () => publish(id, undefined), [id, publish]);
	return children
		?.filter((row) => row.kind !== SessionWorkspace.name)
		.map((row) => (
			<LevelHolder
				expanded={expanded}
				id={row.workspace}
				key={row.workspace}
				open={row.presence.kind === "inert" || expanded(row.workspace)}
				publish={publish}
			/>
		));
});
