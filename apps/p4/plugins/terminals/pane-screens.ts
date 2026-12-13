// The session's terminal screens as the Terminals pane's parts read them, each part only what it shows: a screen update
// renders only the parts whose answer changed, never the pane. The screens come as one value (`Terminals.screens`: every
// running terminal's, new at each change of any): the pane's holder reads them (its hold's first answer carries them)
// and tells each value to `PaneScreens` (`usePaneScreens`), rendering nothing else; the pane doesn't render on them.
// `PaneScreens` keeps what the parts read, each answer the same object while it is unchanged: the titles seen (by
// terminal, kept once seen, so an ended terminal keeps the name it had), the terminals changed since the person last
// looked (`unseen.ts`), and whether a terminal's machine answers. The pane tells it its rows and the shown terminal
// (`useShownScreens`); the parts subscribe through `useTitles`, `useUnseen` and `useReachable`.

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { TerminalId } from "./contract.ts";
import type { TerminalRow, TerminalScreen } from "./own.ts";
import { type Looked, noteLooked, unseenOf } from "./unseen.ts";

/** No screen: before the holder told the first value. */
const NO_SCREENS: readonly TerminalScreen[] = [];

/** No terminal: the answer while none is unseen. */
const NO_TERMINALS: ReadonlySet<TerminalId> = new Set();

/** What the parts read of the screens (see the file's head). */
export class PaneScreens {
	#screens: readonly TerminalScreen[] = NO_SCREENS;
	#rows: readonly TerminalRow[] = [];
	#shown: TerminalId | undefined;
	/** The pane's memory of what the person saw: read and written only here (`unseen.ts`). */
	readonly #looked = new Map<TerminalId, Looked>();
	#unseen: ReadonlySet<TerminalId> = NO_TERMINALS;
	#titles: ReadonlyMap<TerminalId, string> = new Map();
	readonly #listeners = new Set<() => void>();

	/** The screens are `screens` now (the holder's read value): the parts' answers follow. */
	tell(screens: readonly TerminalScreen[]): void {
		if (screens === this.#screens) return;
		this.#screens = screens;
		this.#changed();
	}

	/** The pane shows `rows`, `shown` among them: the parts' answers follow. */
	show(rows: readonly TerminalRow[], shown: TerminalId | undefined): void {
		if (rows === this.#rows && shown === this.#shown) return;
		this.#rows = rows;
		this.#shown = shown;
		this.#changed();
	}

	/** Each terminal's title, by terminal: the same map while no title changed. */
	readonly titles = (): ReadonlyMap<TerminalId, string> => this.#titles;

	/** The terminals but the shown one changed since the person last looked: the same set while it holds the same. */
	readonly unseen = (): ReadonlySet<TerminalId> => this.#unseen;

	/** Whether `terminal`'s machine answers (`true` without its screen: nothing says it doesn't). */
	reachable(terminal: TerminalId): boolean {
		return this.#screens.find((screen) => screen.terminal === terminal)?.reachable ?? true;
	}

	/** Subscribes `changed` to every change of an answer (`useSyncExternalStore`). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	/** The screens, the rows or the shown terminal changed: the answers again, then what the person saw now. */
	#changed(): void {
		const now = performance.now();
		this.#titles = titlesOf(this.#titles, this.#screens);
		this.#unseen = sameSet(this.#unseen, unseenOf(this.#rows, this.#screens, this.#shown, this.#looked, now));
		noteLooked(this.#looked, this.#rows, this.#screens, this.#shown, now);
		for (const changed of this.#listeners) changed();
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

/**
 * The holder's `PaneScreens`, one for its life, told `screens` (its hold's read value; none while it isn't ready) at
 * each commit that changed it, before the browser paints: the parts reading an answer that changed render again in
 * that commit.
 */
export function usePaneScreens(screens: readonly TerminalScreen[] | undefined): PaneScreens {
	const [store] = useState(newPaneScreens);
	useLayoutEffect(() => {
		if (screens !== undefined) store.tell(screens);
	}, [store, screens]);
	return store;
}

/** A pane's `PaneScreens`, with no screen yet. */
function newPaneScreens(): PaneScreens {
	return new PaneScreens();
}

/** Tells `screens` the rows the pane shows and the shown terminal at each commit that changed them. */
export function useShownScreens(
	screens: PaneScreens,
	rows: readonly TerminalRow[],
	shown: TerminalId | undefined,
): void {
	useLayoutEffect(() => screens.show(rows, shown), [screens, rows, shown]);
}

/** Each terminal's title (see `PaneScreens.titles`). */
export function useTitles(screens: PaneScreens): ReadonlyMap<TerminalId, string> {
	return useSyncExternalStore(screens.subscribe, screens.titles);
}

/** The terminals changed since the person last looked (see `PaneScreens.unseen`). */
export function useUnseen(screens: PaneScreens): ReadonlySet<TerminalId> {
	return useSyncExternalStore(screens.subscribe, screens.unseen);
}

/** Whether `terminal`'s machine answers (see `PaneScreens.reachable`). */
export function useReachable(screens: PaneScreens, terminal: TerminalId): boolean {
	return useSyncExternalStore(screens.subscribe, () => screens.reachable(terminal));
}
