// The session's terminal screens as the Terminals pane's parts read them, each part only what it shows. The screens
// come as one list (`Terminals.screens`: every held terminal's, an ended one's with the title it had last, until its
// row goes), which the pane's holder reads (its hold's first answer carries it) and gives the parts by context
// (`PaneScreensProvider`), beside the titles and the pane's memory of what the person saw: React carries a context's
// new value to its readers in the holder's own render, past the pane, which doesn't render on it, so a screen update is
// one commit. Each reader is a small component that picks its answer (`useTitles`, `useUnseen`, `useReachable`: the
// same object while it is unchanged) and hands it to the memo part that draws it, which renders only when its answer
// changed. Render writes nothing shared: the titles are the screens' (one map while they are the same, kept as the
// holder's state), and what the person saw (`unseen.ts`) is written once a commit is in, at the time sampled once for
// that update.

import { createContext, createElement, type ReactNode, useContext, useLayoutEffect, useMemo, useState } from "react";
import type { TerminalId } from "./contract.ts";
import type { TerminalRow, TerminalScreen } from "./own.ts";
import { type Looked, noteLooked, unseenOf } from "./unseen.ts";

/** No terminal: the answer while none is unseen. */
const NO_TERMINALS: ReadonlySet<TerminalId> = new Set();

/** No title seen. */
const NO_TITLES: ReadonlyMap<TerminalId, string> = new Map();

/** The titles `screens` set (an empty one is none), by terminal: `before` itself when they are the same. */
function titlesOf(
	before: ReadonlyMap<TerminalId, string>,
	screens: readonly TerminalScreen[],
): ReadonlyMap<TerminalId, string> {
	const titles = new Map<TerminalId, string>();
	let changed = false;
	for (const { terminal, title } of screens) {
		if (title === "") continue;
		titles.set(terminal, title);
		if (before.get(terminal) !== title) changed = true;
	}
	return changed || titles.size !== before.size ? titles : before;
}

/** `before` when `now` holds the same terminals, else `now`. */
function sameSet(before: ReadonlySet<TerminalId>, now: ReadonlySet<TerminalId>): ReadonlySet<TerminalId> {
	if (before.size !== now.size) return now;
	for (const terminal of now) if (!before.has(terminal)) return now;
	return before;
}

/**
 * What the parts read: the screens now, the titles seen, and what the person saw of each terminal (written only once
 * a commit is in, `useUnseen`).
 */
type PaneScreens = {
	readonly screens: readonly TerminalScreen[];
	readonly titles: ReadonlyMap<TerminalId, string>;
	readonly looked: Map<TerminalId, Looked>;
};

/** The screens the holder gives; outside a pane (no part is drawn there), none. */
const PaneScreensContext = createContext<PaneScreens>({ screens: [], titles: NO_TITLES, looked: new Map() });

/**
 * Gives the parts below `screens` (its hold's read rows) with their titles, and the pane's memory of what the person
 * saw, one for the holder's life.
 */
export function PaneScreensProvider({
	screens,
	children,
}: {
	readonly screens: readonly TerminalScreen[];
	readonly children: ReactNode;
}) {
	const [looked] = useState(newLooked);
	// The titles of the last render that changed them, so a screen update that changes no title keeps the map (React's
	// state set in render: an abandoned render's is dropped).
	const [kept, setKept] = useState(NO_TITLES);
	const titles = useMemo(() => titlesOf(kept, screens), [kept, screens]);
	if (titles !== kept) setKept(titles);
	const value = useMemo(() => ({ screens, titles, looked }), [screens, titles, looked]);
	return createElement(PaneScreensContext.Provider, { value }, children);
}

/** A pane's memory of what the person saw, empty. */
function newLooked(): Map<TerminalId, Looked> {
	return new Map();
}

/** Each held terminal's title, by terminal (an ended one's last; none: no title set). */
export function useTitles(): ReadonlyMap<TerminalId, string> {
	return useContext(PaneScreensContext).titles;
}

/**
 * The terminals of `rows` but `shown` changed since the person last looked (`unseenOf`): the same set while it holds
 * the same terminals; what the person saw noted once the commit is in (`noteLooked`), both at one time sampled for the
 * update. One reader per pane: the list on a desktop, the switcher on a phone.
 */
export function useUnseen(rows: readonly TerminalRow[], shown: TerminalId | undefined): ReadonlySet<TerminalId> {
	const { screens, looked } = useContext(PaneScreensContext);
	// The update's time, once for what it renders and what its commit notes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: sampled once per update of what is noted, by design.
	const now = useMemo(() => performance.now(), [rows, screens, shown]);
	useLayoutEffect(() => noteLooked(looked, rows, screens, shown, now), [looked, rows, screens, shown, now]);
	const [last, setLast] = useState(NO_TERMINALS);
	const unseen = sameSet(last, unseenOf(rows, screens, shown, looked, now));
	if (unseen !== last) setLast(unseen);
	return unseen;
}

/** Whether `terminal`'s machine answers (`true` without its screen: nothing says it doesn't). */
export function useReachable(terminal: TerminalId): boolean {
	const { screens } = useContext(PaneScreensContext);
	return screens.find((screen) => screen.terminal === terminal)?.reachable ?? true;
}
