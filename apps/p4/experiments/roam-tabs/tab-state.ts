// Which tabs the rail shows, in which order, and which were closed: the person's arrangement on this device, kept per
// Pi in the browser's storage as the pane grids are (`useStoredGrid`: per person and device, a full storage handled).
// Sessions nobody closed are tabs, the ones not yet in the stored order first; a workspace is a tab only once opened
// as one. Reopening brings a closed one back at the top. The rules are pure functions over the stored arrangement, so
// a test reads them without a page.

import { useStoredGrid } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";

/** A tab: a session, or a whole workspace. */
export type Tab =
	| { readonly kind: "session"; readonly id: string }
	| { readonly kind: "workspace"; readonly id: string };

/**
 * The stored arrangement: tab keys in their order, the closed sessions' keys (the latest closed first), and whether
 * the rail groups the tabs by workspace.
 */
export type Arrangement = {
	readonly order: readonly string[];
	readonly closed: readonly string[];
	readonly grouped: boolean;
};

/** No arrangement stored yet. */
export const EMPTY: Arrangement = { order: [], closed: [], grouped: false };

/** A tab's key in the stored arrangement: `s:<id>` or `w:<id>`. */
export function tabKey(tab: Tab): string {
	return `${tab.kind === "session" ? "s" : "w"}:${tab.id}`;
}

/** The tab a stored key names. */
function tabOf(key: string): Tab {
	return { kind: key.startsWith("s:") ? "session" : "workspace", id: key.slice(2) };
}

/** The arrangement storage holds, read back (a trust boundary: whatever any version wrote); `undefined`: unreadable. */
export function parseArrangement(value: unknown): Arrangement | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { order, closed, grouped } = value as { order?: unknown; closed?: unknown; grouped?: unknown };
	const strings = (list: unknown) =>
		Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : undefined;
	const readOrder = strings(order);
	const readClosed = strings(closed);
	if (readOrder === undefined || readClosed === undefined) return undefined;
	return { order: readOrder, closed: readClosed, grouped: grouped === true };
}

/** What the rail shows of `stored` over the sessions there are now (`sessions`, in the order new ones come first). */
export type Shown = {
	/** The open tabs in order: sessions not in the stored order first, then the stored order. */
	readonly open: readonly Tab[];
	/** The sessions closed, the latest first. */
	readonly closed: readonly string[];
	/** The stored order with the new sessions first: the order a change starts from. */
	readonly order: readonly string[];
};

/** The tabs `stored` gives over `sessions` (see `Shown`): a closed or gone session is no tab. */
export function shownOf(stored: Arrangement, sessions: readonly string[]): Shown {
	const present = new Set(sessions.map((id) => `s:${id}`));
	const closed = new Set(stored.closed);
	const ordered = new Set(stored.order);
	const fresh = [...present].filter((key) => !ordered.has(key) && !closed.has(key));
	const order = [...fresh, ...stored.order];
	const open = order.filter((key) => !closed.has(key) && (key.startsWith("w:") || present.has(key))).map(tabOf);
	return { open, closed: stored.closed.filter((key) => present.has(key)).map((key) => key.slice(2)), order };
}

/** `tab` closed: out of the order; a session also first among the closed ones. */
export function closedTab(stored: Arrangement, shown: Shown, tab: Tab): Arrangement {
	const key = tabKey(tab);
	const order = shown.order.filter((each) => each !== key);
	if (tab.kind === "workspace") return { ...stored, order };
	return { ...stored, order, closed: [key, ...stored.closed.filter((each) => each !== key)] };
}

/** `tab` opened: one open already stays where it is; else it comes back (or in) at the top. */
export function openedTab(stored: Arrangement, shown: Shown, tab: Tab): Arrangement {
	const key = tabKey(tab);
	const isOpen = shown.open.some((each) => tabKey(each) === key);
	if (isOpen) return stored;
	return {
		...stored,
		order: [key, ...shown.order.filter((each) => each !== key)],
		closed: stored.closed.filter((each) => each !== key),
	};
}

/** `tab` moved before or after `target`; the arrangement as it was when `target` is no tab of the order. */
export function movedTab(stored: Arrangement, shown: Shown, tab: Tab, target: Tab, after: boolean): Arrangement {
	const key = tabKey(tab);
	const order = shown.order.filter((each) => each !== key);
	const at = order.indexOf(tabKey(target));
	if (at < 0) return stored;
	order.splice(after ? at + 1 : at, 0, key);
	return { ...stored, order };
}

/** What the rail does with its arrangement. */
export type Tabs = Shown & {
	readonly grouped: boolean;
	readonly setGrouped: (grouped: boolean) => void;
	readonly close: (tab: Tab) => void;
	/** Opens `tab` (a closed session, a workspace) as a tab at the top; one open already stays where it is. */
	readonly reopen: (tab: Tab) => void;
	/** Moves `tab` before or after `target`. */
	readonly move: (tab: Tab, target: Tab, after: boolean) => void;
};

/** The tabs of Pi `pi` over the sessions there are now (`sessions`, new ones first): stored on every change. */
export function useTabs(pi: string, sessions: readonly string[]): Tabs {
	const [stored, setStored] = useStoredGrid(`roam-tabs.${pi}`, { parse: parseArrangement, initial: EMPTY });
	return useMemo(() => {
		const shown = shownOf(stored, sessions);
		const write = (next: Arrangement) => {
			if (next !== stored) setStored(next);
		};
		return {
			...shown,
			grouped: stored.grouped,
			setGrouped: (grouped) => write(grouped === stored.grouped ? stored : { ...stored, grouped }),
			close: (tab) => write(closedTab(stored, shown, tab)),
			reopen: (tab) => write(openedTab(stored, shown, tab)),
			move: (tab, target, after) => write(movedTab(stored, shown, tab, target, after)),
		};
	}, [stored, sessions, setStored]);
}
