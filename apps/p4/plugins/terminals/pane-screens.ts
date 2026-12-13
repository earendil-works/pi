// The session's terminal screens as the Terminals pane's parts read them, each part only what it shows: a screen update
// renders only the parts whose answer changed, never the pane. The screens come as one value (`Terminals.screens`: every
// running terminal's, new at each change of any), so the pane neither reads them in its hold nor renders on them;
// `PaneScreens` follows the value (from the pane's mount: no screen until its first value) and keeps what the parts read, each answer the same object while it is unchanged: the titles seen (by terminal, kept
// once seen, so an ended terminal keeps the name it had), the terminals changed since the person last looked
// (`unseen.ts`), and whether a terminal's machine answers. The pane tells it its rows and the shown terminal
// (`show`); the parts subscribe through `useTitles`, `useUnseen` and `useReachable`.

import { type PlainAccess, watchStore } from "@earendil-works/p4/v1/web";
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import type { TerminalId } from "./contract.ts";
import type { TerminalRow, TerminalScreen, Terminals } from "./own.ts";
import { type Looked, noteLooked, unseenOf } from "./unseen.ts";

/** The screens' member as the pane holds it. */
type ScreensMember = PlainAccess<typeof Terminals>["screens"];

/** No screen: before the screens' first value. */
const NO_SCREENS: readonly TerminalScreen[] = [];

/** No terminal: the answer while none is unseen. */
const NO_TERMINALS: ReadonlySet<TerminalId> = new Set();

/** What the parts read of the screens (see the file's head). */
export class PaneScreens {
	readonly #member: ScreensMember;
	#screens: readonly TerminalScreen[];
	#rows: readonly TerminalRow[] = [];
	#shown: TerminalId | undefined;
	/** The pane's memory of what the person saw: read and written only here (`unseen.ts`). */
	readonly #looked = new Map<TerminalId, Looked>();
	#unseen: ReadonlySet<TerminalId> = NO_TERMINALS;
	#titles: ReadonlyMap<TerminalId, string> = new Map();
	readonly #listeners = new Set<() => void>();

	/** Over `member`, with no screen until it is followed (`follow`). */
	constructor(member: ScreensMember) {
		this.#member = member;
		this.#screens = NO_SCREENS;
	}

	/** Follows the screens until the returned call (the pane's life). */
	follow(): () => void {
		const store = watchStore(this.#member);
		return store.subscribe(() => {
			const screens = store.snapshot();
			if (screens === undefined || screens === this.#screens) return;
			this.#screens = screens;
			this.#changed();
		});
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
 * The pane's `PaneScreens` over `member`, one per member, told the rows and the shown terminal at
 * each commit that changed them.
 */
export function usePaneScreens(
	member: ScreensMember,
	rows: readonly TerminalRow[],
	shown: TerminalId | undefined,
): PaneScreens {
	const store = useMemo(() => new PaneScreens(member), [member]);
	useEffect(() => store.follow(), [store]);
	// Before the browser paints: the parts reading an answer that changed render again in this commit.
	useLayoutEffect(() => store.show(rows, shown), [store, rows, shown]);
	return store;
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
