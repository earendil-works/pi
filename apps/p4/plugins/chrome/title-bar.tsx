// The window's title bar (target §21 "The chrome"): the chrome's one row at the window's top, desktop and phone.
// No app or view draws a bar of its own: they may put items and a title in this one (`title-bar-items.tsx`). The row:
// the page's items in tree order with ⋯ for those that don't fit (`title-bar-fold.ts`, `title-bar-more.tsx`), the
// page's title where it gives one (the latest mounted, taking only the room the items leave), then the chrome's end items (the statuses
// and the account, never folded). The chrome names nothing itself: no app, no title of its own. In the row's form (an app
// sharing the window's top row) the same bar lies over the app's top, its slots alone at the row's end, and tells the
// frame how wide they are (`--title-row-items`), so the app keeps clear of them.

import { Layout, TopNavigation } from "@earendil-works/elanor-react";
import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useMemo, useState } from "react";
import styles from "./title-bar.module.css";
import { type BarItem, useFold } from "./title-bar-fold.ts";
import { MoreItems } from "./title-bar-more.tsx";

/** The title bar as its items and titles see it: where they go, the items mounted, and which title shows. */
type TitleBarState = {
	/** The bar's row for the items; `null`: no bar now (a whole-page view, the chrome hidden). */
	readonly row: HTMLElement | null;
	/** The bar's place for the title; `null` while it isn't drawn. */
	readonly titlePlace: HTMLElement | null;
	/** The items mounted, in mount order (the bar sorts them by tree order). */
	readonly items: readonly BarItem[];
	/** Mounts `item`; the answer unmounts it. */
	readonly mountItem: (item: BarItem) => () => void;
	/** The title mounted last, by its id: it alone shows. */
	readonly title: string | undefined;
	/** Mounts title `id` (the latest mounted wins); the answer unmounts it. */
	readonly mountTitle: (id: string) => () => void;
	/** The bar's row, told by the bar as it draws it, `null` as it goes. */
	readonly setRow: (element: HTMLElement | null) => void;
	/** The bar's place for the title, told as it draws it, `null` as it goes. */
	readonly setTitlePlace: (element: HTMLElement | null) => void;
};

/** Outside the chrome's frame: every item and title renders nothing. */
const NO_BAR: TitleBarState = {
	row: null,
	titlePlace: null,
	items: [],
	mountItem: () => () => {},
	title: undefined,
	mountTitle: () => () => {},
	setRow: () => {},
	setTitlePlace: () => {},
};

const TitleBarContext = createContext<TitleBarState>(NO_BAR);

/** The title bar's state around the frame: its row and title place, the items and the titles mounted. */
export function TitleBarProvider({ children }: { readonly children: ReactNode }) {
	const [row, setRow] = useState<HTMLElement | null>(null);
	const [titlePlace, setTitlePlace] = useState<HTMLElement | null>(null);
	const [items, setItems] = useState<readonly BarItem[]>([]);
	const [titles, setTitles] = useState<readonly string[]>([]);
	const mountItem = useCallback((item: BarItem) => {
		setItems((now) => [...now, item]);
		return () => setItems((now) => now.filter((mounted) => mounted !== item));
	}, []);
	const mountTitle = useCallback((id: string) => {
		setTitles((now) => [...now, id]);
		return () => setTitles((now) => now.filter((mounted) => mounted !== id));
	}, []);
	const title = titles.at(-1);
	const state = useMemo<TitleBarState>(
		() => ({ row, titlePlace, items, mountItem, title, mountTitle, setRow, setTitlePlace }),
		[row, titlePlace, items, mountItem, title, mountTitle],
	);
	return <TitleBarContext.Provider value={state}>{children}</TitleBarContext.Provider>;
}

/** The title bar as its items see it. */
export function useTitleBar(): TitleBarState {
	return useContext(TitleBarContext);
}

/**
 * The bar's form: a phone's; a desktop's own row; or `"row"`, a desktop's bar sharing the window's top row with an app
 * (`frame: "shared"`), its slots over the app's top.
 */
export type BarForm = "desktop" | "phone" | "row";

/**
 * The bar in its `form`, with the chrome's own items at its `end`. On a desktop the end keeps to half the bar (a
 * phone's are few, icons).
 */
export function TitleBar({ form, end }: { readonly form: BarForm; readonly end: ReactNode }) {
	const { items, setRow, setTitlePlace } = useTitleBar();
	const [header, setHeader] = useState<HTMLElement | null>(null);
	const [holder, setHolder] = useState<HTMLElement | null>(null);
	const [itemsSlot, setItemsSlot] = useState<HTMLElement | null>(null);
	const [ending, setEnding] = useState<HTMLElement | null>(null);
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	const [row, setOwnRow] = useState<HTMLElement | null>(null);
	// The row told to the items' state and kept for the fold.
	const rowRef = useCallback(
		(element: HTMLElement | null) => {
			setOwnRow(element);
			setRow(element);
		},
		[setRow],
	);
	// In the row's form, the slots' width for the frame after each of the fold's layouts (`writeRowItems`), removed as
	// the form ends.
	const laid =
		form === "row" && header !== null && itemsSlot !== null && ending !== null
			? () => writeRowItems(header, [itemsSlot, ending])
			: undefined;
	const folded = useFold({ elements: { header, row, holder, end: ending, panel }, items, laid });
	useLayoutEffect(() => {
		const root = form === "row" ? (header?.parentElement ?? null) : null;
		return () => {
			root?.style.removeProperty("--title-row-items");
		};
	}, [form, header]);
	return (
		<Layout.Header
			data-title-bar=""
			data-top-bar={form}
			ref={setHeader}
			render={<TopNavigation.Root className={styles.bar} />}
		>
			<div className={styles.slot} data-title-bar-slot="items" ref={setItemsSlot}>
				<div className={styles.row} ref={rowRef} />
				<MoreItems folded={folded} form={form === "phone" ? "phone" : "desktop"} onPanel={setPanel} />
				<div hidden ref={setHolder} />
			</div>
			<div className={styles.title} data-title-bar-slot="title" ref={setTitlePlace} />
			<div
				className={form === "phone" ? styles.slot : `${styles.slot} ${styles.bounded}`}
				data-title-bar-slot="end"
				ref={setEnding}
			>
				{end}
			</div>
		</Layout.Header>
	);
}

/**
 * Writes the width the bar's shown `slots` take, from the leftmost left edge to the rightmost right edge (in either
 * writing direction), as `--title-row-items` on the frame's root, the `header`'s parent (`frame.tsx`), so the frame's
 * `--title-row-end` follows it; only when its text changes: no render, the style alone. A slot nothing shows in takes
 * no room (`display: none`).
 */
function writeRowItems(header: HTMLElement, slots: readonly HTMLElement[]): void {
	const root = header.parentElement;
	if (root === null) return;
	let left = Number.POSITIVE_INFINITY;
	let right = Number.NEGATIVE_INFINITY;
	for (const slot of slots) {
		if (slot.getClientRects().length === 0) continue;
		const rect = slot.getBoundingClientRect();
		left = Math.min(left, rect.left);
		right = Math.max(right, rect.right);
	}
	// No slot shown: the bounds stay infinite, and the slots take no width.
	const text = `${right > left ? Math.ceil(right - left) : 0}px`;
	if (root.style.getPropertyValue("--title-row-items") !== text) root.style.setProperty("--title-row-items", text);
}
