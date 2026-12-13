// The session's terminal screens as the Terminals pane's parts read them, each part only what it shows. The screens
// come as one value (`Terminals.screens`: every running terminal's, new at each change of any), which the pane's
// holder reads (its hold's first answer carries it) and gives the parts by context (`PaneScreensProvider`), beside
// the pane's memory of them (`ScreensMemory`): React carries a context's new value to its readers in the holder's own
// render, past the pane, which doesn't render on it, so a screen update is one commit. Each reader is a small component
// that picks its answer (`useTitles`, `useUnseen`, `useReachable`: the same object while it is unchanged) and hands it
// to the memo part that draws it, which renders only when its answer changed. The memory keeps the titles seen (by
// terminal, kept once seen, so an ended terminal keeps the name it had) and what the person saw (`unseen.ts`).

import { createContext, createElement, type ReactNode, useContext, useLayoutEffect, useMemo, useState } from "react";
import type { TerminalId } from "./contract.ts";
import type { TerminalRow, TerminalScreen } from "./own.ts";
import { type Looked, noteLooked, unseenOf } from "./unseen.ts";

/** No terminal: the answer while none is unseen. */
const NO_TERMINALS: ReadonlySet<TerminalId> = new Set();

/** The pane's memory of its screens (see the file's head): one per pane. */
export class ScreensMemory {
	#titles: ReadonlyMap<TerminalId, string> = new Map();
	#titlesOf: readonly TerminalScreen[] | undefined;
	/** What the person saw: read by `unseen`, written by `note` (`unseen.ts`). */
	readonly #looked = new Map<TerminalId, Looked>();
	#unseen: ReadonlySet<TerminalId> = NO_TERMINALS;

	/** Each terminal's title, by terminal, `screens` added: the same map while no title changed. */
	titles(screens: readonly TerminalScreen[]): ReadonlyMap<TerminalId, string> {
		if (screens !== this.#titlesOf) {
			this.#titles = titlesOf(this.#titles, screens);
			this.#titlesOf = screens;
		}
		return this.#titles;
	}

	/**
	 * The terminals of `rows` but `shown` changed since the person last looked, at `now`: the same set while it holds
	 * the same terminals.
	 */
	unseen(
		rows: readonly TerminalRow[],
		screens: readonly TerminalScreen[],
		shown: TerminalId | undefined,
		now: number,
	): ReadonlySet<TerminalId> {
		this.#unseen = sameSet(this.#unseen, unseenOf(rows, screens, shown, this.#looked, now));
		return this.#unseen;
	}

	/** Notes what the person has seen at `now` (`noteLooked`). */
	note(rows: readonly TerminalRow[], screens: readonly TerminalScreen[], shown: TerminalId | undefined, now: number) {
		noteLooked(this.#looked, rows, screens, shown, now);
	}
}

/** `before` with the titles `screens` set added or changed (an empty one is none): `before` itself when none changed. */
function titlesOf(
	before: ReadonlyMap<TerminalId, string>,
	screens: readonly TerminalScreen[],
): ReadonlyMap<TerminalId, string> {
	let titles: Map<TerminalId, string> | undefined;
	for (const { terminal, title } of screens) {
		if (title === "" || before.get(terminal) === title) continue;
		titles ??= new Map(before);
		titles.set(terminal, title);
	}
	return titles ?? before;
}

/** `before` when `now` holds the same terminals, else `now`. */
function sameSet(before: ReadonlySet<TerminalId>, now: ReadonlySet<TerminalId>): ReadonlySet<TerminalId> {
	if (before.size !== now.size) return now;
	for (const terminal of now) if (!before.has(terminal)) return now;
	return before;
}

/** What the parts read: the screens now and the pane's memory of them. */
type PaneScreens = { readonly screens: readonly TerminalScreen[]; readonly memory: ScreensMemory };

/** The screens the holder gives; outside a pane (no part is drawn there), none, with a memory of its own. */
const PaneScreensContext = createContext<PaneScreens>({ screens: [], memory: new ScreensMemory() });

/** Gives the parts below `screens` (its hold's read value) and the pane's memory, one for the holder's life. */
export function PaneScreensProvider({
	screens,
	children,
}: {
	readonly screens: readonly TerminalScreen[];
	readonly children: ReactNode;
}) {
	const [memory] = useState(newMemory);
	const value = useMemo(() => ({ screens, memory }), [screens, memory]);
	return createElement(PaneScreensContext.Provider, { value }, children);
}

/** A pane's memory, empty. */
function newMemory(): ScreensMemory {
	return new ScreensMemory();
}

/** Each terminal's title (see `ScreensMemory.titles`). */
export function useTitles(): ReadonlyMap<TerminalId, string> {
	const { screens, memory } = useContext(PaneScreensContext);
	return memory.titles(screens);
}

/**
 * The terminals of `rows` but `shown` changed since the person last looked (see `ScreensMemory.unseen`); what the
 * person saw noted once the commit is in. One reader per pane: the list on a desktop, the switcher on a phone.
 */
export function useUnseen(rows: readonly TerminalRow[], shown: TerminalId | undefined): ReadonlySet<TerminalId> {
	const { screens, memory } = useContext(PaneScreensContext);
	useLayoutEffect(() => memory.note(rows, screens, shown, performance.now()), [memory, rows, screens, shown]);
	return memory.unseen(rows, screens, shown, performance.now());
}

/** Whether `terminal`'s machine answers (`true` without its screen: nothing says it doesn't). */
export function useReachable(terminal: TerminalId): boolean {
	const { screens } = useContext(PaneScreensContext);
	return screens.find((screen) => screen.terminal === terminal)?.reachable ?? true;
}
